import { describe, expect, it } from 'vitest'
import { diasRestantes, pesos, resumirPlan } from './plan-anual'

const hoy = new Date('2026-12-22T12:00:00Z')

describe('plan anual', () => {
  it('sin suscripciones no está activo', () => {
    const p = resumirPlan([], 600000, hoy)
    expect(p).toEqual({ activo: false, vence: null, precio_cop: 600000 })
    expect(diasRestantes(p, hoy)).toBeNull()
  })
  it('una renovación adelantada extiende la fecha final', () => {
    const p = resumirPlan(
      [
        { inicio: '2027-01-10T00:00:00Z', vence: '2028-01-10T00:00:00Z' },
        { inicio: '2026-01-10T00:00:00Z', vence: '2027-01-10T00:00:00Z' },
      ],
      600000,
      hoy
    )
    expect(p.activo).toBe(true)
    expect(p.vence).toBe('2028-01-10T00:00:00Z')
  })
  it('vencido informa la fecha, pero no está activo', () => {
    const p = resumirPlan([{ inicio: '2025-12-01T00:00:00Z', vence: '2026-12-01T00:00:00Z' }], 600000, hoy)
    expect(p.activo).toBe(false)
    expect(p.vence).toBe('2026-12-01T00:00:00Z')
  })
  it('cuenta los días que quedan', () => {
    const p = resumirPlan([{ inicio: '2026-01-01T00:00:00Z', vence: '2026-12-23T00:00:00Z' }], 600000, hoy)
    expect(diasRestantes(p, hoy)).toBe(1)
  })
  it('escribe el precio en pesos', () => expect(pesos(600000)).toBe('$600.000'))
})
