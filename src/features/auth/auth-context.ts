import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'
import type { StaffIdentity } from '../../../shared/api/contracts'

export type AuthStatus = 'unconfigured' | 'loading' | 'signed_out' | 'signed_in'

export interface AuthContextValue {
  status: AuthStatus
  session: Session | null
  /** Devuelve un mensaje de error para mostrar, o null si inició sesión. */
  signIn: (email: string, password: string) => Promise<string | null>
  /** Envía el enlace para restablecer la contraseña. Devuelve un error para mostrar, o null. */
  requestPasswordReset: (email: string) => Promise<string | null>
  /** Guarda la contraseña nueva de quien llegó por el enlace del correo. Devuelve un error o null. */
  updatePassword: (password: string) => Promise<string | null>
  /** La persona llegó por el enlace de «restablecer contraseña» y debe elegir una nueva. */
  recovering: boolean
  /** Otra pestaña abrió el enlace del correo: «pending» mientras elige la contraseña, «done» cuando ya la guardó. */
  recoveryElsewhere: RecoveryElsewhere
  /** Tras el aviso «ya cambiaste tu contraseña en la otra pestaña», deja entrar al panel desde esta. */
  continueAfterRecovery: () => void
  signOut: () => Promise<void>
}

export type RecoveryElsewhere = 'pending' | 'done' | null

/** Largo mínimo de la contraseña (el mismo que exige Supabase en su configuración). */
export const MIN_PASSWORD_LENGTH = 8

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth debe usarse dentro de <AuthProvider>.')
  return value
}

export interface StaffSession {
  staff: StaffIdentity
  accessToken: string
  signOut: () => Promise<void>
  /** Reemplaza los datos del personal tras un cambio confirmado por la API (p. ej., su nombre). */
  updateStaff: (staff: StaffIdentity) => void
}

export const StaffContext = createContext<StaffSession | null>(null)

/** Personal autenticado y verificado por el backend. Solo dentro de las rutas protegidas del panel. */
export function useStaffSession(): StaffSession {
  const value = useContext(StaffContext)
  if (!value) throw new Error('useStaffSession debe usarse dentro de <RequireStaff>.')
  return value
}

export const roleLabels: Record<StaffIdentity['role'], string> = {
  admin: 'Administración',
  workshop: 'Taller',
}

/**
 * Evita redirecciones abiertas: después del login solo se vuelve a una ruta interna del panel
 * (relativa a /panel, la base del router). Nunca a otro sitio ni de vuelta al login.
 */
export function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || value.startsWith('/ingresar')) {
    return '/'
  }
  return value
}


/** Mensaje si la contraseña no sirve (o no coincide con su repetición); null si está bien. */
export function validateNewPassword(password: string, repeat: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
  if (password !== repeat) return 'Las contraseñas no coinciden.'
  return null
}
