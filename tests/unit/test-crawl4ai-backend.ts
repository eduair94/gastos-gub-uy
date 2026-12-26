// tests/unit/test-crawl4ai-backend.ts
import assert from "node:assert";
import {
  parseDdgMarkdown,
  crawl4aiBaseUrl,
  createCrawl4aiTransport,
} from "../../src/jobs/enrich/crawl4ai";
import { createWebSearchResolver } from "../../src/jobs/enrich/resolvers/web-search";

// A real fragment of what crawl4ai's /md returns for the DDG HTML endpoint:
// results are `[title](https://duckduckgo.com/l/?uddg=<ENCODED REAL URL>&…)`.
const DDG_MD = `
##  [ANCAP - Contacto](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ancap.com.uy%2F2178%2F1%2Fcontacto.html&rut=e30fba)
[ www.ancap.com.uy/2178/1/contacto.html ](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ancap.com.uy%2F2178%2F1%2Fcontacto.html&rut=e30fba)
##  [Datos de Contacto - ANCAP](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.ancap.com.uy%2F6169%2F1%2Fdatos%2Dde%2Dcontacto.html&rut=50001b)
##  [ANCAP Facebook](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.facebook.com%2FANCAPuy&rut=aaa)
`;

// --- parseDdgMarkdown: decode uddg, dedup, order preserved ---
const hits = parseDdgMarkdown(DDG_MD);
assert.ok(hits.length >= 3, `expected >=3 hits, got ${hits.length}`);
assert.equal(hits[0].url, "https://www.ancap.com.uy/2178/1/contacto.html");
assert.equal(hits[1].url, "https://www.ancap.com.uy/6169/1/datos-de-contacto.html");
assert.equal(hits[2].url, "https://www.facebook.com/ANCAPuy");
// deduped: the 2178 URL appears twice in the md (heading + bare link) → one hit
assert.equal(hits.filter(h => h.url.includes("2178")).length, 1);
// title carried through
assert.ok(/ANCAP/i.test(hits[0].title));

// empty / no results → []
assert.deepEqual(parseDdgMarkdown(""), []);
assert.deepEqual(parseDdgMarkdown("no results here"), []);

// --- crawl4aiBaseUrl: env, trimmed, null when empty ---
const savedEnv = process.env.CRAWL4AI_BASE_URL;
process.env.CRAWL4AI_BASE_URL = "  https://crawl4ai.example  ";
assert.equal(crawl4aiBaseUrl(), "https://crawl4ai.example");
delete process.env.CRAWL4AI_BASE_URL;
assert.equal(crawl4aiBaseUrl(), null);
process.env.CRAWL4AI_BASE_URL = "";
assert.equal(crawl4aiBaseUrl(), null);
if (savedEnv === undefined) delete process.env.CRAWL4AI_BASE_URL;
else process.env.CRAWL4AI_BASE_URL = savedEnv;

// --- transport over an injected fetch ---
interface Rec { url: string; body: any; at: number; headers?: any }
function fakeFetch(records: Rec[], respond: (url: string, body: any) => any) {
  return async (url: string, init: any) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    records.push({ url, body, at: Date.now(), headers: init?.headers });
    const payload = respond(url, body);
    if (payload === "THROW") throw new Error("network");
    if (payload && payload.__status && payload.__status >= 400) {
      return { ok: false, status: payload.__status, json: async () => ({}) } as any;
    }
    return { ok: true, status: 200, json: async () => payload } as any;
  };
}

async function main() {
  // fetchHtml posts to /crawl and returns the rendered raw HTML so link
  // attributes survive for social-profile extraction.
  {
    const recs: Rec[] = [];
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test",
      minIntervalMs: 0,
      fetchImpl: fakeFetch(recs, (_u, b) => ({ success: true, results: [{ url: b.urls[0], html: "<p>hola contacto@x.uy</p>" }] })),
    });
    const html = await t.fetchHtml("https://foo.uy/contacto");
    assert.equal(html, "<p>hola contacto@x.uy</p>");
    assert.ok(recs[0].url.endsWith("/crawl"), `posted to ${recs[0].url}`);
    assert.deepEqual(recs[0].body.urls, ["https://foo.uy/contacto"]);
  }

  // fetchHtml swallows transport errors and HTTP errors → null
  {
    const t1 = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => "THROW") });
    assert.equal(await t1.fetchHtml("https://foo.uy"), null);
    const t2 = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => ({ __status: 500 })) });
    assert.equal(await t2.fetchHtml("https://foo.uy"), null);
  }

  // La clave viaja en todo pedido. Sin clave no se manda el encabezado.
  {
    const recs: Rec[] = [];
    const fetchImpl = fakeFetch(recs, () => ({ results: [{ html: "x" }], markdown: "" }));
    const t = createCrawl4aiTransport({ baseUrl: "https://c4.test", token: "k1", minIntervalMs: 0, fetchImpl });
    await t.fetchHtml("https://foo.uy");
    await t.search("foo");
    assert.deepEqual(recs.map(r => r.headers.Authorization), ["Bearer k1", "Bearer k1"]);
    await createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl }).fetchHtml("https://foo.uy");
    assert.equal("Authorization" in recs[2].headers, false);
  }

  // Un pedido fallido no es «sin datos» hasta que una prueba muestre que el rastreador anda.
  {
    let site: any = { __status: 500 };
    let known: any = { results: [{ html: "x" }] };
    const recs: Rec[] = [];
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test", minIntervalMs: 0,
      fetchImpl: fakeFetch(recs, (_u, b) => b.urls[0] === "https://example.com/" ? known : site),
    });
    let before = t.mark();
    assert.equal(await t.trusted(before), true);
    assert.equal(recs.length, 0, "sin fallas no gasta una prueba");
    await t.fetchHtml("https://foo.uy");
    assert.equal(await t.trusted(before), true, "falló el sitio, no el rastreador");

    for (const broken of ["THROW", { __status: 401 }, { __status: 403 }, { __status: 429 }, { __status: 500 }, { __status: 503 }]) {
      known = { results: [{ html: "x" }] };
      assert.equal(await t.check(), null);
      assert.equal(t.down(), false);
      before = t.mark();
      site = known = broken;
      await t.fetchHtml("https://foo.uy");
      assert.equal(await t.trusted(before), false, JSON.stringify(broken));
    }
    assert.equal(await t.check(), "HTTP 503");
    assert.equal(t.down(), true, "la tanda se corta");

    // El corte ya terminó cuando la ficha se guarda: lo leído en el medio sigue sin valer.
    for (const [broken, expected] of [["THROW", false], [{ __status: 503 }, false], [{ __status: 500 }, true]] as const) {
      known = { results: [{ html: "x" }] };
      assert.equal(await t.check(), null);
      before = t.mark();
      site = broken;
      await t.fetchHtml("https://foo.uy");
      assert.equal(await t.trusted(before), expected, JSON.stringify(broken));
    }
  }

  // Un 401 corta la tanda sin otra prueba.
  {
    const t = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => ({ __status: 401 })) });
    await t.fetchHtml("https://foo.uy");
    assert.equal(t.down(), true);
  }

  // search posts to /md and parses the DDG markdown
  {
    const recs: Rec[] = [];
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test",
      minIntervalMs: 0,
      fetchImpl: fakeFetch(recs, () => ({ markdown: DDG_MD, success: true })),
    });
    const found = await t.search("ANCAP uruguay contacto");
    assert.ok(found && found.length >= 3);
    assert.equal(found[0].url, "https://www.ancap.com.uy/2178/1/contacto.html");
    assert.ok(recs[0].url.endsWith("/md"), `posted to ${recs[0].url}`);
    // query encoded into the DDG url inside the posted body
    assert.ok(String(recs[0].body.url).includes("duckduckgo.com"));
  }

  // Un captcha del buscador no es «sin resultados»: se anota y no se insiste.
  {
    const recs: Rec[] = [];
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test", minIntervalMs: 0,
      fetchImpl: fakeFetch(recs, () => ({ markdown: "Unfortunately, bots use DuckDuckGo too." })),
    });
    assert.equal(await t.search("a"), null);
    assert.equal(await t.search("b"), null);
    assert.equal(recs.length, 1, "bloqueado, no vuelve a preguntar");
    assert.equal(recs[0].body.f, "raw");
    const empty = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => ({ markdown: "No results." })) });
    assert.deepEqual(await empty.search("a"), []);
    const failing = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => ({ __status: 500 })) });
    assert.equal(await failing.search("a"), null, "una búsqueda fallida no es «sin resultados»");
    const resolver = createWebSearchResolver(t);
    const input = { supplierId: "R1", rut: "1", name: "X" };
    assert.equal((await resolver.resolve(input)).searchBlocked, true, "la ficha sabe que no hubo búsqueda");
    assert.equal((await createWebSearchResolver(empty).resolve(input)).searchBlocked, undefined);
  }

  // pacer: two calls spaced by >= minIntervalMs
  {
    const recs: Rec[] = [];
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test",
      minIntervalMs: 50,
      fetchImpl: fakeFetch(recs, (_u, b) => ({ results: [{ url: b.urls[0], html: "x" }] })),
    });
    await t.fetchHtml("https://a.uy");
    await t.fetchHtml("https://b.uy");
    const gap = recs[1].at - recs[0].at;
    assert.ok(gap >= 45, `expected >=~50ms between paced calls, got ${gap}ms`);
  }

  // The pacer spaces request starts but allows bounded overlap while a render
  // is still in flight. This is the throughput property used by the worker.
  {
    const starts: number[] = [];
    let active = 0;
    let maxActive = 0;
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test",
      minIntervalMs: 15,
      maxConcurrency: 2,
      fetchImpl: async (_url, init) => {
        starts.push(Date.now());
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 50));
        active--;
        const body = JSON.parse(init.body);
        return { ok: true, status: 200, json: async () => ({ results: [{ url: body.urls[0], html: "x" }] }) } as any;
      },
    });
    await Promise.all([
      t.fetchHtml("https://a.uy"),
      t.fetchHtml("https://b.uy"),
      t.fetchHtml("https://c.uy"),
      t.fetchHtml("https://d.uy"),
    ]);
    assert.equal(maxActive, 2, `expected exactly 2 in-flight calls, got ${maxActive}`);
    for (let i = 1; i < starts.length; i++) {
      assert.ok(starts[i]! - starts[i - 1]! >= 10, "request starts must remain paced");
    }
  }

  console.log("ok: crawl4ai backend");
}
main().catch((e) => { console.error(e); process.exit(1); });
