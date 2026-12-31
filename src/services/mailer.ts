/**
 * Transactional email transport. Resend behind a small interface so the provider
 * is swappable and the jobs stay testable. With no RESEND_API_KEY configured the
 * mailer is a no-op (logs + returns skipped) so dev runs never crash.
 */
import { Resend } from "resend";

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  /** Pisa ALERTS_REPLY_TO para este mensaje (el buzón del sitio responde a quien escribió). */
  replyTo?: string | undefined;
}

export interface MailResult {
  ok: boolean;
  id?: string;
  skipped?: boolean;
  error?: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<MailResult>;
}

const RATE_LIMIT_RETRIES = 3;
const MAX_WAIT_MS = 5_000;

/** `retry-after` viene en segundos. La ventana de Resend dura uno. */
function rateLimitWait(headers: Record<string, string> | null | undefined): number {
  const seconds = Number(headers?.["retry-after"]);
  return Math.min(Math.max(seconds || 0, 1) * 1_000, MAX_WAIT_MS);
}

export class ResendMailer implements Mailer {
  constructor(
    private client: Pick<Resend, "emails">,
    private from: string,
    private replyTo?: string | undefined,
    private sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
  ) {}

  async send(msg: MailMessage): Promise<MailResult> {
    const replyTo = msg.replyTo ?? this.replyTo;
    try {
      // Conditional spreads keep undefined off the payload (exactOptionalPropertyTypes).
      const payload = {
        from: this.from,
        to: msg.to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        ...(replyTo ? { replyTo } : {}),
        ...(msg.headers ? { headers: msg.headers } : {}),
      };
      let response = await this.client.emails.send(payload);
      // Resend acepta 10 correos por segundo. Rechaza el que sobra sin enviarlo: reintentar no lo duplica.
      for (let i = 0; i < RATE_LIMIT_RETRIES && response.error?.name === "rate_limit_exceeded"; i++) {
        await this.sleep(rateLimitWait(response.headers));
        response = await this.client.emails.send(payload);
      }
      const { data, error } = response;
      if (error) return { ok: false, error: error.message ?? String(error) };
      return { ok: true, id: data?.id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

class NoopMailer implements Mailer {
  async send(msg: MailMessage): Promise<MailResult> {
    // eslint-disable-next-line no-console
    console.warn(`[mailer] RESEND_API_KEY not set — skipping email to ${msg.to}: "${msg.subject}"`);
    return { ok: false, skipped: true };
  }
}

let cached: Mailer | null = null;

export function createMailer(): Mailer {
  if (cached) return cached;
  const apiKey = process.env.RESEND_API_KEY;
  // Resend's shared onboarding sender works without domain verification (delivers
  // only to the account owner). Set ALERTS_FROM_EMAIL to a verified domain for prod.
  const from = process.env.ALERTS_FROM_EMAIL || "onboarding@resend.dev";
  const replyTo = process.env.ALERTS_REPLY_TO || undefined;
  cached = apiKey ? new ResendMailer(new Resend(apiKey), from, replyTo) : new NoopMailer();
  return cached;
}
