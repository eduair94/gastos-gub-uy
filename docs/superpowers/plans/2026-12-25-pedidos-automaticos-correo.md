# Pedidos automáticos, etapa 1 (correo): plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** el sitio pide por correo, con la firma del dueño, los documentos de las compras con un precio sin explicación.

**Architecture:** la lógica de decisión es pura y vive en `shared/info-requests/`. Un job selecciona, avisa y envía. Nitro atiende los enlaces firmados del dueño. La ficha lee un estado público recortado.

**Tech Stack:** tsx, Mongoose 9, nodemailer 11, Resend (sólo avisos al dueño), Nuxt 3.

**Spec:** [2026-12-25-pedidos-automaticos-design.md](../specs/2026-12-25-pedidos-automaticos-design.md)

## Global Constraints

- `INFO_REQUESTS_ENABLED` apagado por defecto. Apagado, el job no escribe ni envía: sólo escribe en el log.
- La identidad del dueño vive en el `.env`. No aparece en la base, el repo, un log, un aviso ni la API.
- El texto no dice «anomalía», «sobreprecio» ni «irregularidad». La IA no redacta nada.
- Filtro: `UNEXPLAINED_PRICE`, precio ≥ 2 × techo, exceso ≥ $ 20.000, veredicto con 48 h y `dataVersion` vigente.
- Topes: 5 compras por pedido, 1 pedido por autoridad cada 30 días, 3 pedidos cada 7 días.
- Envío: 24 h después del aviso, días hábiles, de 09:00 a 17:00 de Uruguay.
- Plazo: 20 días hábiles, una prórroga de 20.
- Una sola vez por compra. Ante la duda, `uncertain`, sin reintento.
- Prosa en STE100. Props opcionales `?: T | undefined`. Modelos con guarda y `{ collection }`. Índices en `scripts/ensure-indexes.ts`.
- Suites, typecheck completo y build corren con `SRV_NAME=gastos-gub-pedidos ~/.claude/tools/srv run`.

## Review Focus

1. El dueño cancela en el mismo segundo del envío: gana uno solo, y la página dice cuál. (Tarea 5)
2. Una compra tiene dos artículos anómalos: aparece una vez, con los dos artículos. (Tarea 1)
3. La anomalía se explica entre el aviso y el envío: esa compra no sale. (Tarea 4)
4. El dueño abre un enlace ya usado: ve el estado actual, no un error. (Tarea 5)
5. El aviso falla y el correo vuelve a andar: el pedido se avisa otra vez y las 24 h cuentan desde ese aviso. (Tarea 4)

---

### Task 1: Reglas puras

**Files:** Create `shared/info-requests/{authorities,select,deadline,state}.ts`. Modify `shared/info-request.ts`. Test `tests/unit/test-info-requests-rules.ts`, con el `check()` de `tests/unit/test-info-request.ts`.

**Interfaces (Produces):**

```ts
// authorities.ts
export type RequestChannel = "email" | "saip" | "quesabes";
export interface RequestAuthority { name: string; channel: RequestChannel; address?: string | undefined; sourceUrl: string; verifiedAt: string; trial?: boolean | undefined }
export const REQUEST_AUTHORITIES: Readonly<Record<string, RequestAuthority>>;
export function requestAuthorityKey(buyerId: string | null | undefined): string | null; // "1-*" y "80".."98" → buyer.id exacto; resto → inciso
// select.ts
export interface RequestItem { anomalyId: string; description: string; unitPrice: number; currency: string }
export interface RequestPurchase { compraId: string; releaseId: string; organism: string; subject?: string | undefined; suppliers: string[]; officialUrl: string; excessUyu: number; items: RequestItem[] }
export interface Candidate { authorityKey: string; purchase: RequestPurchase }
export interface PriorRequest { authorityKey: string; status: RequestStatus; createdAt: Date }
export const LIMITS = { ratio: 2, excessUyu: 20_000, verdictAgeHours: 48, purchases: 5, authorityDays: 30, weekly: 3 } as const;
export function qualifies(f: { price: number; ceiling: number; excessUyu: number | null; scoredAt: Date | null; versionMatches: boolean }, now: Date): boolean;
export function mergePurchases(list: Candidate[]): Candidate[];
export function planRequests(candidates: Candidate[], prior: PriorRequest[], authorities: Readonly<Record<string, RequestAuthority>>, now: Date): { authorityKey: string; purchases: RequestPurchase[] }[];
// deadline.ts (días "YYYY-MM-DD" de Uruguay)
export function isBusinessDay(day: string): boolean;
export function addBusinessDays(day: string, n: number): string;
export function uruguayClock(at: Date): { day: string; hour: number };
export function nextSendSlot(notifiedAt: Date): Date;
// state.ts
export type RequestStatus = "scheduled" | "sending" | "sent" | "needs_owner" | "answered" | "denied" | "redirected" | "overdue" | "cancelled" | "failed" | "uncertain";
export type OwnerAction = "cancel" | "answered" | "denied" | "redirected" | "extended" | "bounced" | "delivered" | "overdue";
export const PUBLIC_STATUSES: readonly RequestStatus[]; // sent, answered, denied, redirected, overdue
export function nextStatus(from: RequestStatus, action: OwnerAction): RequestStatus | null;
// info-request.ts
export function buildAnomalyRequest(authorityName: string, purchases: readonly RequestPurchase[]): InfoRequest; // sin identidad
```

- [ ] **Step 1: escribir el test.** Aserciones obligatorias:

```ts
requestAuthorityKey("29-6") === "29"; requestAuthorityKey("1-3") === "1-3"; requestAuthorityKey("98-2") === "98-2"; requestAuthorityKey(null) === null;
qualifies({ price: 200, ceiling: 100, excessUyu: 20_000, scoredAt: hace48h, versionMatches: true }, now) === true;
// false con: price 199, excessUyu 19_999, excessUyu null, scoredAt hace 47 h, scoredAt null, versionMatches false
mergePurchases([compra1 con artículo A, compra1 con artículo B]) // 1 candidato, 2 items, excessUyu sumado
// planRequests: 6 compras de una autoridad → 5, las de mayor exceso; pedido hace 29 días → nada; hace 31 → sí;
// 4 autoridades → 3 pedidos; prior cancelled o failed no cuenta; sin fila o canal "saip" → nada;
// trial: 1 compra; con prior sent, overdue o uncertain → nada; con prior answered, denied o redirected de hace 31 días → hasta 5
isBusinessDay("2027-01-01") === false; isBusinessDay("2027-02-08") === false; // carnaval
isBusinessDay("2027-03-24") === false; // semana de turismo
isBusinessDay("2027-05-17") === false && isBusinessDay("2027-05-18") === true; // feriado corrido al lunes
addBusinessDays("2026-12-28", 20) === "2027-01-27";
nextSendSlot(viernes 09:00:30 UY) → lunes 10:00 UY; nextSendSlot(martes 17:00:30 UY) → jueves 09:00 UY; // días sin feriados
nextStatus("scheduled","cancel") === "cancelled"; nextStatus("sent","cancel") === null; nextStatus("sending","cancel") === null;
nextStatus("sent","extended") === "sent"; nextStatus("uncertain","delivered") === "sent"; nextStatus("sent","bounced") === "failed"; nextStatus("overdue","answered") === "answered";
// texto: nombra cada compra, artículo y ficha oficial; numera 5 documentos; no matchea /anomal|sobreprecio|irregular/i; con 5 compras y campos largos no contiene "undefined"
INFO_REQUEST_TOPIC_KEYS.length === 6; // el panel de lectores no cambia
```

- [ ] **Step 2:** `npx tsx tests/unit/test-info-requests-rules.ts` falla por módulo inexistente.
- [ ] **Step 3: implementar.** Feriados: 1/1, 6/1, lunes y martes de carnaval (Pascua −48 y −47), lunes a viernes de turismo (Pascua −6 a −2), 1/5, 19/6, 18/7, 25/8, 2/11, 25/12. El 19/4, el 18/5 y el 12/10 se corren: martes y miércoles al lunes anterior, jueves y viernes al siguiente. Contar un feriado de más es seguro: retrasa el vencimiento. Contar uno de menos acusa antes de tiempo. `REQUEST_AUTHORITIES` queda vacío hasta la tarea 2. Los documentos pedidos van en una constante propia, con el texto literal de la spec, sección 2.
- [ ] **Step 4:** el test pasa. También pasa `tests/unit/test-info-request.ts`.
- [ ] **Step 5:** commit `feat(pedidos): reglas de selección, plazo y texto`.

### Task 2: Registro de autoridades

**Files:** Modify `shared/info-requests/authorities.ts`. Test: el mismo de la tarea 1.

- [ ] **Step 1:** agregar al test: toda fila `email` tiene `address` con forma de correo, toda fila tiene `sourceUrl` https y `verifiedAt`, y la fila `29` tiene `trial: true`.
- [ ] **Step 2:** buscar en el sitio oficial de cada organismo la vía para la Ley 18.381. Organismos: ASSE (29), Interior (4), OSE (66), MSP (12), Defensa (3), Comisión Administrativa (1-3), ANEP (25), INAU (27). Una dirección entra sólo si la publica el propio organismo para transparencia o acceso a la información. Una dirección general de contacto no entra. Sin dirección, el organismo queda sin fila y se informa al dueño.
- [ ] **Step 3:** cargar las filas, correr el test y commit `feat(pedidos): canales verificados`.

### Task 3: Modelo y correo del dueño

**Files:** Create `shared/models/info_request.ts`, `src/services/owner-mailer.ts`. Modify `shared/models/index.ts`, `scripts/ensure-indexes.ts`, `.env.example`. Test `tests/unit/test-owner-mailer.ts`.

**Interfaces (Produces):**

```ts
export interface IInfoRequest { authorityKey: string; authorityName: string; channel: RequestChannel; address?: string | undefined; purchases: RequestPurchase[]; title: string; body: string; status: RequestStatus; createdAt: Date; notifiedAt?: Date | undefined; sendAfter?: Date | undefined; sentAt?: Date | undefined; dueAt?: string | undefined; extendedAt?: Date | undefined; overdueNoticeAt?: Date | undefined; sendingAt?: Date | undefined; externalUrl?: string | undefined; lastError?: string | undefined }
export const InfoRequestModel: Model<IInfoRequest>; // collection "info_requests"
export type OwnerSendResult = { outcome: "sent"; messageId: string } | { outcome: "rejected" | "unknown"; code: string };
export interface OwnerIdentity { name: string; idNumber: string; address: string; contact: string }
export function ownerIdentityFromEnv(env: NodeJS.ProcessEnv): OwnerIdentity | null; // null si falta un dato
export function classifySmtpError(err: unknown): OwnerSendResult;
export function signLetter(body: string, id: OwnerIdentity): string;
export function createOwnerMailer(env: NodeJS.ProcessEnv): { send(m: { to: string; subject: string; text: string; messageId: string }): Promise<OwnerSendResult> } | null;
```

Variables: `INFO_REQUESTS_ENABLED`, `INFO_REQUESTS_LINK_SECRET`, `INFO_REQUESTS_NOTICE_EMAIL`, `INFO_REQUESTS_OWNER_{NAME,ID,ADDRESS,CONTACT}`, `INFO_REQUESTS_SMTP_{HOST,PORT,USER,PASS}`.

Índices: `purchases.compraId` único, `{status, sendAfter}`, `{authorityKey, createdAt}`.

- [ ] **Step 1: test.** `classifySmtpError`: con `responseCode` 550 o 421 → `rejected`; `command: "CONN"`, `"AUTH PLAIN"` o `"RCPT TO"` → `rejected`; `ETIMEDOUT` con `command: "DATA"`, o un error sin datos → `unknown`. El `code` devuelto nunca incluye `message`. `ownerIdentityFromEnv` devuelve `null` si falta cualquiera de los cuatro. `signLetter` incluye los cuatro.
- [ ] **Step 2:** falla. **Step 3:** implementar; confirmar en la documentación de nodemailer 11 los campos `command` y `responseCode`. **Step 4:** pasa. **Step 5:** commit `feat(pedidos): modelo y correo del dueño`.

### Task 4: Job

**Files:** Create `src/jobs/info-requests.ts` (entrada), `src/jobs/info-requests/{collect,run,notices}.ts`, `src/jobs/lib/rate-table.ts`. Modify `src/jobs/correct-lumpsum-artifacts.ts` (usa el cargador extraído), `src/cronserver.ts`, `package.json`. Test `tests/unit/test-info-requests-run.ts`.

**Interfaces:**

```ts
// run.ts: sin Mongoose ni SMTP; todo entra por `Deps`
export interface Deps { now(): Date; collect(): Promise<Candidate[]>; store: RequestStore; letters: { send(...): Promise<OwnerSendResult> }; notify(kind: "scheduled" | "sent" | "problem" | "due", r: StoredRequest): Promise<boolean>; identity: OwnerIdentity; log(m: string): void }
export function selectRequests(d: Deps): Promise<number>;
export function notifyPending(d: Deps): Promise<number>;
export function sendDue(d: Deps): Promise<number>;
export function remindOverdue(d: Deps): Promise<number>;
```

`RequestStore` ofrece `prior`, `insert` (devuelve `false` ante E11000), `unnotified`, `markNotified`, `due`, `claim(id)` (atómico, `scheduled` → `sending`), `savePurchases`, `finish`, `stale` (en `sending` hace más de 30 minutos) y `pastDue`.

- [ ] **Step 1: test con un store en memoria.**

```ts
// aviso falla → notifiedAt vacío y no sale; al reintentar, sendAfter = nextSendSlot(del segundo aviso)
// antes de 24 h no sale; después sale una vez; dos sendDue simultáneos → 1 envío
// compra que ya no está en collect() → sale del pedido y el texto se rearma; sin compras → cancelled, 0 envíos
// "rejected" → failed; "unknown" → uncertain; ambos avisan y no reintentan en la corrida siguiente
// excepción después de claim → uncertain; un "sending" viejo → uncertain, 0 envíos nuevos
// fuera de horario o en feriado → 0 envíos
// JSON.stringify(store) y los avisos no contienen ningún dato de la identidad; la carta enviada contiene los cuatro
// dueAt = addBusinessDays(día del envío, 20); vencido → 1 aviso, el estado sigue en "sent"
```

- [ ] **Step 2:** falla.
- [ ] **Step 3: implementar.** `collect` lee `anomalies` con `UNEXPLAINED_PRICE` y une `releases` por `id` en una sola consulta. El exceso se pasa a pesos con `toNominalUyu` y el mes de la compra. Los avisos usan `createMailer()` y enlaces `createLinkToken("<id>:<acción>", secret, 90 días)` hacia `/pedidos/accion?token=`. `messageId` es estable por pedido.
- [ ] **Step 4: cron.** Lunes a viernes: `0 9 * * 1-5` con `--select --send`, `0 10-17 * * 1-5` con `--send`. Script `npm run info-requests -- --dry-run`. Sin `INFO_REQUESTS_ENABLED=true` se comporta como `--dry-run`. Encendido y sin identidad, secreto o SMTP, termina con error y nombra la variable, no su valor.
- [ ] **Step 5:** pasa el test y `npx tsc --noEmit`. Commit `feat(pedidos): job de selección, aviso y envío`.

### Task 5: Enlaces del dueño

**Files:** Create `app/server/api/info-requests/action.{get,post}.ts`, `app/server/utils/info-request-action.ts`, `app/pages/pedidos/accion.vue`. Modify los dos locales, `app/nuxt.config.ts` (la página queda fuera del sitemap, junto a `/unsubscribe`). Test `tests/unit/test-info-request-action.ts`.

**Interfaces:** `applyOwnerAction(store, token, secret, input: { externalUrl?: string }, now): Promise<{ ok: boolean; status: RequestStatus | null }>`.

- [ ] **Step 1: test.** Token inválido, vencido o de otra firma → `{ ok: false, status: null }`. Cancelar un `scheduled` → `cancelled`. Cancelar un `sent` → `ok: false`, `status: "sent"`. Repetir la acción → `ok: true`, mismo estado. `delivered` fija `sentAt` y `dueAt`. `externalUrl` sólo acepta `https://quesabes.uy/` y `https://solicitudes.gub.uy/`. `extended` suma 20 días hábiles una sola vez. La escritura exige el estado leído: si cambió en el medio, devuelve el nuevo.
- [ ] **Step 2:** falla. **Step 3:** implementar. `GET` sólo lee: devuelve acción, organismo, compras y estado. `POST` aplica. La página usa `useEmailLink`, que saca el token de la URL, y `noindex`. **Step 4:** pasa. **Step 5:** commit `feat(pedidos): enlaces firmados del dueño`.

### Task 6: Estado en la ficha

**Files:** Create `app/server/utils/info-request-public.ts`. Modify `app/server/api/contracts/[id].get.ts`, `app/components/InfoRequest.vue`, `app/pages/contracts/[id].vue`, los dos locales. Test `tests/unit/test-info-request-public.ts`.

**Interfaces:** `publicInfoRequest(r: IInfoRequest | null): { authorityName; channel; status; sentAt; dueAt; externalUrl } | null`.

- [ ] **Step 1: test.** Devuelve `null` para los seis estados internos. Las claves son exactamente las seis de arriba.
- [ ] **Step 2:** falla. **Step 3:** implementar. La consulta es puntual por `purchases.compraId`, con `maxTimeMS(3000)` y `catch` a `null`: una falla no tira la ficha. El panel dice «Este sitio pidió estos documentos el {fecha}» y el estado. `overdue` dice «Venció el plazo sin respuesta». El armador para lectores sigue debajo. **Step 4:** pasa. **Step 5:** commit `feat(pedidos): estado del pedido en la ficha`.

### Task 7: Documentación y verificación

- [ ] Actualizar `shared/context.md`, `src/jobs/context.md`, `app/server/context.md` y el comentario de `shared/info-request.ts`: los lectores envían su pedido, el sitio envía sólo los propios.
- [ ] Correr en paralelo en el worker: `npm test`, `npx tsc --noEmit`, `npx eslint src shared scripts tests`, build de `app`. Todo termina en 0.
- [ ] Correr `--dry-run` contra producción, sólo lectura. Anotar casos elegidos y segundos. La lectura dura menos de un minuto.
- [ ] Revisar la ficha y la página de acción a 360 px con un pedido de prueba en la base local.
- [ ] Correr `gate-diff.mjs --base origin/master` y el agente `change-reviewer`.
- [ ] Desplegar con `INFO_REQUESTS_ENABLED` apagado. Revisar una ficha en vivo.

### Encendido (acción del dueño)

1. El dueño carga la identidad, la contraseña de aplicación, el buzón y el secreto de los enlaces en el `.env` de producción. El secreto va también en `app/.env`, con el mismo valor. El servidor web lo lee al reiniciar, con el próximo deploy.
2. Primer envío real: `npm run info-requests -- --test-to-owner`. Manda una carta de ejemplo al buzón de avisos, sin tocar la base. Dice si los enlaces andan. Se construye en la tarea 4.
3. `INFO_REQUESTS_ENABLED=true`. El primer pedido a un organismo sigue el aviso de 24 h.
