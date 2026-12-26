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

  // Nada verificado → ni sitio ni correos. El correo de una página ajena puede ser de cualquiera.
  {
    const row = (name: string, rut: string, email: string) => `<tr><td>${rut}</td><td>${name}</td><td>${email}</td></tr>`;
    const list = row("ACME", "217000000018", "acme.srl@gmail.com") + row("BOOST SAS", "218000000019", "") + row("PINTURAS X", "216000000017", "pinturasx@hotmail.com");
    for (const [name, title, html] of [
      ["BOOST SAS", "Listado de proveedores 2025", list],
      ["BOOST SAS", "Boost Sports Uruguay", "boostsports.uy@gmail.com"],
      ["SERVICIOS INTEGRALES S.R.L.", "Gomez Servicios Integrales de Limpieza", "gomezlimpieza@gmail.com"],
      ["ENTRE LAGOS SA", "Entre Lagos", "fmontecinos@entrelagos.cl"],
    ] as const) {
      const res = await createWebSearchResolver({
        search: async () => [{ url: "https://pagina-ajena.com.uy/", title, snippet: html }],
        fetchHtml: async () => html, verifyWebsite: async () => null,
      }).resolve({ supplierId: "1", rut: "218000000019", name });
      assert.deepEqual([res.website, res.emails, res.searchBlocked], [null, [], undefined], title);
    }
  }

  // Con sitio verificado: sólo sus correos, con la página exacta, y sin leer las páginas ajenas.
  {
    const read: string[] = [];
    const res = await createWebSearchResolver({
      search: async () => [
        { url: "https://uy.todosnegocios.com/entre-lagos", title: "Entre Lagos SA", snippet: "mariano.y@gmail.com" },
        { url: "https://www.entrelagos.uy/contacto", title: "Entre Lagos", snippet: "entrelagos@gmail.com" },
      ],
      fetchHtml: async url => { read.push(url); return "<p>ventas@entrelagos.uy</p>"; },
      verifyWebsite: async () => "https://entrelagos.uy/",
    }).resolve({ supplierId: "1", rut: "214811130013", name: "ENTRE LAGOS SA" });
    assert.deepEqual(res.emails.map(e => e.email).sort(), ["entrelagos@gmail.com", "ventas@entrelagos.uy"]);
    assert.ok(res.emails.every(e => e.sourceUrl === "https://www.entrelagos.uy/contacto" && e.source === "webSearch" && e.confidence <= 0.5));
    assert.deepEqual(read, ["https://www.entrelagos.uy/contacto"]);
  }

  // En «gub.uy» el sitio puede ser del organismo, pero sus correos son de cualquier oficina.
  {
    const res = await createWebSearchResolver({
      search: async () => [{ url: "https://www.gub.uy/ministerio-x/", title: "Ministerio X", snippet: "ana.perez@gmail.com" }],
      fetchHtml: async () => "ana.perez@gmail.com", verifyWebsite: async () => "https://www.gub.uy/ministerio-x/",
    }).resolve({ supplierId: "1", rut: "1", name: "MINISTERIO X" });
    assert.deepEqual([res.website, res.emails], ["https://www.gub.uy/ministerio-x/", []]);
  }

  // El juez que no responde deja la búsqueda sin terminar. Un «no» del juez la termina.
  {
    const base = { search: async () => HITS, fetchHtml: async () => null };
    const input = { supplierId: "1", rut: "210001", name: "REAL SA" };
    const failed = await createWebSearchResolver({ ...base, verifyWebsite: async () => { throw new Error("429"); } }).resolve(input);
    assert.deepEqual([failed.website, failed.searchBlocked], [null, true]);
    assert.equal((await createWebSearchResolver({ ...base, verifyWebsite: async () => null }).resolve(input)).searchBlocked, undefined);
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
