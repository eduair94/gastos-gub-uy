import { createError } from 'h3'
import { connectToDatabase } from './database'

const fromMongo = (error: unknown) => error instanceof Error && /^(?:Mongo|Mongoose)/.test(error.name)

/**
 * Una lectura que contesta 503 cuando la base no contesta a tiempo.
 *
 * Un 500 dice que el código está roto. Un 503 le dice a quien lee, y a Google, que pruebe más tarde.
 */
export async function readDatabase<T>(read: () => Promise<T>): Promise<T> {
  const unavailable = (cause: unknown) => createError({ statusCode: 503, statusMessage: 'Service Unavailable', message: 'La base de datos no contestó. Probá de nuevo en un minuto.', cause })
  try {
    await connectToDatabase()
  }
  catch (error) {
    throw unavailable(error)
  }
  try {
    return await read()
  }
  catch (error) {
    throw fromMongo(error) ? unavailable(error) : error
  }
}
