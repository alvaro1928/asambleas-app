import { describe, expect, it } from 'vitest'
import { faltantesActa, sumarDiasHabiles } from './acta-datos'

describe('datos del acta', () => {
  it('lista lo que falta', () => {
    expect(faltantesActa({}, 0)).toHaveLength(5)
    expect(
      faltantesActa(
        {
          tipo: 'ordinaria',
          convocatoria_forma: 'Correo',
          presidente_nombre: 'Ana',
          secretario_nombre: 'Luis',
        },
        3
      )
    ).toEqual([])
  })
  it('cuenta días hábiles sin fines de semana', () => {
    // viernes 5 de marzo de 2027 + 1 día hábil = lunes 8
    expect(sumarDiasHabiles(new Date(2027, 2, 5), 1).getDate()).toBe(8)
    expect(sumarDiasHabiles(new Date(2027, 2, 1), 20).toDateString()).toBe(
      new Date(2027, 2, 29).toDateString()
    )
  })
})
