import { createHmac, randomBytes } from 'node:crypto'

// Pure helpers shared by the webhook API endpoints (app/) and the cron-server
// dispatcher (src/): HMAC signing and secret generation. The URL checks and the
// outgoing request live in shared/net/public-host.ts.
// No mongoose / no runtime deps beyond node:crypto so both sides can import it.

/** `X-GastosGub-Signature` value: `sha256=<hex hmac(secret, rawBody)>`. */
export function signPayload(secret: string, rawBody: string): string {
  return 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex')
}

export function generateWebhookSecret(): string {
  return 'whsec_' + randomBytes(24).toString('base64url')
}
