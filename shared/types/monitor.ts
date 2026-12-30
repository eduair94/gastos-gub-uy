// Monitor de Llamados + auth — shared model interfaces.
// Kept separate from database.ts so the large OCDS types file stays focused.
//
// Optional properties are declared `?: T | undefined` (not just `?: T`) because
// the repo compiles with `exactOptionalPropertyTypes`, and these docs are built
// by projecting possibly-undefined OCDS fields — an explicitly-undefined value
// must be assignable.
import type { Document } from 'mongoose'

export type NotificationFrequency = 'instant' | 'daily'

/**
 * Cadencia del newsletter. NO confundir con `NotificationFrequency`, que rige las alertas de
 * llamados: son dos preferencias distintas del mismo usuario y comparten la palabra 'daily'.
 */
export type NewsletterFrequency = 'daily' | 'weekly'

// Delivery channels for a matched llamado. `inapp` is the persistent inbox
// (always on); the rest are external and opt-in per user + connection state.
export type NotificationChannel = 'email' | 'push' | 'telegram' | 'inapp'

// Per-channel opt-in. Absent on legacy users → treat as the DEFAULT_CHANNELS
// below (email + inapp on), gated by the master `enabled`.
export interface INotificationChannels {
  email: boolean
  push: boolean
  telegram: boolean
  inapp: boolean
}

// A linked Telegram chat. Set by the bot webhook after a valid /start <token>.
export interface ITelegramLink {
  chatId: string
  username?: string | undefined
  linkedAt: Date
  active: boolean
}

export interface IUser extends Document {
  uid: string
  email: string
  emailVerified: boolean
  emailVerification?: { token: string; email: string; sentAt: Date[]; expiresAt: Date } | undefined
  displayName?: string | undefined
  photoURL?: string | undefined
  providers: string[]
  role: 'user' | 'admin'
  locale: 'es' | 'en'
  status: 'active' | 'disabled'
  notificationPrefs: {
    enabled: boolean
    frequency: NotificationFrequency
    // Optional for backward compat — see resolveChannels() in shared/alerts.
    channels?: INotificationChannels | undefined
  }
  newsletter?: {
    subscribed: boolean
    subscribedAt?: Date | undefined
    unsubscribedAt?: Date | undefined
    source?: 'registration' | 'login' | 'account' | undefined
    /** Cadencia del envío. Ausente se lee como 'daily' — ver el modelo. */
    frequency?: NewsletterFrequency | undefined
    frequencyChangedAt?: Date | undefined
  } | undefined
  // Present only once the user links a Telegram chat.
  telegram?: ITelegramLink | undefined
  unsubscribeToken: string
  watchCount: number
  lastLoginAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}

// One browser/device push endpoint. A user may have several (multi-device).
// Deactivated (active:false) on a 404/410 from the push service.
export interface IPushSubscription extends Document {
  userId: string
  endpoint: string
  keys: { p256dh: string, auth: string }
  userAgent?: string | undefined
  active: boolean
  failureCount: number
  lastSuccessAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}

export type KeywordMode = 'any' | 'all'

export interface IWatch extends Document {
  userId: string
  name: string
  active: boolean
  categories: string[]
  keywords: string[]
  keywordMode: KeywordMode
  buyers: string[]
  minValue?: number | undefined
  maxValue?: number | undefined
  procurementMethods?: string[] | undefined
  lastMatchedAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}

export type OpenCallStatus = 'open' | 'clarification' | 'amended' | 'closed' | 'awarded' | 'cancelled'

export interface IOpenCallItem {
  description?: string | undefined
  classificationId?: string | undefined
  classificationLabel?: string | undefined
  quantity?: number | undefined
  unit?: { id?: string | undefined, name?: string | undefined } | undefined
}

export interface IOpenCallDocument {
  title?: string | undefined
  url: string
  format?: string | undefined
  datePublished?: Date | undefined
  documentType?: string | undefined
}

// Cached AI pliego summary. Advisory only — the disclaimer is always shown and
// the deadline shown to users comes from the OCDS tenderPeriod, never from here.
export interface IPliegoSummary {
  objeto: string
  requisitosClave: string[]
  // Documentos/formularios que el oferente debe presentar con la oferta.
  documentacionRequerida: string[]
  // Cómo cotizar: moneda, impuestos, ajuste, plazo de mantenimiento de la oferta.
  formaCotizacion?: string | undefined
  plazos: {
    recepcionOfertas?: string | undefined
    aperturaOfertas?: string | undefined
    consultas?: string | undefined
  }
  // Plazo de entrega o ejecución del contrato.
  plazoEjecucion?: string | undefined
  garantias?: string | undefined
  criteriosEvaluacion: string[]
  montoReferencia?: string | undefined
  observaciones: string[]
  model: string
  generatedAt: Date
  sourceDocs: string[]
  // Supported attachments that were reachable but had no extractable text
  // (commonly scanned PDFs). The UI discloses these as not analyzed.
  unreadableDocs?: string[] | undefined
  disclaimer: string
  // Signature of the pliego documents this summary was built from. When the call's
  // current pliegoDocsSignature differs (a modification/aclaración added or changed
  // a pliego), the summary is stale and gets regenerated. Optional for legacy rows.
  docsSignature?: string | undefined
}

export type PliegoSummaryGenerationStatus = 'running' | 'complete' | 'failed'

// Distributed single-flight state for on-demand generation. A lease prevents
// concurrent Nitro workers/tabs from starting the same expensive model ladder.
export interface IPliegoSummaryGeneration {
  status: PliegoSummaryGenerationStatus
  leaseId?: string | undefined
  startedAt: Date
  leaseUntil?: Date | undefined
  finishedAt?: Date | undefined
  lastError?: string | undefined
  model?: string | undefined
  lastActivityAt?: Date | undefined
  receivedChars?: number | undefined
}

/** De dónde sale un llamado que no está en el feed de Compras Estatales. */
export type CallSource = 'cnd' | 'mevir' | 'saltogrande'

export interface IOpenCall extends Document {
  compraId: string
  /** Falta en un llamado que no viene del feed. */
  ocid?: string | undefined
  source?: CallSource | undefined
  /** La página oficial de un llamado con `source`. Leela con `callSourceUrl()`. */
  sourceUrl?: string | undefined
  /** El llamado entró sin alerta porque ya era viejo. Ver src/jobs/open-calls/backlog.ts. */
  alertBacklog?: boolean | undefined
  latestReleaseId?: string | undefined
  sourceReleaseIds: string[]
  title: string
  description?: string | undefined
  buyer: { id?: string | undefined, name?: string | undefined }
  procuringEntity: { id?: string | undefined, name?: string | undefined }
  // The contracting unit's official contact (name/email/phone), from the tender
  // release's parties[].contactPoint. Public data from comprasestatales.
  contact?: import('./database').IContactPoint | undefined
  procurementMethod?: string | undefined
  procurementMethodDetails?: string | undefined
  status: OpenCallStatus
  publishDate?: Date | undefined
  tenderPeriod?: { startDate?: Date | undefined, endDate?: Date | undefined } | undefined
  enquiryPeriod?: { startDate?: Date | undefined, endDate?: Date | undefined } | undefined
  items: IOpenCallItem[]
  classificationSet: string[]
  searchText: string
  estimatedValue?: number | undefined
  currency?: string | undefined
  documents: IOpenCallDocument[]
  // When the deterministic pliego URL was last HEAD-probed to fill a feed that
  // carried no documents. Set once (success or miss) so re-syncs don't re-probe
  // a call that has no pliego. See src/jobs/open-calls/pliego-probe.ts.
  documentsProbedAt?: Date | undefined
  // Deterministic signature of the current supported pliego documents (PDF/Word), written by the projection
  // every sync. Compared against aiSummary.docsSignature to detect a modified
  // pliego and invalidate a stale AI summary. See shared/pliego/docs-signature.ts.
  pliegoDocsSignature?: string | undefined
  aiSummary?: IPliegoSummary | undefined
  aiSummaryGeneration?: IPliegoSummaryGeneration | undefined
  awardRef?: { releaseId: string, ocid: string, awardedAt?: Date | undefined } | undefined
  // $setOnInsert only — "is this NEW?" (drives alerts). Never updated on resync.
  firstSeenAt: Date
  // Restamped every sync — "still current?".
  lastSyncedAt: Date
  createdAt: Date
  updatedAt: Date
}

export type NotificationType = 'alert' | 'change' | 'reminder' | 'award'
export type NotificationStatus = 'pending' | 'sent' | 'failed' | 'skipped'

export interface INotification extends Document {
  type: NotificationType
  userId: string
  compraId: string
  watchIds: string[]
  matchedOn?: { categories?: string[] | undefined, keywords?: string[] | undefined } | undefined
  /** Qué cambió, en un aviso `change`. Escribilo con `changeLines()`. */
  change?: import('../alerts/call-change').CallChange | undefined
  // Unique — makes enqueue idempotent so a resync never double-notifies.
  // Format: `alert:{channel}:{uid}:{compraId}` (per-channel fan-out).
  dedupeKey: string
  channel: NotificationChannel
  status: NotificationStatus
  batchId?: string | undefined
  attempts: number
  lastError?: string | undefined
  scheduledFor?: Date | undefined
  sentAt?: Date | undefined
  // Inbox read-state — only meaningful on `channel:'inapp'` rows. Null = unread.
  readAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}

export interface ISavedCall extends Document {
  userId: string
  compraId: string
  note?: string | undefined
  reminderDaysBefore?: number | undefined
  reminderSentAt?: Date | undefined
  /** El estado del llamado que la persona ya conoce. Una diferencia genera un aviso `change`. */
  seen?: import('../alerts/call-change').CallSnapshot | undefined
  createdAt: Date
  updatedAt: Date
}

// A user's verdict on one price-anomaly flag. `vote` is the true-positive signal:
// 1 = real anomaly, -1 = false positive. The snapshot fields (anomalyType/
// releaseId/supplierName) are copied from the anomaly on insert for offline analysis.
export type AnomalyVote = 1 | -1

export interface IAnomalyFeedback extends Document {
  userId: string
  anomalyId: string
  vote: AnomalyVote
  comment?: string | undefined
  anomalyType?: string | undefined
  releaseId?: string | undefined
  awardId?: string | undefined
  supplierName?: string | undefined
  createdAt: Date
  updatedAt: Date
}

export type WebhookEvent = 'tender.matched' | 'anomaly.detected' | 'award.created'
export type WebhookDeliveryStatus = 'pending' | 'sent' | 'failed'

// Optional narrowing per subscription. For `tender.matched` these are fed to the
// same watchMatchesCall matcher used by email alerts; for the others they apply
// as simple thresholds.
export interface IWebhookFilters {
  categories?: string[] | undefined
  keywords?: string[] | undefined
  buyers?: string[] | undefined
  minAmount?: number | undefined
  minZ?: number | undefined
  severity?: string | undefined
  supplierId?: string | undefined
}

export interface IWebhookSubscription extends Document {
  userId: string
  apiKeyId?: string | undefined
  url: string
  events: WebhookEvent[]
  filters?: IWebhookFilters | undefined
  // HMAC signing secret. Returned once at creation, then only used server-side.
  secret: string
  active: boolean
  // Fallas seguidas. `shared/webhooks/health.ts` decide cuándo se apaga.
  failureCount: number
  // La primera falla de la racha actual. Ausente = la última entrega salió bien.
  failingSince?: Date | undefined
  lastDeliveryAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}

export interface IWebhookDelivery extends Document {
  subscriptionId: string
  event: WebhookEvent
  // `${event}:${subscriptionId}:${resourceId}` — unique, makes enqueue idempotent.
  dedupeKey: string
  payload: Record<string, unknown>
  status: WebhookDeliveryStatus
  attempts: number
  lastError?: string | undefined
  nextAttemptAt?: Date | undefined
  sentAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}

export type ApiKeyScope = 'read' | 'write'

// A user-issued API credential. Only the sha256 `hash` + public `prefix` are
// stored; the full secret is shown once at creation. `revokedAt` soft-revokes.
export interface IApiKey extends Document {
  userId: string
  label: string
  prefix: string
  hash: string
  scopes: ApiKeyScope[]
  lastUsedAt?: Date | undefined
  requestCount: number
  revokedAt?: Date | undefined
  createdAt: Date
  updatedAt: Date
}
