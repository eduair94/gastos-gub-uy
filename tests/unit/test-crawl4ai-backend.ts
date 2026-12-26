// tests/unit/test-crawl4ai-backend.ts
import assert from "node:assert";
import {
  parseDdgMarkdown,
  crawl4aiBaseUrl,
  createCrawl4aiTransport,
} from "../../src/jobs/enrich/crawl4ai";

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

  // Un 401 no es «sin datos». Queda anotado hasta que una prueba salga bien.
  {
    let status = 401;
    const t = createCrawl4aiTransport({
      baseUrl: "https://c4.test", minIntervalMs: 0,
      fetchImpl: fakeFetch([], () => status === 200 ? { results: [{ html: "x" }] } : { __status: status }),
    });
    assert.equal(t.refused(), false);
    assert.equal(await t.fetchHtml("https://foo.uy"), null);
    assert.equal(t.refused(), true);
    assert.equal(await t.check(), "HTTP 401");
    assert.equal(t.refused(), true, "una prueba fallida no lo borra");
    status = 200;
    assert.equal(await t.check(), null);
    assert.equal(t.refused(), false);
    status = 500;
    await t.fetchHtml("https://foo.uy");
    assert.equal(t.refused(), false, "un sitio que no carga no es un rechazo");
    assert.equal(await t.check(), "HTTP 500");
    const down = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => "THROW") });
    assert.equal(await down.check(), "network");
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
    assert.ok(found.length >= 3);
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
    assert.equal(t.searchBlocked(), false);
    assert.deepEqual(await t.search("a"), []);
    assert.equal(t.searchBlocked(), true);
    assert.deepEqual(await t.search("b"), []);
    assert.equal(recs.length, 1, "bloqueado, no vuelve a preguntar");
    assert.equal(recs[0].body.f, "raw");
    const empty = createCrawl4aiTransport({ baseUrl: "https://c4.test", minIntervalMs: 0, fetchImpl: fakeFetch([], () => ({ markdown: "No results." })) });
    assert.deepEqual(await empty.search("a"), []);
    assert.equal(empty.searchBlocked(), false);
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
