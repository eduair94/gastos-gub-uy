// tests/unit/test-web-search-verify.ts
import assert from "node:assert";
import type { SearchHit } from "../../src/jobs/enrich/resolvers/web-search";
import { createWebSearchResolver } from "../../src/jobs/enrich/resolvers/web-search";

const HITS: SearchHit[] = [
  { url: "https://first-directory.uy", title: "Directorio: Real SA", snippet: "" },
  { url: "https://real.com.uy", title: "Real SA", snippet: "" },
];

async function main() {
  // WITHOUT a verifier → legacy behaviour: website = first hit whose page loads.
  {
    const resolver = createWebSearchResolver({
      search: async () => HITS,
      fetchHtml: async () => "<p>contacto@real.com.uy</p>",
    });
    const res = await resolver.resolve({ supplierId: "1", rut: "210001", name: "REAL SA" });
    assert.equal(res.website, "https://first-directory.uy");
  }

  // WITH a verifier → website is whatever the verifier returns, over ALL hits.
  {
    let gotInput: any = null;
    let gotHits: SearchHit[] = [];
    const resolver = createWebSearchResolver({
      search: async () => HITS,
      fetchHtml: async () => "<p>contacto@real.com.uy</p>",
      verifyWebsite: async (input, hits) => { gotInput = input; gotHits = hits; return "https://real.com.uy"; },
    });
    const res = await resolver.resolve({ supplierId: "1", rut: "210001", name: "REAL SA" });
    assert.equal(res.website, "https://real.com.uy");
    assert.equal(res.websiteSource, "webSearch", "a verified website is tagged webSearch (provenance)");
    assert.deepEqual(gotInput, { name: "REAL SA", rut: "210001" });
    assert.equal(gotHits.length, 2, "verifier receives all hits, not just the first");
    assert.deepEqual(res.emails.map(e => e.email), ["contacto@real.com.uy"], "directory role accounts are rejected");
  }

  // Verifier returns null (nothing verified) → website is null, not a wrong guess.
  {
    const resolver = createWebSearchResolver({
      search: async () => HITS,
      fetchHtml: async () => "<p>RUT 21 000123 4567 x@y.uy</p>",
      verifyWebsite: async () => null,
    });
    const res = await resolver.resolve({ supplierId: "1", rut: "210001234567", name: "REAL SA" });
    assert.equal(res.website ?? null, null);
    assert.deepEqual(res.emails.map(e => e.email), ["x@y.uy"], "person-level directory evidence is retained with low confidence");
    assert.equal(res.emails[0]?.confidence, 0.25);
    assert.equal(res.emails[0]?.sourceUrl, "https://first-directory.uy");
  }

  // A verified corporate inbox and a person-level directory contact coexist;
  // each retains the exact page where it was observed.
  {
    const hits: SearchHit[] = [
      { url: "https://uy.todosnegocios.com/entre-lagos", title: "Entre Lagos SA", snippet: "Mariano: mariano.y@gmail.com" },
      { url: "https://entrelagos.uy/contacto", title: "Entre Lagos", snippet: "entrelagos@gmail.com" },
    ];
    const resolver = createWebSearchResolver({
      search: async () => hits,
      fetchHtml: async url => url.includes("todosnegocios")
        ? "<p>mariano.y@gmail.com</p>"
        : "<p>entrelagos@gmail.com</p>",
      verifyWebsite: async () => "https://entrelagos.uy/contacto",
    });
    const res = await resolver.resolve({ supplierId: "1", rut: "214811130013", name: "ENTRE LAGOS SA" });
    assert.deepEqual(res.emails.map(e => e.email).sort(), ["entrelagos@gmail.com", "mariano.y@gmail.com"]);
    assert.equal(res.emails.find(e => e.email === "mariano.y@gmail.com")?.sourceUrl, "https://uy.todosnegocios.com/entre-lagos");
  }

  // A data broker mentioning the supplier must not contribute its own inbox.
  {
    const resolver = createWebSearchResolver({
      search: async () => [{ url: "https://databasesets.com/company/real", title: "REAL SA", snippet: "contact@databasesets.com" }],
      fetchHtml: async () => "<p>contact@databasesets.com</p>",
      verifyWebsite: async () => null,
    });
    const res = await resolver.resolve({ supplierId: "1", rut: "210001", name: "REAL SA" });
    assert.deepEqual(res.emails, []);
  }

  // A foreign homonym is not valid person-level evidence merely because the
  // company name matches the query.
  {
    const resolver = createWebSearchResolver({
      search: async () => [{
        url: "http://dev.red-conecta.com/empresas/6633",
        title: "Entre Lagos",
        snippet: "fmontecinos@entrelagos.cl",
      }],
      fetchHtml: async () => "<p>fmontecinos@entrelagos.cl</p>",
      verifyWebsite: async () => null,
    });
    const res = await resolver.resolve({ supplierId: "1", rut: "214811130013", name: "ENTRE LAGOS SA" });
    assert.deepEqual(res.emails, [], "a non-Uruguay homonym must be rejected");
  }

  // Una página que no nombra a la empresa en el título, una oficial o la nuestra no prueban un correo.
  for (const hit of [
    { url: "https://otro-directorio.uy/lista", title: "Directorio", snippet: "" },
    { url: "https://www.gub.uy/ministerio/resolucion", title: "Resolución - REAL SA", snippet: "" },
    { url: "https://conlatuya.checkleaked.cc/suppliers/R1", title: "REAL SA", snippet: "Uruguay" },
  ]) {
    const resolver = createWebSearchResolver({
      search: async () => [hit], fetchHtml: async () => "<p>ana.perez@gmail.com</p>", verifyWebsite: async () => null,
    });
    assert.deepEqual((await resolver.resolve({ supplierId: "1", rut: "210001", name: "REAL SA" })).emails, [], hit.url);
  }

  // El juez que no responde deja la búsqueda sin terminar. Un «no» del juez la termina.
  {
    const base = { search: async () => HITS, fetchHtml: async () => null };
    const input = { supplierId: "1", rut: "210001", name: "REAL SA" };
    const failed = await createWebSearchResolver({ ...base, verifyWebsite: async () => { throw new Error("429"); } }).resolve(input);
    assert.deepEqual([failed.website, failed.searchBlocked], [null, true]);
    assert.equal((await createWebSearchResolver({ ...base, verifyWebsite: async () => null }).resolve(input)).searchBlocked, undefined);
  }

  // Un nombre de una palabra necesita el RUT en la página. Con dos palabras alcanza el título.
  {
    const emails = async (name: string, title: string, html: string) => (await createWebSearchResolver({
      search: async () => [{ url: "https://boostsports.com.uy/", title, snippet: "" }],
      fetchHtml: async () => html, verifyWebsite: async () => null,
    }).resolve({ supplierId: "1", rut: "218000000019", name })).emails.length;
    assert.equal(await emails("BOOST SAS", "Boost Sports Uruguay", "ana.perez@gmail.com"), 0, "otra empresa con la misma palabra");
    assert.equal(await emails("BOOST SAS", "Boost Sports Uruguay", "RUT 218000000019 ana.perez@gmail.com"), 1);
    assert.equal(await emails("BOOST SAS", "Boost Sports Uruguay", "tel 92180000000195 ana.perez@gmail.com"), 0, "un número más largo no es el RUT");
    assert.equal(await emails("BOOST COMUNICACION SAS", "Boost Sports Uruguay", "ana.perez@gmail.com"), 0);
    assert.equal(await emails("BOOST COMUNICACION SAS", "Boost Comunicación", "ana.perez@gmail.com"), 1);
  }

  // Un listado trae muchas empresas: cada RUT se lleva sólo el correo de su fila.
  {
    const row = (name: string, rut: string, email: string) => `<tr><td>${name}</td><td>${rut}</td><td><a href="mailto:${email}">${email}</a></td></tr>`;
    const emails = async (html: string) => (await createWebSearchResolver({
      search: async () => [{ url: "https://listado.com.uy/", title: "Listado de proveedores 2025", snippet: "" }],
      fetchHtml: async () => html, verifyWebsite: async () => null,
    }).resolve({ supplierId: "1", rut: "218000000019", name: "BOOST SAS" })).emails.map(e => e.email);
    const mine = row("BOOST SAS", "218000000019", "boost.sas@gmail.com");
    const others = [row("ACME SRL", "217000000018", "acme.srl@gmail.com"), row("PINTURAS X", "216000000017", "pinturasx@hotmail.com")];
    assert.deepEqual(await emails(others[0] + mine + others[1]), ["boost.sas@gmail.com"]);
    assert.deepEqual(await emails(mine + "<tr><td>SIN RUT SA</td><td>sinrut.sa@gmail.com</td></tr>"), ["boost.sas@gmail.com"]);
    assert.deepEqual(await emails("<tr><td>BOOST SAS</td><td>218000000019</td><td></td></tr>" + others[0]), [], "la fila sin correo no toma el de la siguiente");
    assert.deepEqual(await emails(`218000000019 ${"texto ".repeat(60)} lejos.gomez@gmail.com`), []);
  }

  // Dos palabras comunes en el título no identifican a la empresa.
  {
    const common = new Set(["servicios", "integrales"]);
    const res = await createWebSearchResolver({
      search: async () => [{ url: "https://gomez.com.uy/", title: "Gomez Servicios Integrales de Limpieza", snippet: "" }],
      fetchHtml: async () => "gomezlimpieza@gmail.com", verifyWebsite: async () => null, identifies: word => !common.has(word),
    }).resolve({ supplierId: "1", rut: "218000000019", name: "SERVICIOS INTEGRALES S.R.L." });
    assert.deepEqual(res.emails, []);
  }

  // Un enlace escondido sin resolver puede ser el sitio propio: sin sitio verificado, la búsqueda queda sin terminar.
  {
    const hits = [{ url: "https://www.google.com/goto?url=abc", title: "Real SA", snippet: "" }, HITS[0]!];
    const run = (site: string | null) => createWebSearchResolver({
      search: async () => hits, fetchHtml: async () => null, verifyWebsite: async () => site,
    }).resolve({ supplierId: "1", rut: "210001", name: "REAL SA" });
    assert.equal((await run(null)).searchBlocked, true);
    assert.equal((await run("https://real.com.uy")).searchBlocked, undefined);
  }

  // Un buscador que lanza un error tampoco es «sin resultados».
  assert.equal((await createWebSearchResolver({ search: async () => { throw new Error("red"); }, fetchHtml: async () => null })
    .resolve({ supplierId: "1", rut: "1", name: "X" })).searchBlocked, true);

  console.log("ok: web-search verify wiring");
}
main().catch((e) => { console.error(e); process.exit(1); });
