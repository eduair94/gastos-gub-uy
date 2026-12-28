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
  assert.equal(new URL(seen[0]!).searchParams.get("hidden_links"), "keep", "sin esto cada página con enlaces escondidos se paga");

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
  })("x");
  assert.deepEqual((await withHidden("bien", "roto", "vacio", "freno", "ipv4", "consent", "sites"))?.map(h => h.url),
    ["https://real.uy/", hidden("roto"), hidden("vacio"), hidden("freno"), hidden("ipv4"), hidden("consent"), "https://sites.google.com/view/real"]);

  // Google frena a un servidor que le pide cada enlace: vale el dominio que muestra el resultado.
  const asked: string[] = [];
  const shown = [
    "https://corin.com.uy › contacto", "https://www.facebook.com › empresa", "Más de 270 seguidores", "Más de 4.7 K reacciones · hace 1 año",
    "https://www.gub.uy › direccion-general-casinos", "https://www.uruguayxxi.gub.uy › service-directory › acme",
    "https://linktr.ee › acme", "https://ana.wixsite.com › estudio", "https://foo|bar.uy › x",
    "https://empresa-con-nombre-lar...", "https://www.camara.uy › directorio › acme", "https://acmelab.com.uy › reacciones-adversas",
  ];
  const search = (links: string[]) => createGoogleSearch("https://g.test", async (url) => {
    if (url.startsWith("https://www.google.com/goto")) asked.push(url);
    return { status: 200, headers: new Headers(), json: async () => ({ results: links.map((displayedLink, i) => ({ url: hidden(`p${i}`), displayedLink })) }) };
  })("x");
  // Sin la ruta no se sabe de quién es la página: el enlace queda sin resolver. Una dirección rota no tira la búsqueda.
  assert.deepEqual((await search(shown))?.map(h => h.url), ["https://corin.com.uy/", hidden("p6"), hidden("p7"), hidden("p8"), hidden("p9"), "https://acmelab.com.uy/"]);
  assert.equal((await search(shown))?.[0]?.shown, "https://corin.com.uy/contacto/", "la ruta perdida queda para juzgar la página");
  assert.equal(asked.splice(4).length, 4);
  assert.deepEqual(asked, [hidden("p6"), hidden("p7"), hidden("p8"), hidden("p9")]);
  assert.deepEqual(await search(["Más de 270 seguidores"]), [], "hubo búsqueda, y nada puede ser el sitio");
  console.log("google-search: OK");
}

void main().catch((err) => { console.error(err); process.exit(1); });
