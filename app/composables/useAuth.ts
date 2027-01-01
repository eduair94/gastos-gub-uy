import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  isSignInWithEmailLink,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from 'firebase/auth'
import type { Auth, User as FirebaseUser } from 'firebase/auth'

export interface AuthUser {
  uid: string
  email: string
  emailVerified: boolean
  displayName?: string | null
  photoURL?: string | null
  role: 'user' | 'admin'
  locale: 'es' | 'en'
  status: 'active' | 'disabled'
  notificationPrefs: { enabled: boolean, frequency: 'instant' | 'daily' }
  newsletter: { subscribed: boolean }
  watchCount: number
}

const MAGIC_EMAIL_KEY = 'monitor:magicEmail'
const MAGIC_NEWSLETTER_KEY = 'monitor:magicNewsletter'

/**
 * The Firebase error *code* ('auth/wrong-password'), which is the only part of a
 * failed auth attempt that may be measured — never the message, never the email.
 */
export function authErrorCode(e: unknown): string {
  return (e as { code?: string })?.code || 'unknown'
}

/** Alguien empezó a ingresar a mano: la renovación automática no puede pisar esa cuenta. */
let signingIn = false

// Auth facade over the Firebase Web SDK + the SSR session endpoints. Shared state
// lives in useState('auth:user'), seeded on the server (plugins/auth.server.ts).
export function useAuth() {
  const user = useState<AuthUser | null>('auth:user', () => null)
  const isAuthed = computed(() => !!user.value)
  /** El correo de confirmación salió en esta visita. El registro lo manda solo y el aviso lo dice. */
  const verificationSent = useState('auth:verification-sent', () => false)
  /** El último cierre de sesión falló. El layout lo avisa, esté donde esté el botón. */
  const logoutFailed = useState('auth:logout-failed', () => false)
  // Success is tracked here rather than in the pages: every entry point converges on
  // exchange(), but the *method* only exists in the wrapper. Failures stay in the
  // pages, where the Firebase error is caught.
  const { track } = useAnalytics()
  const { $i18n, $firebaseAuth } = useNuxtApp()
  const localePath = useLocalePath()

  function auth(): Auth {
    signingIn = true
    const instance = $firebaseAuth as Auth | null
    if (!instance) {
      throw createError({ statusCode: 500, statusMessage: 'La autenticación no está configurada (falta la config de Firebase).' })
    }
    // Los correos de Firebase (enlace de ingreso, contraseña nueva) salen en este idioma.
    instance.languageCode = $i18n.locale.value
    return instance
  }

  // Exchange a Firebase ID token for the httpOnly session cookie + Mongo user.
  async function exchange(
    fbUser: FirebaseUser,
    newsletterOptIn = false,
    newsletterSource: 'registration' | 'login' = 'login',
  ): Promise<void> {
    const idToken = await fbUser.getIdToken()
    const res = await $fetch<{ data: AuthUser }>('/api/auth/session', {
      method: 'POST',
      body: { idToken, locale: $i18n.locale.value, ...(newsletterOptIn ? { newsletterOptIn: true, newsletterSource } : {}) },
    })
    user.value = res.data
    verificationSent.value = false
  }

  /** Firebase recuerda la cuenta más tiempo que la cookie: renueva la sesión sin pedir la contraseña. */
  async function resume(): Promise<void> {
    const instance = $firebaseAuth as Auth | null
    if (user.value || !instance) return
    await instance.authStateReady()
    if (!instance.currentUser || user.value || signingIn) return
    try {
      await exchange(instance.currentUser)
    }
    catch (error) {
      // La cuenta cerró sesión en otro dispositivo o ya no existe: el navegador tiene que olvidarla.
      if (fetchErrorStatus(error) !== 401) throw error
      if (!signingIn) await signOut(instance)
    }
  }

  /** Manda el enlace que confirma el correo. Responde `verified` si ya estaba confirmado. */
  async function sendVerification(): Promise<'sent' | 'verified'> {
    try {
      const { data } = await $fetch<{ data: { status: 'sent' | 'verified' } }>('/api/auth/verify-email/send', { method: 'POST' })
      verificationSent.value = data.status === 'sent'
      return data.status
    }
    catch (error) {
      // El tope de envíos quiere decir que el enlace ya está en el buzón.
      if (fetchErrorStatus(error) !== 429) throw error
      verificationSent.value = true
      return 'sent'
    }
  }

  async function loginEmail(email: string, password: string, newsletterOptIn = false): Promise<void> {
    const cred = await signInWithEmailAndPassword(auth(), email, password)
    await exchange(cred.user, newsletterOptIn, 'login')
    track('login', { method: 'password' })
  }

  async function registerEmail(email: string, password: string, newsletterOptIn = false): Promise<void> {
    const cred = await createUserWithEmailAndPassword(auth(), email, password)
    await exchange(cred.user, newsletterOptIn, 'registration')
    // Si falla, la cuenta queda creada y `VerifyEmailNotice` ofrece mandarlo de nuevo.
    await sendVerification().catch(() => {})
    track('sign_up', { method: 'password' })
  }

  async function loginGoogle(newsletterOptIn = false, newsletterSource: 'registration' | 'login' = 'login'): Promise<void> {
    const cred = await signInWithPopup(auth(), new GoogleAuthProvider())
    // The same popup serves /login and /registro, so the account is what says which
    // it was — Firebase tells us whether this credential just created one.
    const isNew = getAdditionalUserInfo(cred)?.isNewUser === true
    await exchange(cred.user, newsletterOptIn, newsletterSource)
    track(isNew ? 'sign_up' : 'login', { method: 'google' })
  }

  /**
   * Pide el correo con el diseño del sitio. Si el servidor no pudo mandarlo, lo manda Firebase:
   * nadie se queda sin entrar por una falla del proveedor de correo.
   */
  async function requestLink(kind: 'signin' | 'reset', email: string, viaFirebase: () => Promise<void>, redirect?: string): Promise<void> {
    try {
      await $fetch('/api/auth/email-link', { method: 'POST', body: { kind, email, redirect, locale: $i18n.locale.value } })
    }
    catch (error) {
      const code = linkErrorCode(fetchErrorStatus(error))
      if (code) throw Object.assign(new Error(code), { code })
      await viaFirebase()
    }
  }

  /** El enlace vuelve al idioma del sitio y a `returnTo`, la página que pedía la cuenta. */
  async function sendMagicLink(email: string, newsletterOptIn: boolean, returnTo: string): Promise<void> {
    const url = `${window.location.origin}${localePath('/auth/callback')}?redirect=${encodeURIComponent(returnTo)}`
    await requestLink('signin', email, () => sendSignInLinkToEmail(auth(), email, { url, handleCodeInApp: true }), returnTo)
    writeStored(MAGIC_EMAIL_KEY, email)
    writeStored(MAGIC_NEWSLETTER_KEY, newsletterOptIn ? '1' : null)
  }

  async function completeMagicLink(): Promise<boolean> {
    if (!isSignInWithEmailLink(auth(), window.location.href)) return false
    let email = readStored(MAGIC_EMAIL_KEY)
    if (!email) email = window.prompt($i18n.t('auth.magicConfirm')) || ''
    if (!email) return false
    const cred = await signInWithEmailLink(auth(), email, window.location.href)
    const newsletterOptIn = readStored(MAGIC_NEWSLETTER_KEY) === '1'
    writeStored(MAGIC_EMAIL_KEY, null)
    writeStored(MAGIC_NEWSLETTER_KEY, null)
    await exchange(cred.user, newsletterOptIn, 'login')
    track('login', { method: 'magic_link' })
    return true
  }

  async function sendReset(email: string): Promise<void> {
    await requestLink('reset', email, () => sendPasswordResetEmail(auth(), email))
  }

  /** Cierra la sesión. Devuelve `false` si el servidor no contestó: la cookie sigue viva. */
  async function logout(): Promise<boolean> {
    logoutFailed.value = false
    try {
      await signOut(auth())
    }
    catch {
      // Ignore — clearing the cookie below is what actually logs out server-side.
    }
    try {
      await $fetch('/api/auth/logout', { method: 'POST' })
    }
    catch {
      logoutFailed.value = true
      return false
    }
    user.value = null
    track('logout')
    return true
  }

  /** Borra la cuenta. El servidor compara el correo escrito con el de la sesión. */
  async function deleteAccount(email: string): Promise<void> {
    await $fetch('/api/account', { method: 'DELETE', body: { email } })
    // Firebase recuerda la cuenta en este navegador, y ya no existe. Si falla, `resume` la cierra en la próxima carga.
    await signOut(auth()).catch(() => {})
    user.value = null
    track('account_delete')
  }

  async function refresh(): Promise<void> {
    const res = await $fetch<{ data: AuthUser | null }>('/api/auth/me')
    user.value = res.data
  }

  return {
    user,
    isAuthed,
    logoutFailed,
    loginEmail,
    registerEmail,
    loginGoogle,
    sendMagicLink,
    completeMagicLink,
    sendReset,
    logout,
    deleteAccount,
    refresh,
    resume,
    sendVerification,
    verificationSent,
  }
}
