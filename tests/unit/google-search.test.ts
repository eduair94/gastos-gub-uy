/**
 * El buscador de Google distingue «no hay resultados» de «no hubo búsqueda».
 *
 * Run: npx tsx tests/unit/google-search.test.ts
 */
import assert from "node:assert/strict";
import { createGoogleSearch } from "../../src/jobs/enrich/google-search";

const answer = (status: number, body: unknown, seen: string[] = []) =>
  createGoogleSearch("https://g.test", async (url) => { seen.push(url); return { status, json: async () => body, headers: new Headers() }; });

async function main(): Promise<void> {
  const seen: string[] = [];
  const hits = await answer(200, { results: [{ url: "https://a.uy", title: "A", description: "d" }, { title: "sin url" }] }, seen)("GÜELVI & CIA");
  assert.deepEqual(hits, [{ url: "https://a.uy", title: "A", snippet: "d" }]);
  assert.equal(new URL(seen[0]!).searchParams.get("query"), "GÜELVI & CIA");
  assert.equal(new URL(seen[0]!).searchParams.get("gl"), "uy");

  assert.deepEqual(await answer(404, { error: "NO_RESULTS", results: [] })("x"), []);
  assert.equal(await answer(404, { error: "Not found" })("x"), null, "otra ruta no es «sin resultados»");
  assert.equal(await answer(503, { success: false })("x"), null);
  assert.equal(await answer(200, { success: false, error: "x", results: [] })("x"), null);
  assert.equal(await answer(200, { results: [{ link: "https://a.uy" }] })("x"), null, "un formato desconocido no es «sin resultados»");
  assert.equal(await createGoogleSearch("https://g.test", async () => { throw new Error("red"); })("x"), null);

  // Google esconde algunas direcciones: el resultado trae la real. Un enlace que no se resuelve queda a la vista.
  const hidden = (token: string) => `https://www.google.com/goto?url=${token}`;
  const withHidden = (...tokens: string[]) => createGoogleSearch("https://g.test", async (url) => {
    if (url === hidden("roto")) throw new Error("red");
    const target: Record<string, string> = { [hidden("bien")]: "https://real.uy/", [hidden("freno")]: "https://www.google.com.uy/sorry/index", [hidden("ipv4")]: "https://ipv4.google.com/sorry/index", [hidden("consent")]: "https://consent.google.com/ml", [hidden("sites")]: "https://sites.google.com/view/real" };
    const headers = new Headers(target[url] ? { location: target[url]! } : {});
    return { status: 200, json: async () => ({ results: tokens.map(t => ({ url: hidden(t), title: t })) }), headers };
  }, 1_000, 0)("x");
  assert.deepEqual((await withHidden("bien", "roto", "vacio", "freno", "ipv4", "consent", "sites"))?.map(h => h.url),
    ["https://real.uy/", hidden("roto"), hidden("vacio"), hidden("freno"), hidden("ipv4"), hidden("consent"), "https://sites.google.com/view/real"]);

  // Los enlaces se piden de a uno. Una red social no se pide, y si Google no contesta vale el dominio que mostró.
  const asked: string[] = [];
  let open = 0;
  const results = [
    { url: hidden("a"), displayedLink: "https://corin.com.uy › contacto" },
    { url: hidden("b"), displayedLink: "https://real.uy › empresa" },
    { url: hidden("c"), displayedLink: "https://www.facebook.com › empresa" },
    { url: hidden("d"), displayedLink: "Más de 270 seguidores" },
  ];
  const paced = await createGoogleSearch("https://g.test", async (url) => {
    if (!url.startsWith("https://www.google.com/goto")) return { status: 200, json: async () => ({ results }), headers: new Headers() };
    asked.push(url);
    assert.equal(++open, 1, "dos pedidos a la vez: Google los frena");
    await new Promise(done => setTimeout(done, 5));
    open--;
    return { status: 200, json: async () => null, headers: new Headers(url === hidden("b") ? { location: "https://real.uy/empresa/contacto" } : {}) };
  }, 1_000, 0)("x");
  assert.deepEqual(paced?.map(h => h.url), ["https://corin.com.uy/", "https://real.uy/empresa/contacto", "https://www.facebook.com/", hidden("d")]);
  assert.deepEqual(asked, [hidden("a"), hidden("b"), hidden("d")]);

  // Sin la ruta no se sabe de quién es la página: el enlace queda sin resolver. Una dirección rota no tira la búsqueda.
  const pathless = ["https://www.gub.uy › direccion-general-casinos", "https://www.uruguayxxi.gub.uy › service-directory › acme", "https://linktr.ee › acme", "https://ana.wixsite.com › estudio", "https://foo|bar.uy › x", "https://a%b › x"];
  const refused = await createGoogleSearch("https://g.test", async () => ({
    status: 200, headers: new Headers(),
    json: async () => ({ results: [{ url: "https://real.uy/" }, ...pathless.map((displayedLink, i) => ({ url: hidden(`p${i}`), displayedLink }))] }),
  }), 1_000, 0)("x");
  assert.deepEqual(refused?.map(h => h.url), ["https://real.uy/", ...pathless.map((_, i) => hidden(`p${i}`))]);
  console.log("google-search: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
