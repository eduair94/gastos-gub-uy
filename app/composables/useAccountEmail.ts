import type { Ref } from 'vue'

/**
 * Carga en un formulario el correo de la cuenta, también cuando la sesión se restaura con el formulario
 * ya abierto. Sólo reemplaza lo que él mismo puso: un correo escrito a mano se queda, un campo vaciado a
 * mano sigue vacío, y al salir o cambiar de cuenta se va el correo de la anterior.
 */
export function useAccountEmail(email: Ref<string>): void {
  const { user } = useAuth()
  let filled = ''
  watch(() => user.value?.email ?? '', (address) => {
    if (email.value === filled) email.value = filled = address
  }, { immediate: true })
}
