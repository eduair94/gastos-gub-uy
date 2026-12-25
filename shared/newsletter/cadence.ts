/**
 * ¿El suscripto recibe el correo de todos los días?
 *
 * Hasta el 25-12-2026 el formulario decía «quiero recibir el resumen semanal». El 17-08-2026 una
 * migración pasó a todos al correo diario sin preguntarles. Quien aceptó el semanal recibe el semanal,
 * salvo que él mismo haya elegido otra cosa en su cuenta.
 */

/** Desde este deploy el formulario dice que el boletín es diario. */
const DAILY_CONSENT_FROM = new Date("2026-12-25T03:22:20Z");
/** La migración escribió `daily` con esta fecha. No es una elección de nadie. */
const MIGRATED_UNTIL = new Date("2026-08-18T00:00:00Z");

export interface NewsletterSubscription {
  subscribed: boolean;
  subscribedAt?: Date | undefined;
  frequency?: "daily" | "weekly" | undefined;
  frequencyChangedAt?: Date | undefined;
}

function choseCadence(newsletter: NewsletterSubscription): boolean {
  return newsletter.frequencyChangedAt !== undefined && newsletter.frequencyChangedAt >= MIGRATED_UNTIL;
}

/** Aceptó el semanal y le mandábamos el diario. */
export function wasMovedBackToWeekly(newsletter: NewsletterSubscription): boolean {
  return !choseCadence(newsletter) && newsletter.subscribedAt !== undefined && newsletter.subscribedAt < DAILY_CONSENT_FROM;
}

export function newsletterCadence(newsletter: NewsletterSubscription): "daily" | "weekly" {
  if (wasMovedBackToWeekly(newsletter)) return "weekly";
  return newsletter.frequency ?? "daily";
}

/** La suscripción que ve la cuenta: con la cadencia que de verdad se usa. */
export function shownSubscription(newsletter: NewsletterSubscription | null | undefined): NewsletterSubscription {
  return newsletter ? { ...newsletter, frequency: newsletterCadence(newsletter) } : { subscribed: false };
}
