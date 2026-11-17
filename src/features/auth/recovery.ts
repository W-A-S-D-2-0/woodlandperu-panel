/**
 * Cambio de contraseña en curso desde el enlace del correo (recuperación o invitación).
 *
 * Supabase guarda la sesión en el navegador y la comparte entre pestañas. Al abrir el enlace, la pestaña donde se
 * pidió el correo también recibía la sesión y entraba sola al panel, sin que nadie eligiera la contraseña. Esta marca
 * (compartida entre pestañas) avisa que hay un cambio de contraseña pendiente: mientras exista, ninguna pestaña entra
 * al panel. Vence en una hora, lo mismo que dura el enlace, por si la persona lo deja a medias.
 */
export const RECOVERY_KEY = 'woodland-panel-recovery'
const TTL_MS = 60 * 60 * 1000

/** El enlace del correo vuelve con `type=recovery` (olvidé mi contraseña) o `type=invite` en el fragmento de la URL. */
export function isEmailLinkType(hash: string, type: 'recovery' | 'invite'): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).get('type') === type
}

export function markRecovery(now = Date.now()): void {
  try {
    localStorage.setItem(RECOVERY_KEY, String(now))
  } catch {
    // Sin almacenamiento (modo privado estricto): la pestaña del enlace igual pide la contraseña.
  }
}

export function clearRecovery(): void {
  try {
    localStorage.removeItem(RECOVERY_KEY)
  } catch {
    // Nada que limpiar.
  }
}

/** Valor guardado → ¿sigue pendiente? Separado para probarlo sin navegador. */
export function isRecoveryPending(stored: string | null, now = Date.now()): boolean {
  const since = Number(stored)
  return stored !== null && Number.isFinite(since) && now - since >= 0 && now - since < TTL_MS
}

export function recoveryPending(now = Date.now()): boolean {
  try {
    return isRecoveryPending(localStorage.getItem(RECOVERY_KEY), now)
  } catch {
    return false
  }
}
