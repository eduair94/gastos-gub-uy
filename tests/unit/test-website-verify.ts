// tests/unit/test-website-verify.ts
import assert from "node:assert";
import type { SearchHit } from "../../src/jobs/enrich/resolvers/web-search";
import { identifyingWord } from "../../src/jobs/enrich/ownership";
import type { MatchPair, MatchVerdict, JudgeFn } from "../../src/jobs/enrich/match-judge";
import {
  scoreWebsiteCandidate,
  isAggregatorHost,
  isDirectoryUrl,
  websiteSourceRank,
  ConfirmationError,
  createWebsiteJudge,
  createWebsiteVerifier,
} from "../../src/jobs/enrich/website-verify";
import { ClaudeAgentHttpError, isClaudeBusy } from "../../shared/ai/claude-agent-client";

// provenance ranking: official registry > crawl4ai-verified > places > unverified seed
assert.ok(websiteSourceRank("dei") > websiteSourceRank("webSearch"));
assert.ok(websiteSourceRank("webSearch") > websiteSourceRank("googleMaps"));
assert.ok(websiteSourceRank("webSearch") > websiteSourceRank(null));
assert.equal(websiteSourceRank(null), 0);

const hit = (title: string, url: string): SearchHit => ({ url, title, snippet: title });

// --- scoreWebsiteCandidate: title + domain signals ---
assert.ok(scoreWebsiteCandidate("GARINO HNOS S A", hit("Garino Hnos - Inicio", "https://garinohnos.com.uy")) >= 0.75);
assert.ok(scoreWebsiteCandidate("ANCAP", hit("ANCAP - Contacto", "https://www.ancap.com.uy/2178/1/contacto.html")) >= 0.75);
// unrelated news site → low
assert.ok(scoreWebsiteCandidate("TALLER LOPEZ", hit("Noticias del dia", "https://www.elobservador.com.uy")) < 0.35);

// --- aggregator denylist ---
assert.equal(isAggregatorHost("www.facebook.com"), true);
assert.equal(isAggregatorHost("mercadolibre.com.uy"), true);
assert.equal(isAggregatorHost("uy.linkedin.com"), true);
assert.equal(isAggregatorHost("www.ancap.com.uy"), false);
assert.equal(isAggregatorHost("garinohnos.com.uy"), false);
// data brokers / business directories are not a company's own site
assert.equal(isAggregatorHost("contactout.com"), true);
assert.equal(isAggregatorHost("somosuruguay.com.uy"), true);
assert.equal(isAggregatorHost("rocketreach.co"), true);
assert.equal(isAggregatorHost("www.dnb.com"), true);
assert.equal(isAggregatorHost("emis.com"), true);

// isDirectoryUrl: denied by host OR by a directory path pattern (even on a legit gov domain)
assert.equal(isDirectoryUrl("https://www.dnb.com/business-directory/company-profiles.x.html"), true);
assert.equal(isDirectoryUrl("https://www.emis.com/php/company-profile/UY/x_en_9918878.html"), true);
assert.equal(isDirectoryUrl("https://www.uruguayxxi.gub.uy/en/service-directory/teyma-uruguay-sa/"), true);
assert.equal(isDirectoryUrl("https://www.veritradecorp.com/es/uruguay/importaciones-circuito-vial-tres-sa/rut-21815398001"), true);
// the company's OWN gov page (no directory path) is NOT a directory
assert.equal(isDirectoryUrl("https://www.gub.uy/ministerio-economia-finanzas/direccion-general-casinos"), false);
assert.equal(isDirectoryUrl("https://ciemsa.com.uy/"), false);

// --- verifier ---
const throwingJudge: JudgeFn = async () => { throw new Error("judge must not be called"); };
function recordingJudge(verdicts: Record<number, { match: boolean; conf: number }>): { fn: JudgeFn; calls: MatchPair[][] } {
  const calls: MatchPair[][] = [];
  const fn: JudgeFn = async (pairs) => {
    calls.push(pairs);
    const m = new Map<number, MatchVerdict>();
    for (const p of pairs) {
      const v = verdicts[p.i];
      if (v) m.set(p.i, { i: p.i, match: v.match, conf: v.conf });
    }
    return m;
  };
  return { fn, calls };
}

async function main() {
  // the whole name in a .uy domain → accept WITHOUT calling the judge
  {
    const verify = createWebsiteVerifier({ judge: throwingJudge });
    const url = await verify(
      { name: "CIEMSA CONSTRUCCIONES", rut: "210001234567" },
      [hit("CIEMSA Construcciones SA", "https://www.ciemsaconstrucciones.com.uy")],
    );
    assert.equal(url, "https://www.ciemsaconstrucciones.com.uy");
  }

  // one word of the name in a .uy domain → the judge decides, both ways.
  // Measured on 146 suppliers (26-12-2026): accepted without a judge, 6 of 17 belonged to someone else.
  for (const match of [true, false]) {
    const { fn, calls } = recordingJudge({ 0: { match, conf: 0.9 } });
    const url = await createWebsiteVerifier({ judge: fn })(
      { name: "CIEMSA CONSTRUCCIONES", rut: "210001234567" },
      [hit("CIEMSA Construcciones SA", "https://www.ciemsa.com.uy")],
    );
    assert.equal(url, match ? "https://www.ciemsa.com.uy" : null);
    assert.equal(calls.length, 1);
  }

  // among strong .uy candidates prefer the canonical (shortest label) domain, no judge
  {
    const verify = createWebsiteVerifier({ judge: throwingJudge });
    const url = await verify(
      { name: "TIENDA INGLESA S A", rut: "210001112223" },
      [
        hit("Panel proveedores", "https://paneltiendainglesa.com.uy/contacto.php"),
        hit("Tienda Inglesa", "https://www.tiendainglesa.com.uy/"),
      ],
    );
    assert.equal(url, "https://www.tiendainglesa.com.uy/");
  }

  // namesake on a foreign TLD → goes to the judge; judge says NO → null (fails closed)
  {
    const { fn, calls } = recordingJudge({ 0: { match: false, conf: 0.9 } });
    const verify = createWebsiteVerifier({ judge: fn });
    const url = await verify(
      { name: "INNOVALUY SRL", rut: "210009999001" },
      [hit("Innovaluy - Italian Furniture", "https://www.innovaluy.it")],
    );
    assert.equal(url, null);
    assert.equal(calls.length, 1, "judge should have been consulted");
  }

  // plausible .com, judge says YES → accepted
  {
    const { fn } = recordingJudge({ 0: { match: true, conf: 0.88 } });
    const verify = createWebsiteVerifier({ judge: fn });
    const url = await verify(
      { name: "ACME SERVICIOS SA", rut: "210004440001" },
      [hit("Acme Servicios - Uruguay", "https://www.acmeservicios.com")],
    );
    assert.equal(url, "https://www.acmeservicios.com");
  }

  // judge returns nothing (transport error) → fail closed → null
  {
    const emptyJudge: JudgeFn = async () => new Map();
    const verify = createWebsiteVerifier({ judge: emptyJudge });
    const url = await verify(
      { name: "ACME SERVICIOS SA", rut: "210004440001" },
      [hit("Acme Servicios - Uruguay", "https://www.acmeservicios.com")],
    );
    assert.equal(url, null);
  }

  // all candidates are aggregators → null, judge never called
  {
    const verify = createWebsiteVerifier({ judge: throwingJudge });
    const url = await verify(
      { name: "ANCAP", rut: "210000000001" },
      [hit("ANCAP", "https://www.facebook.com/ANCAPuy"), hit("ANCAP", "https://uy.linkedin.com/company/ancap")],
    );
    assert.equal(url, null);
  }

  // Una palabra que llevan muchas empresas no prueba nada: decide el juez.
  {
    const { fn, calls } = recordingJudge({});
    const verify = createWebsiteVerifier({ judge: fn, identifies: word => word !== "taller" && word !== "montevideo" });
    assert.equal(await verify({ name: "TALLER PEREZ", rut: "1" }, [hit("Taller", "https://tallergomez.com.uy")]), null);
    assert.equal(calls.length, 1);
    assert.equal(await verify({ name: "GRAFICA MONTEVIDEO SA", rut: "1" }, [hit("Montevideo", "https://montevideo.gub.uy/")]), null);
    assert.equal(calls.length, 2, "un dominio del Estado nunca se acepta sin juez");
    assert.equal(await verify({ name: "ARNALDO CASTRO S A", rut: "1" }, [hit("Arnaldo Castro", "https://www.arnaldocastro.com.uy/contacto")]), "https://www.arnaldocastro.com.uy/");
    assert.equal(calls.length, 2, "el dominio que dice el nombre completo no gasta juez");
    assert.equal(await verify({ name: "ESTANCIA EL ROBLE S.R.L.", rut: "1" }, [hit("Roble", "https://roble.com.uy/")]), null);
    assert.equal(calls.length, 3, "una palabra del nombre no alcanza: decide el juez");
    assert.equal(await verify({ name: "BOOST SAS", rut: "1" }, [hit("Boost", "https://boostsports.com.uy/")]), null);
    assert.equal(calls.length, 4, "un dominio que dice otra cosa además del nombre: decide el juez");
  }

  // Un nombre de una sola palabra lo tienen varias empresas: decide el juez, con lo que vende el proveedor.
  // Los cuatro se aceptaron sin juez y eran de otra empresa.
  for (const [name, url, sells] of [
    ["SCOUT S.R.L.", "https://scouts.org.uy/", "LIMPIEZA INTEGRAL DE LOCALES"],
    ["HABITUE SOCIEDAD ANONIMA", "https://habitue.uy/", "SERVICIO DE ALMUERZO/CENA"],
    ["SOLUTECH SOCIEDAD ANONIMA", "https://www.solutech.uy/", "IMPERMEABILIZACION DE AZOTEA"],
    ["EMPATIA URUGUAY", "https://empatia.uy/", "SERVICIO DE CONSULTORIA"],
  ] as const) {
    const { fn, calls } = recordingJudge({ 0: { match: false, conf: 0.9 } });
    assert.equal(await createWebsiteVerifier({ judge: fn })({ name, rut: "1", sells: [sells, "OTRA COSA"] }, [hit(name, url)]), null, name);
    assert.equal(calls[0]![0]!.sells, `${sells}; OTRA COSA`);
  }

  // Los rubros llegan al texto que lee el modelo. Sin rubros lo dice.
  {
    let prompt = "";
    const judge = createWebsiteJudge({ apiKey: "k", call: async (o: any) => { prompt = o.prompt; return { data: { verdicts: [{ i: 0, match: false, conf: 1 }, { i: 1, match: false, conf: 1 }] } } as any; } });
    await judge([{ i: 0, name: "SCOUT", candidate: "x", sells: "LIMPIEZA" }, { i: 1, name: "OTRA", candidate: "y" }]);
    assert.deepEqual(prompt.split("\n").map(l => l.match(/vende_al_estado="([^"]*)"/)?.[1]), ["LIMPIEZA", "sin datos"]);
  }

  // Un sitio que la revisión descartó no llega al juez. Para otro proveedor sí es candidato.
  {
    const { fn, calls } = recordingJudge({ 0: { match: true, conf: 0.9 } });
    const site = (rut: string) => createWebsiteVerifier({ judge: fn })({ name: "SCOUT S.R.L.", rut }, [hit("Scouts", "https://www.scouts.org.uy/contacto")]);
    assert.equal(await site("218063900012"), null);
    assert.equal(calls.length, 0);
    assert.equal(await site("210000000001"), "https://www.scouts.org.uy/");
  }

  // Un modelo que no responde no es un «no».
  {
    const judge = createWebsiteJudge({ apiKey: "k", call: async () => { throw new Error("429"); } });
    await assert.rejects(judge([{ i: 0, name: "X", candidate: "x" }]));
  }

  // Una respuesta incompleta tampoco es un «no». El índice puede venir como texto.
  {
    const answer = (verdicts: unknown) => createWebsiteJudge({ apiKey: "k", call: async () => ({ data: { verdicts } }) as any });
    const pairs = [{ i: 0, name: "X", candidate: "x" }, { i: 1, name: "X", candidate: "y" }];
    for (const bad of [[], undefined, [{ i: 0, match: false, conf: 1 }], [{ i: 0, match: true, conf: 0.3 }]]) await assert.rejects(answer(bad)(pairs));
    assert.equal((await answer([{ i: 0, match: true, conf: 0.99 }])(pairs)).get(0)?.match, true, "un sitio ya aceptado no se pierde");
    const ok = await answer([{ i: "0", match: true, conf: 0.9 }, { i: 1, match: false, conf: 0.9 }])(pairs);
    assert.deepEqual([ok.get(0)?.match, ok.get(1)?.match], [true, false]);
  }

  // Un «sí» de un modelo débil necesita el de Claude. Un «no» no se consulta, y sin Claude la búsqueda queda sin terminar.
  {
    const seen: string[] = [];
    const says = (modelUsed: string, verdicts: unknown) => async (o: any) => { seen.push(`${modelUsed}:${o.prompt.split("\n").length}`); return { data: { verdicts }, modelUsed } as any; };
    const pairs = [{ i: 0, name: "X", candidate: "x" }, { i: 1, name: "X", candidate: "y" }];
    const first = [{ i: 0, match: true, conf: 0.9 }, { i: 1, match: false, conf: 0.9 }];
    const run = (call: any, confirm: any) => createWebsiteJudge({ apiKey: "k", call, confirm })(pairs);
    assert.equal((await run(says("gemini", first), says("claude:sonnet", [{ i: 0, match: false, conf: 0.9 }]))).get(0)?.match, false);
    assert.deepEqual(seen.splice(0), ["gemini:2", "claude:sonnet:1"], "sólo se confirma lo aceptado");
    assert.equal((await run(says("gemini", first), says("claude:sonnet", [{ i: 0, match: true, conf: 0.8 }]))).get(0)?.match, true);
    const never = async () => { throw new Error("sin cuota"); };
    await assert.rejects(run(says("gemini", first), never), ConfirmationError);
    await assert.rejects(run(says("gemini", [first[0]]), says("claude:sonnet", [{ i: 0, match: false, conf: 0.9 }])),
      (e: Error) => !(e instanceof ConfirmationError), "Gemini omitió uno y Claude rechazó el otro: falta un veredicto");
    assert.equal(isClaudeBusy(new ClaudeAgentHttpError(0, "reserved_for_interactive", "")), true);
    assert.equal(isClaudeBusy(new ClaudeAgentHttpError(0, "unreachable", "")), false);
    assert.equal(isClaudeBusy(new ClaudeAgentHttpError(401, "http_401", "")), false);
    assert.equal((await run(says("claude:sonnet", first), never)).get(0)?.match, true, "Claude no se confirma a sí mismo");
    assert.equal((await run(says("gemini", [{ i: 0, match: false, conf: 0.9 }, { i: 1, match: false, conf: 0.9 }]), never)).size, 2);
  }

  // Un apellido común solo no evita al juez.
  {
    const { fn, calls } = recordingJudge({});
    const verify = createWebsiteVerifier({ judge: fn, identifies: word => word !== "castro" });
    assert.equal(await verify({ name: "CASTRO HNOS S.R.L.", rut: "1" }, [hit("Castro", "https://castro.com.uy/")]), null);
    assert.equal(calls.length, 1);
  }

  // Con la función real: una palabra de rubro no identifica, aunque la lleve una sola empresa.
  {
    const identifies = identifyingWord(["SERVICIOS INTEGRALES S.R.L.", "SALHON S A", ...Array.from({ length: 40 }, (_, i) => `INTEGRALES E${i}XYZ`)]);
    assert.deepEqual(["servicios", "integrales", "salhon"].map(identifies), [false, false, true]);
    const { fn, calls } = recordingJudge({});
    const verify = createWebsiteVerifier({ judge: fn, identifies });
    assert.equal(await verify({ name: "SERVICIOS INTEGRALES S.R.L.", rut: "1" }, [hit("Servicios", "https://serviciosintegrales.com.uy/")]), null);
    assert.equal(calls.length, 1);
  }

  // La marca o la sigla: el juez ve el candidato, con el resumen. Una noticia sin el nombre completo no llega.
  {
    const { fn, calls } = recordingJudge({ 0: { match: true, conf: 0.9 } });
    const verify = createWebsiteVerifier({ judge: fn });
    const input = { name: "INTERAMERICANA DE COMPUTOS S A", rut: "1" };
    assert.equal(await verify(input, [hit("InCoSA", "https://www.incosa.com.uy/quienes-somos")]), "https://www.incosa.com.uy/");
    const said = { url: "https://edenred.com.uy/terminos", title: "Términos", snippet: "Luncheon  Tickets S.A. es titular" };
    assert.equal(await verify({ name: "LUNCHEON TICKETS S A", rut: "1" }, [said]), "https://edenred.com.uy/");
    assert.ok(calls[1]![0]!.candidate.endsWith("Términos | Luncheon Tickets S.A. es titular"));
    assert.equal(await verify(input, [{ url: "https://diario.uy/x", title: "Una noticia", snippet: "Una empresa interamericana" }]), null);
    assert.equal(calls.length, 2);
  }

  // Muchas páginas ajenas con el nombre en el título no tapan al sitio propio.
  {
    const listed = (n: number, title: string) => Array.from({ length: n }, (_, i) => hit(title, `https://listado${i}.com/x`));
    const verify = (real: string) => createWebsiteVerifier({ judge: async pairs => new Map(pairs.map(p => [p.i, { i: p.i, match: p.candidate.startsWith(real), conf: 0.9 }])) });
    assert.equal(await verify("-")({ name: "ACME CONSTRUCCIONES SA", rut: "1" },
      [...listed(9, "Acme Construcciones"), hit("Inicio", "https://acmeconstrucciones.com.uy/")]), "https://acmeconstrucciones.com.uy/");
    assert.equal(await verify("edenred")({ name: "LUNCHEON TICKETS S A", rut: "1" },
      [...listed(9, "Luncheon Tickets"), { url: "https://edenred.com.uy/", title: "Edenred", snippet: "Luncheon Tickets S.A." }]), "https://edenred.com.uy/");
  }

  // Se guarda la portada. En un dominio compartido, la ruta es parte del sitio.
  {
    const { fn } = recordingJudge({ 0: { match: true, conf: 0.9 } });
    const site = (url: string) => createWebsiteVerifier({ judge: fn })({ name: "MACABOTTA SAS", rut: "1" }, [hit("Macabotta", url)]);
    assert.equal(await site("https://www.macabotta.com/terminos?x=1"), "https://www.macabotta.com/");
    for (const kept of ["https://linktr.ee/macabotta", "https://about.me/macabotta", "https://grupoandes.com.uy/macabotta/contacto"]) assert.equal(await site(kept), kept);
    assert.equal(await site("https://maca.wixsite.com/macabotta"), "https://maca.wixsite.com/macabotta");
    assert.equal(await site("https://www.gub.uy/macabotta/institucional"), "https://www.gub.uy/macabotta/institucional");
  }

  // Un gremio que le vende al Estado conserva su sitio.
  assert.equal(isDirectoryUrl("http://www.ceprotur.com.uy/"), false);
  assert.equal(isDirectoryUrl("https://www.impo.com.uy/"), false);

  // Una etiqueta o una noticia habla de la empresa: no es su sitio. En el dominio propio sí vale.
  {
    const yes = createWebsiteVerifier({ judge: async pairs => new Map(pairs.map(p => [p.i, { i: p.i, match: true, conf: 0.9 }])) });
    const site = (name: string, url: string, shown?: string) => yes({ name, rut: "1" }, [{ ...hit(name, url), ...(shown ? { shown } : {}) }]);
    assert.equal(await site("GAMESA URUGUAY SRL", "https://temac.com.uy/", "https://temac.com.uy/tag/siemens-gamesa/"), null);
    assert.equal(await site("COOPERATIVA CEMPAN", "https://fcpu.coop.uy/", "https://fcpu.coop.uy/Noticias/"), null);
    assert.equal(await site("COOPERATIVA CEMPAN", "https://fcpu.coop.uy/noticias/cempan"), null);
    for (const [name, page] of [["GAMESA URUGUAY SRL", "https://energiauruguay.com/tag/gamesa/"], ["ACME SERVICIOS", "https://portalservicios.com/noticias/acme"]] as const) assert.equal(await site(name, page), null, page);
    assert.equal(await site("INTENDENCIA DE MONTEVIDEO", "https://montevideo.gub.uy/noticias/obra"), "https://montevideo.gub.uy/noticias/obra");
    assert.equal(await site("INTERAMERICANA DE COMPUTOS S A", "https://incosa.com.uy/novedades/"), "https://incosa.com.uy/");
    assert.equal(await site("AXIOFORCE INC", "https://axioforce.com/", "https://axioforce.com/blog/"), "https://axioforce.com/");
    assert.equal(await site("PUIG Y CIA S A", "https://otramarca.com/", "https://otramarca.com/contacto/"), "https://otramarca.com/");
  }

  // empty hits → null
  {
    const verify = createWebsiteVerifier({ judge: throwingJudge });
    assert.equal(await verify({ name: "X", rut: "1" }, []), null);
  }

  // a directory listing about the company (even a title match) is never the site → null, no judge
  {
    const verify = createWebsiteVerifier({ judge: throwingJudge });
    const url = await verify(
      { name: "TEYMA URUGUAY S A", rut: "210007778889" },
      [
        hit("Teyma Uruguay SA - Uruguay XXI", "https://www.uruguayxxi.gub.uy/en/service-directory/teyma-uruguay-sa/"),
        hit("Teyma Uruguay | Dun & Bradstreet", "https://www.dnb.com/business-directory/company-profiles.teyma.html"),
      ],
    );
    assert.equal(url, null);
  }

  console.log("ok: website verify");
}
main().catch((e) => { console.error(e); process.exit(1); });
