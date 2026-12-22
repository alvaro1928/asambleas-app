import { describe, expect, it } from 'vitest'
import { evaluarAprobacion } from './resultado-votacion'

const op = (texto: string, pct: number) => ({ texto, pct })

describe('evaluarAprobacion', () => {
  it('no aprueba cuando la mayoría vota en contra', () => {
    expect(evaluarAprobacion([op('A favor', 0), op('En contra', 80)], 51).aprobado).toBe(false)
    expect(evaluarAprobacion([op('Sí', 10), op('No', 70)], 51)).toMatchObject({ aprobado: false, pct: 10 })
  })
  it('aprueba con el porcentaje a favor', () => {
    expect(evaluarAprobacion([op('En contra', 20), op('A favor', 60)], 51).aprobado).toBe(true)
    expect(evaluarAprobacion([op('SÍ, apruebo', 70), op('No', 5)], 70).aprobado).toBe(true)
  })
  it('en elecciones usa la candidatura más votada, sin blanco ni abstención', () => {
    const r = evaluarAprobacion([op('Plancha 1', 30), op('Noemí Silva', 55), op('Voto en blanco', 60)], 51)
    expect(r).toMatchObject({ aprobado: true, opcion: { texto: 'Noemí Silva' } })
  })
  it('sin votos no hay aprobación aunque el umbral sea 0', () => {
    expect(evaluarAprobacion([op('A favor', 0)], 0).aprobado).toBe(false)
    expect(evaluarAprobacion([], 51).aprobado).toBe(false)
  })
})
