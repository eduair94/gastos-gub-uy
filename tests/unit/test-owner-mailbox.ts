/**
 * La búsqueda de una respuesta en el buzón del dueño, con un Gmail en memoria.
 *
 *   npx tsx tests/unit/test-owner-mailbox.ts
 */
import { type ImapSession, isAuthentic, type LetterRef, type MailboxFinding, type MessageHead, ownerMailbox, replyQueries } from "../../src/services/owner-mailbox";

let failed = 0;
function check(name: string, condition: boolean, detail: unknown = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${condition ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

const SINCE = new Date("2026-12-28T12:00:00Z");
const LETTER: LetterRef = { messageId: "<pedido-1@sitio.test>", address: "pasiva@asse.test", authority: "ASSE", compraIds: ["7", "8"] };
const CONTEXT = { owner: "duenio@gmail.test", siteSender: "alertas@sitio.test", otherDomains: ["msp.test"], authorities: ["ASSE", "Ministerio de Salud Pública"] };
const head = (from: string, at: string): MessageHead => ({ from, at: new Date(at), threadId: "t1" });

/** `hits` dice qué devuelve cada búsqueda. La clave es `carpeta|trozo de la consulta`. */
function gmail(hits: Record<string, MessageHead[]>, folders: string[] = ["Todos", "Spam", "Papelera"], sources: Record<number, string> = {}) {
  const g = { searches: [] as string[], closed: 0 };
  const session: ImapSession = {
    folders: () => Promise.resolve(folders.length === 3 ? folders : null),
    search: (folder, query) => {
      const key = `${folder}|${typeof query === "string" ? query : `hilo ${query.threadId}`}`;
      g.searches.push(key);
      return Promise.resolve(Object.entries(hits).filter(([k]) => key.startsWith(k.split("|")[0]!) && key.includes(k.split("|")[1]!)).flatMap(([, v]) => v));
    },
    source: (_folder, uid) => Promise.resolve(Buffer.from(sources[uid] ?? "")),
    close: () => {
      g.closed++;
      return Promise.resolve();
    },
  };
  return { g, box: ownerMailbox(() => Promise.resolve(session), CONTEXT) };
}
/** -1 si no se pudo leer. */
const count = (f: MailboxFinding) => (f.state === "read" ? f.messages.length : -1);
const SENT = { "Todos|rfc822msgid": [head("duenio@gmail.test", "2026-12-28T12:00:05Z")] };

async function main() {
  console.log("🧪 consultas");
  const queries = replyQueries(LETTER, SINCE, CONTEXT);
  check("todas miran desde el envío y sin lo propio", queries.every(q => q.includes(`after:${SINCE.getTime() / 1000}`) && q.includes("-from:me") && q.includes("-from:alertas@sitio.test")), queries);
  check("cubren organismo, número, rebote y gub.uy", ["from:asse.test", "subject:(7 OR 8)", "mailer-daemon", "from:gub.uy"].every(x => queries.some(q => q.includes(x))), queries);
  check("la respuesta de otro organismo no cuenta en la búsqueda general", queries.find(q => q.includes("from:gub.uy"))!.includes("-from:msp.test"));

  console.log("🧪 lectura");
  const quiet = gmail(SENT);
  check("la carta está y no hay respuesta", count(await quiet.box.findReply(LETTER, SINCE)) === 0);
  check("mira también spam y papelera", ["Todos|", "Spam|", "Papelera|"].every(f => quiet.g.searches.filter(s => s.startsWith(f) && s.includes("from:asse.test")).length === 1), quiet.g.searches);
  check("cierra la conexión", quiet.g.closed === 1);

  const answered = await gmail({ ...SENT, "Spam|from:asse.test": [head("mesa@asse.test", "2027-01-05T12:00:00Z")], "Todos|subject:": [head("x@asse.test", "2027-01-02T12:00:00Z")] }).box.findReply(LETTER, SINCE);
check("los da todos, sólo con dominio, fecha y si están en spam", JSON.stringify(answered) === JSON.stringify({ state: "read", messages: [
    { from: "asse.test", at: "2027-01-02T12:00:00.000Z", hidden: false },
    { from: "asse.test", at: "2027-01-05T12:00:00.000Z", hidden: true },
  ] }), answered);
  const twice = await gmail({ ...SENT, "Todos|from:asse.test": [head("mesa@asse.test", "2027-01-05T12:00:00Z")], "Todos|hilo t1": [head("mesa@asse.test", "2027-01-05T12:00:00Z")] }).box.findReply(LETTER, SINCE);
  check("un mensaje que aparece en dos búsquedas cuenta una vez", count(twice) === 1, twice);

  const thread = await gmail({ ...SENT, "Todos|hilo t1": [head("duenio@gmail.test", "2026-12-29T12:00:00Z"), head("persona@otro.test", "2026-12-30T12:00:00Z")] }).box.findReply(LETTER, SINCE);
  check("una respuesta en el hilo cuenta, venga de donde venga", thread.state === "read" && thread.messages[0]?.from === "otro.test", thread);
  const own = await gmail({ ...SENT, "Todos|hilo t1": [head("Duenio@Gmail.test", "2026-12-29T12:00:00Z")] }).box.findReply(LETTER, SINCE);
  check("un mensaje propio en el hilo no es respuesta", count(own) === 0, own);
  const old = await gmail({ ...SENT, "Todos|hilo t1": [head("mesa@asse.test", "2026-12-28T11:00:00Z")] }).box.findReply(LETTER, SINCE);
  check("en el hilo sólo cuenta lo posterior", count(old) === 0, old);

  const noLetter = gmail({ "Todos|from:asse.test": [] });
  check("si no ve la carta enviada, no puede afirmar nada", (await noLetter.box.findReply(LETTER, SINCE)).state === "unreadable" && noLetter.g.closed === 1);
  check("si Gmail oculta spam o papelera, tampoco", (await gmail(SENT, ["Todos", "Papelera"]).box.findReply(LETTER, SINCE)).state === "unreadable");
  const broken = ownerMailbox(() => Promise.reject(new Error("clave mala")), CONTEXT);
  check("si Gmail no abre, es ilegible y no rompe", (await broken.findReply(LETTER, SINCE)).state === "unreadable");

  console.log("🧪 el portal de trámites");
  const portal = (name: string) => ({ ...head("x_tramites@tramitesenlinea.gub.uy", "2026-12-29T12:00:00Z"), name });
  const acks = async (name: string) => count(await gmail({ ...SENT, "Todos|from:gub.uy": [portal(name)] }).box.findReply(LETTER, SINCE));
  check("el aviso de otro organismo no cuenta para este", await acks("Ministerio de Salud Pública") === 0 && await acks("Ministerio de Turismo") === 0);
  check("el propio cuenta, y uno desconocido también", await acks("ASSE") === 1 && await acks("Portal de trámites") === 1);

  console.log("🧪 lectura de la respuesta");
  const PASS = "mx.google.com; dkim=pass header.i=@asse.test header.s=s1; spf=pass (google.com: ok) smtp.mailfrom=mesa@asse.test";
  const eml = (results: string) => [
    `Authentication-Results: ${results}`, "From: Mesa <mesa@asse.test>", "Subject: Re: Solicitud", "MIME-Version: 1.0", "Content-Type: multipart/mixed; boundary=b", "",
    "--b", "Content-Type: text/plain; charset=utf-8", "", "Se adjunta la resolucion.", "", "> CEDULA-SECRETA", "",
    "--b", "Content-Type: application/pdf; name=r.pdf", "Content-Disposition: attachment; filename=r.pdf", "Content-Transfer-Encoding: base64", "", "JVBERi0=", "--b--", "",
  ].join("\r\n");
  const from = (address: string, folder = "Todos") => ({ [`${folder}|hilo t1`]: [{ ...head(address, "2027-01-05T12:00:00Z"), uid: 9 }] });
  const read = (hits: Record<string, MessageHead[]>, results = PASS, known = () => false) => gmail({ ...SENT, ...hits }, undefined, { 9: eml(results) }).box.readReplies(LETTER, SINCE, known);
  const [reply] = await read(from("mesa@asse.test")) ?? [];
  check("devuelve el texto propio y el adjunto, sin la carta citada", reply?.text === "Se adjunta la resolucion." && reply.inThread && reply.attachments[0]?.content.toString() === "%PDF-", reply);
  check("no lee un mensaje que ya está en la base", (await read(from("mesa@asse.test"), PASS, () => true))?.length === 0);
  check("no lee a un remitente de otro dominio, aunque esté en el hilo", (await read(from("mesa@falso.test")))?.length === 0);
  check("no lee lo que está en spam", (await read(from("mesa@asse.test", "Spam")))?.length === 0);
  check("no lee un remitente que Gmail no autenticó", (await read(from("mesa@asse.test"), "mx.google.com; dkim=fail header.i=@asse.test; spf=softfail smtp.mailfrom=mesa@asse.test"))?.length === 0);
  check("la firma de otro dominio no sirve", !isAuthentic("mx.google.com; dkim=pass header.i=@falso.test; spf=pass smtp.mailfrom=x@falso.test", "asse.com.uy"));
  const forged = "dkim=pass+header.d=asse.test@falso.test";
  for (const [name, results] of [
    ["SPF de otro dominio", `mx.google.com; spf=pass (google.com: domain of ${forged} designates 1.2.3.4 as permitted sender) smtp.mailfrom=${forged}`],
    ["SPF dudoso", `mx.google.com; spf=softfail (google.com: domain of transitioning ${forged} does not designate) smtp.mailfrom=${forged}`],
    ["DKIM con otra arroba", "mx.google.com; dkim=pass header.i=x.asse.test@falso.test header.s=s"],
    ["una dirección entre comillas", 'mx.google.com; spf=pass smtp.mailfrom="x; dkim=pass header.i=@asse.test"@falso.test'],
    ["un paréntesis sin cerrar", "mx.google.com; spf=pass (domain of a) dkim=pass header.i=@asse.test) smtp.mailfrom=x@falso.test"],
    ["una firma que falla", "mx.google.com; dkim=fail header.i=@asse.test; dkim=pass header.i=@falso.test"],
  ] as const) check(`no engaña ${name}`, !isAuthentic(results, "asse.test"));
  check("vale sólo SPF, o sólo DKIM", isAuthentic("mx.google.com; spf=pass (google.com: ok) smtp.mailfrom=mesa@asse.test", "asse.test") && isAuthentic("mx.google.com; dkim=pass header.i=@asse.test header.s=s header.b=x; spf=none smtp.mailfrom=x@otro.test", "asse.test"));
  check("un encabezado que no puso Gmail no sirve", !isAuthentic(`falso.test; ${PASS}`, "asse.test"));
  check("un subdominio del organismo sirve", isAuthentic("mx.google.com; dkim=pass header.d=asse.com.uy", "correo.asse.com.uy"));
  check("sin la carta enviada no lee nada", await gmail(from("mesa@asse.test")).box.readReplies(LETTER, SINCE, () => false) === null);

  if (failed) {
    console.error(`\n❌ ${failed} fallas`);
    process.exit(1);
  }
  console.log("\n✅ buzón del dueño");
}
void main();
