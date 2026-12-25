import type { AuthUser } from '~/composables/useAuth'

// Seeds the shared auth state from the SSR-resolved session (server/middleware/
// auth.ts already put the user on the event context), so the first render shows
// the correct authed/guest chrome with no flash.
export default defineNuxtPlugin((nuxtApp) => {
  const user = useState<AuthUser | null>('auth:user', () => null)
  user.value = (nuxtApp.ssrContext?.event?.context?.publicUser as AuthUser | undefined) ?? null
})
