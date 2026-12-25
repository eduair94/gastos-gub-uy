// La cookie de sesión vence a los 14 días. Firebase recuerda la cuenta en el navegador: con eso la
// sesión se renueva sola. Sin esto, la persona tenía que volver a escribir su contraseña.
export default defineNuxtPlugin((nuxtApp) => {
  if (!useAuthEnabled()) return
  const { resume } = useAuth()
  nuxtApp.hook('app:mounted', () => {
    resume().catch(error => console.warn('[session] no se pudo renovar la sesión:', authErrorCode(error)))
  })
})
