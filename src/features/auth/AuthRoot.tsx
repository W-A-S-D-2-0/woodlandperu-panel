import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet } from 'react-router'
import { emailLinkHandled, getSupabase, openedFromEmailLink } from '../../lib/supabase'
import { AuthContext, type AuthContextValue, type AuthStatus, type RecoveryElsewhere } from './auth-context'
import { clearRecovery, markRecovery, RECOVERY_KEY, recoveryPending } from './recovery'

interface AuthState {
  status: AuthStatus
  session: Session | null
  /** Esta pestaña se abrió desde el enlace del correo: aquí se elige la contraseña nueva. */
  recovering: boolean
  /** Otra pestaña está eligiendo la contraseña (o ya la eligió): esta no entra sola al panel. */
  elsewhere: RecoveryElsewhere
}

/** Dirección del inicio de sesión del panel: a donde vuelve el enlace del correo para restablecer la contraseña. */
const loginUrl = () => `${window.location.origin}${(import.meta.env.VITE_PANEL_BASE || '/panel').replace(/\/$/, '')}/ingresar`

/** Estado de «otra pestaña» según la marca compartida. Una vez que esta pestaña lo vio, no vuelve a entrar sola. */
function nextElsewhere(prev: AuthState, session: Session | null, recovering: boolean): RecoveryElsewhere {
  if (!session || recovering) return null
  if (recoveryPending()) return 'pending'
  return prev.elsewhere ? 'done' : null
}

/**
 * Ruta contenedora del login y del panel: mantiene la sesión de Supabase.
 * Se carga bajo demanda, así la web pública no descarga el cliente de autenticación.
 */
export function AuthRoot() {
  const client = getSupabase()
  const [state, setState] = useState<AuthState>(() => ({
    status: client ? 'loading' : 'unconfigured',
    session: null,
    recovering: false,
    elsewhere: null,
  }))

  useEffect(() => {
    if (!client) return
    // Emite INITIAL_SESSION al suscribirse y luego cada inicio, cierre o renovación (también los de otras pestañas).
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') markRecovery()
      if (event === 'SIGNED_OUT') clearRecovery()
      setState((prev) => {
        // Quien abre el enlace del correo (recuperación o invitación) entra con sesión y debe elegir su contraseña.
        const recovering = session ? event === 'PASSWORD_RECOVERY' || openedFromEmailLink() || prev.recovering : false
        return { status: session ? 'signed_in' : 'signed_out', session, recovering, elsewhere: nextElsewhere(prev, session, recovering) }
      })
    })
    // La pestaña del enlace avisa a las demás al empezar y al terminar el cambio de contraseña.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== RECOVERY_KEY) return
      setState((prev) => ({ ...prev, elsewhere: nextElsewhere(prev, prev.session, prev.recovering) }))
    }
    window.addEventListener('storage', onStorage)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('storage', onStorage)
    }
  }, [client])

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (!client) return 'La autenticación no está configurada.'
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (!error) {
        // Entró con su contraseña: cualquier enlace a medias ya no aplica.
        clearRecovery()
        setState((prev) => ({ ...prev, elsewhere: null }))
        return null
      }
      if (error.code === 'invalid_credentials') return 'Correo o contraseña incorrectos.'
      if (error.status === 429) return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.'
      return 'No se pudo iniciar sesión. Intenta nuevamente.'
    },
    [client],
  )

  const requestPasswordReset = useCallback(
    async (email: string) => {
      if (!client) return 'La autenticación no está configurada.'
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: loginUrl() })
      if (!error) return null
      if (error.status === 429) return 'Ya enviamos un correo hace poco. Espera unos minutos e inténtalo de nuevo.'
      return 'No se pudo enviar el correo. Intenta nuevamente.'
    },
    [client],
  )

  const updatePassword = useCallback(
    async (password: string) => {
      if (!client) return 'La autenticación no está configurada.'
      const { error } = await client.auth.updateUser({ password })
      if (!error) {
        emailLinkHandled()
        clearRecovery()
        setState((prev) => ({ ...prev, recovering: false, elsewhere: null }))
        return null
      }
      if (error.code === 'same_password') return 'Elige una contraseña distinta a la anterior.'
      if (error.code === 'weak_password') return 'La contraseña es muy débil. Usa al menos 8 caracteres.'
      return 'No se pudo cambiar la contraseña. Pide un enlace nuevo e inténtalo de nuevo.'
    },
    [client],
  )

  const continueAfterRecovery = useCallback(() => {
    setState((prev) => ({ ...prev, elsewhere: null }))
  }, [])

  const signOut = useCallback(async () => {
    clearRecovery()
    await client?.auth.signOut()
  }, [client])

  const value = useMemo<AuthContextValue>(
    () => ({
      status: state.status,
      session: state.session,
      recovering: state.recovering,
      recoveryElsewhere: state.elsewhere,
      signIn,
      requestPasswordReset,
      updatePassword,
      continueAfterRecovery,
      signOut,
    }),
    [state, signIn, requestPasswordReset, updatePassword, continueAfterRecovery, signOut],
  )

  return (
    <AuthContext.Provider value={value}>
      <Outlet />
    </AuthContext.Provider>
  )
}
