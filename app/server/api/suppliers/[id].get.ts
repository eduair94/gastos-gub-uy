import { createError, defineEventHandler, getRouterParam } from 'h3'
import { connectToDatabase } from '../../utils/database'
import { fetchDei } from '../../utils/dei'
import { fetchRupe } from '../../utils/rupe'
import { ReleaseModel, SupplierPatternModel, SupplierContactModel } from '../../utils/models'
import { sanitizeContact } from '../../utils/contacts'
import { mainSupplierRecord, rutFromSearch } from '../../utils/query'
import { fetchSupplierRecords } from '../../utils/supplier-records'
import { combineSupplierRecords } from '../../../../shared/utils/combine-supplier-records'

export default defineEventHandler(async (event) => {
  try {
    await connectToDatabase()

    const requestedId = getRouterParam(event, 'id', { decode: true })
    if (!requestedId) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Supplier ID is required',
      })
    }

    // Un RUT puede tener dos fichas (`R/…` y `R…`), y mucha gente lo escribe sin
    // la letra. Los oferentes también llegan como 12 dígitos. El id exacto gana.
    // Sin id exacto, responde la ficha principal de ese RUT.
    const rut = rutFromSearch(requestedId)
    const records = rut ? await fetchSupplierRecords([rut]) : []
    const supplierPattern = rut
      ? records.find(r => r.supplierId === requestedId) ?? mainSupplierRecord(records, rut)
      : await SupplierPatternModel.findOne({ supplierId: requestedId }).lean()

    if (!supplierPattern) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Supplier not found',
      })
    }

    const decodedSupplierId = supplierPattern.supplierId
    // Las otras fichas del mismo RUT. `supplier` no las incluye. `combined` suma todas.
    const otherRecords = records
      .filter(r => r.supplierId !== decodedSupplierId)
      .map(r => ({
        supplierId: r.supplierId,
        totalContracts: r.totalContracts,
        totalValue: r.totalValue,
        years: r.years,
      }))

    // Get recent contracts for this supplier
    const recentContracts = await ReleaseModel.find({
      'awards.suppliers.id': decodedSupplierId,
    })
      .sort({ date: -1 })
      .limit(10)
      .select({
        'id': 1,
        'ocid': 1,
        'date': 1,
        'sourceYear': 1,
        'tender.title': 1,
        'tender.status': 1,
        'tender.procurementMethod': 1,
        'buyer.name': 1,
        'awards.id': 1,
        'awards.title': 1,
        'awards.status': 1,
        'awards.date': 1,
        'awards.value': 1,
        'awards.suppliers': 1,
        'awards.items': 1,
      })
      .lean()

    // Filter awards for this specific supplier
    const contractsWithSupplierAwards = recentContracts.map((contract) => {
      const supplierAwards = contract.awards?.filter(award =>
        award.suppliers?.some(supplier => supplier.id === decodedSupplierId),
      ) || []

      return {
        ...contract,
        awards: supplierAwards,
      }
    }).filter(contract => contract.awards.length > 0)

    // Cross-reference the industrial registry (DEI) by RUT. Null for the ~94%
    // of suppliers that aren't registered industrial firms — expected, not missing.
    // Cross-reference the state-provider registry (RUPE) by RUT — 91.7% coverage,
    // so this fills the location gap DEI leaves. Both queried; the UI shows the
    // RUPE card only when DEI isn't present (DEI is the richer record).
    const [dei, rupe, contactDocs] = await Promise.all([
      fetchDei([decodedSupplierId]).then(m => m.get(decodedSupplierId) ?? null),
      fetchRupe([decodedSupplierId]).then(m => m.get(decodedSupplierId) ?? null),
      // Contact enrichment (email/website/phone + method and evidence provenance).
      // Cada grafía del RUT tiene su documento. Gana el de esta ficha, y si falta sirve el de la otra.
      SupplierContactModel.find({ supplierId: { $in: [decodedSupplierId, ...otherRecords.map(r => r.supplierId)] } }).lean(),
    ])
    const contactDoc = contactDocs.find(c => c.supplierId === decodedSupplierId) ?? contactDocs[0]
    const contact = contactDoc ? sanitizeContact(contactDoc as never) : null

    return {
      success: true,
      data: {
        supplier: supplierPattern,
        otherRecords,
        combined: combineSupplierRecords(rut ? records : [supplierPattern]),
        dei,
        rupe,
        contact,
        recentContracts: contractsWithSupplierAwards,
        meta: {
          totalContractsFound: contractsWithSupplierAwards.length,
          dataLastUpdated: (supplierPattern as { lastUpdated: Date }).lastUpdated,
        },
      },
    }
  }
  catch (error) {
    // El re-lanzamiento va PRIMERO. Un 404 es una respuesta correcta a un id que no existe,
    // no una falla del servidor: loguearlo con su stack llenó el log de errores de producción
    // con 262 «Supplier not found» cada 5.000 líneas, y ahí adentro un error real no se ve.
    // Mismo orden que app/server/api/contracts/index.get.ts, que ya lo hacía bien.
    if (error.statusCode) {
      throw error
    }

    console.error('Error fetching supplier details:', error)
    throw createError({
      statusCode: 500,
      cause: error,
      statusMessage: 'Failed to fetch supplier details',
    })
  }
})
