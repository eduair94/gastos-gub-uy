// La cookie de sesión vence a los 14 días. Firebase recuerda la cuenta en el navegador: con eso la
// sesión se renueva sola. Sin esto, la persona tenía que volver a escribir su contraseña.
export default defineNuxtPlugin((nuxtApp) => {
  if (!useAuthEnabled()) return
  const { resume, user } = useAuth()
  const router = useRouter()
  const localePath = useLocalePath()
  nuxtApp.hook('app:mounted', () => {
    resume().catch(error => console.warn('[session] no se pudo renovar la sesión:', authErrorCode(error)))
  })

  // La sesión se cerró en otro dispositivo con esta página abierta: sin esto, la lista queda en blanco.
  watch(() => Object.values(nuxtApp.payload._errors).some(error => fetchErrorStatus(error) === 401), (ended) => {
    if (!ended || !user.value) return
    user.value = null
    const route = router.currentRoute.value
    if ([route.meta.middleware].flat().includes('auth')) {
      void navigateTo({ path: localePath('/login'), query: { redirect: route.fullPath } })
    }
  })
})
