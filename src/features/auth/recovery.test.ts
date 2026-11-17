import { describe, expect, it } from 'vitest'
import { isEmailLinkType, isRecoveryPending } from './recovery'

describe('enlace del correo', () => {
  it('reconoce el tipo de enlace en el fragmento de la URL', () => {
    expect(isEmailLinkType('#access_token=x&type=recovery', 'recovery')).toBe(true)
    expect(isEmailLinkType('#access_token=x&type=invite', 'invite')).toBe(true)
    expect(isEmailLinkType('#access_token=x&type=invite', 'recovery')).toBe(false)
    expect(isEmailLinkType('', 'recovery')).toBe(false)
  })
})

describe('cambio de contraseña pendiente', () => {
  const now = 1_800_000_000_000

  it('vale durante una hora desde que se abrió el enlace', () => {
    expect(isRecoveryPending(String(now), now)).toBe(true)
    expect(isRecoveryPending(String(now - 59 * 60 * 1000), now)).toBe(true)
    expect(isRecoveryPending(String(now - 61 * 60 * 1000), now)).toBe(false)
  })

  it('sin marca, o con una marca rara, no hay nada pendiente', () => {
    expect(isRecoveryPending(null, now)).toBe(false)
    expect(isRecoveryPending('abc', now)).toBe(false)
    expect(isRecoveryPending(String(now + 60_000), now)).toBe(false)
  })
})
