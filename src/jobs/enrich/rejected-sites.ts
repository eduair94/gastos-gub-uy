/**
 * Sitios que una revisión descartó: son de otra persona o empresa con un nombre parecido.
 *
 * El 28-12-2026 dos modelos revisaron los 1.282 sitios que había aceptado el buscador, con lo que cada
 * proveedor le vendió al Estado. Acá están los que los dos dieron por ajenos y los que descartó una persona.
 * El buscador no los vuelve a proponer y la limpieza diaria aparta lo que se leyó en ellos.
 *
 * Una línea por par: el RUT del proveedor y el sitio, como lo devuelve `siteOf`. Para devolver un sitio, borrá su línea.
 */
const REJECTED = new Set(`
00355666701 komsa.com
020000340019 sumeras.com
020594780017 alosan.com.co
040095990010 futuro.com.uy
050076680017 colectiva.uy
050143670014 rmg-logistics.com
070079240012 residenciasmedicas.com.uy
070090790015 piedraalta.com.uy
090091390015 ferrero.com
1 elbitamerica.com
100101490018 coralsun.net
100547670016 cosentino.com
110072060011 fomentocoloniasuiza.com.uy
120241000018 soler.com.uy
12070 comunicacionsalud.com.uy
130062320015 alcatechnology.com
140097210019 residenciasmedicas.com.uy
150279410010 ilbuco.com
160167130013 invernizzi.com
160216010012 clubhipicouruguayo.com.uy
180055170018 librerialitoral.com
180105730011 grupomansilla.com
180306790011 constructorasoriano.com
180319040016 grupodiman.com
190258920019 perezrodriguez.com
205153558 s2-global.com
210139570012 lagomarsino.com
210156220016 controls.com.uy
210198060017 bungeuruguay.com
210281740011 palladiumpro.com
210431680019 corporaciondeascensores.com.uy
210776850016 condecortinas.uy
210807500011 intraser.net
210819090018 exclusivasintergraf.com
210921070012 falchi.co
210951280015 laleyuruguay.com
211229400017 heba.eu
211394780017 traccionrail.com
211455890011 uy.ivademecum.com
211460450016 atelsac.com
212200660019 zorrilla.com.uy
212211640014 lasmarias.com.uy
212231340016 clauger.com
212244630018 northdata.com
212266300010 dipacmanta.com
212273620017 donantonios.com
213003900015 gruporovira.com
213265490019 desa.uy
213298800017 habitue.uy
213427900012 gub.uy/agencia-gobierno-electronico-sociedad-informacion-conocimiento/tematica/direccion-nacional-impresiones-publicaciones-oficiales-impo
213430530018 escribaniaberriel.com
213566180019 tramil.net
213686130019 vectrape.com
213799700015 obisun.net
213841090011 unicarrera.com
214004250012 beneplan.ca
214229750012 solutech.uy
214530310018 anda.com.uy
214575780013 kaltex.com
214614420019 pulso.com.uy
214818270015 cabinascabinsur.com
214903870013 nogali.com
214905950014 riogolf.com
214938480017 oliver.com.uy
215085280012 marbusmkt.com
215107050014 gruposeyma.com
215129300013 dolcevitta.cl
215180040015 wagyu.uy
215243820012 verif.com
215256080012 neconix.com
215263960014 corsur.net
215317210018 seritexyarn.com
215410190013 soler.com.uy
215450000010 ramal.com.uy
215450990010 factoria.com.uy
216045070015 fcpu.coop.uy
216141600011 floreshr.com
216197350010 telasytonos.com
216209580010 duransanchez.com
216252010018 innovamed.com
216338930018 deskin.io
216508820013 prada.com
216539910014 atenea.com.uy
216565080015 elpaso.com.uy
216592750018 oliver-rodes.com
216646990011 serlibre.uy
217089930018 fundacionippu.uy
217197670013 inche.com.pe
217228610017 marrero.com.uy
217552420015 casagarrido.com.uy
217595680019 laboratorionemmer.com.uy
217735170018 quental.com
217783260013 creciendo.coop
217951530019 abductum.com
218006670011 lta.com.uy
218063900012 scouts.org.uy
218076410019 caleidoscopio.com.uy
218177730019 reboot.com.uy
218543310014 impetu.uy
218676810018 celestir.com
218738070012 empatia.uy
218824280011 mera.com.uy
218856110014 clearcompany.com
218998900015 logistica21.com.uy
219532140013 tessa.com.uy
219599950017 ictino.com
219773390018 lecol.com.co
219839520011 semm-mautone.com.uy
219892000019 mardeleste.com.uy
742207002 atlantictrading.com
760535618 tricon-int.com
880062109 igturuguay.com
914213814916129 orientelectric.com
94518028736 lars.com.uy
99192 nomada.uy
`.trim().split("\n"));

/** `site` es lo que devuelve `siteOf`. */
export function isRejectedSite(rut: string | null | undefined, site: string | null): boolean {
  return !!site && REJECTED.has(`${(rut ?? "").replace(/\D/g, "")} ${site}`);
}
