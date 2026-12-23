import { describe, expect, it } from 'vitest'
import { crearPase, nombrePase, paseValido } from './pase-voto'

const T = 1_800_000_000_000
const pase = crearPase('asm-1', 'Ana@x.co ', 'clave', T)

describe('pase de votante', () => {
  it('vale para el mismo votante, sin importar mayúsculas ni espacios', () => {
    expect(paseValido(pase, 'asm-1', 'ana@x.co', 'clave', T + 1000)).toBe(true)
    expect(nombrePase('asm-1', 'Ana@x.co ')).toBe(nombrePase('asm-1', 'ana@x.co'))
  })
  it('no vale para otro votante, otra asamblea ni otra clave', () => {
    expect(paseValido(pase, 'asm-1', 'beto@x.co', 'clave', T)).toBe(false)
    expect(paseValido(pase, 'asm-2', 'ana@x.co', 'clave', T)).toBe(false)
    expect(paseValido(pase, 'asm-1', 'ana@x.co', 'otra', T)).toBe(false)
  })
  it('vence y no se puede alargar cambiando la fecha', () => {
    expect(paseValido(pase, 'asm-1', 'ana@x.co', 'clave', T + 13 * 3_600_000)).toBe(false)
    expect(paseValido(`${T * 2}.${pase.split('.')[1]}`, 'asm-1', 'ana@x.co', 'clave', T)).toBe(false)
  })
  it('rechaza valores vacíos o dañados', () => {
    for (const v of [undefined, '', '.', 'abc', `${T + 5}`, `${T + 5}.`])
      expect(paseValido(v, 'asm-1', 'ana@x.co', 'clave', T)).toBe(false)
  })
})
