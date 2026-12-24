/**
 * Public-information request of a purchase (issue #30).
 *
 *   npx tsx tests/unit/test-info-request.ts
 */
import { buildInfoRequest, infoRequestAuthority, infoRequestUrl } from "../../shared/info-request";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${detail}`}`);
}

console.log("🧪 info request");
check("an executing unit goes to its ministry", infoRequestAuthority("10-3") === "mtop");
check("a buyer with its own page wins over the inciso", infoRequestAuthority("2-8") === "onsc");
check("the Intendencia has a page", infoRequestAuthority("98-1") === "im");
check("the Junta is not the Intendencia", infoRequestAuthority("98-2") === null, infoRequestAuthority("98-2"));
check("inciso 1 needs the exact chamber", infoRequestAuthority("1-9") === null);
check("no buyer, no authority", infoRequestAuthority(undefined) === null && infoRequestAuthority("") === null);

const purchase = {
  compraId: "1125111",
  organism: "Banco de Seguros del Estado",
  subject: `ADQUISICIÓN DE\n MEDICAMENTOS ${"x".repeat(20)} ${"palabra ".repeat(60)}`,
  suppliers: ["CELSIUS S A", "EDATIR"],
  officialUrl: "https://www.comprasestatales.gub.uy/consultas/detalle/id/1125111",
};
const request = buildInfoRequest(purchase, ["pagos", "resolucion"]);
check("the letter names the purchase, the law and the supplier", ["1125111", "18.381", "CELSIUS S A, EDATIR"].every((s) => request.body.includes(s)));
check("only the chosen documents, in a fixed order", /1\. La resolución[^\n]*\n2\. Las facturas/.test(request.body) && !request.body.includes("3. "));
check("a long subject is cut at a whole word", /palabra…\n/.test(request.body), request.body);
check("the subject stays on one line", request.body.includes("ADQUISICIÓN DE MEDICAMENTOS"));

const bare = buildInfoRequest({ compraId: "1", organism: "X", officialUrl: "u" }, ["pliego"]);
check("missing facts leave no empty line", !bare.body.includes("Objeto") && !bare.body.includes("undefined"));

const url = new URL(infoRequestUrl("53-1", request)!);
check("the link opens the form of that body", url.origin === "https://quesabes.uy" && url.pathname === "/new/bse", url.href);
check("the form receives the letter untouched", url.searchParams.get("body") === request.body && url.searchParams.get("title") === request.title);
check("the longest letter fits in a URL", url.href.length < 4000, url.href.length);
check("no page, no link", infoRequestUrl("80-1", request) === null);

process.exit(failed ? 1 : 0);
