import { describe, expect, it } from 'vitest'
import { cierreAutomatico } from './plazo-asamblea'

const iso = (n: number | null) => (n === null ? null : new Date(n).toISOString())

describe('cierre automático', () => {
  it('cuenta desde la reunión si se activó antes', () =>
    expect(iso(cierreAutomatico('2027-02-01T12:00:00Z', '2027-03-10T00:00:00Z', 5))).toBe(
      '2027-03-15T00:00:00.000Z'
    ))
  it('cuenta desde la activación si fue después de la fecha', () =>
    expect(iso(cierreAutomatico('2027-03-12T00:00:00Z', '2027-03-10T00:00:00Z', 5))).toBe(
      '2027-03-17T00:00:00.000Z'
    ))
  it('sin activación no hay plazo', () => expect(cierreAutomatico(null, '2027-03-10', 5)).toBeNull())
})
