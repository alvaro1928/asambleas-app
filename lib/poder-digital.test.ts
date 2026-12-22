import { describe, expect, it } from 'vitest'
import { ocultarCorreo, redactarPoder, trazoValido } from './poder-digital'

const base = {
  conjunto: 'Conjunto Mirador',
  asamblea: 'Asamblea 2027',
  fecha: '2027-03-15',
  unidades: ['1-101'],
  otorgante: { nombre: 'Ana  Ruiz', documento: '123' },
  apoderado: { nombre: 'Luis Díaz', documento: '456' },
}

describe('poder digital', () => {
  it('redacta con los datos de las partes y la fecha correcta', () => {
    const texto = redactarPoder(base)
    expect(texto).toContain('Yo, Ana Ruiz')
    expect(texto).toContain('la unidad 1-101')
    expect(texto).toContain('15 de marzo de 2027')
    expect(texto).not.toContain('Instrucciones')
  })
  it('incluye varias unidades e instrucciones', () => {
    const texto = redactarPoder({
      ...base,
      unidades: ['1-101', '1-102'],
      instrucciones: 'Votar en contra del punto 4',
    })
    expect(texto).toContain('las unidades 1-101, 1-102')
    expect(texto).toContain('Instrucciones: Votar en contra del punto 4')
  })
  it('solo acepta trazos con forma de firma', () => {
    const firma = 'M1 1' + Array.from({ length: 20 }, (_, i) => `L${i} ${i}`).join('')
    expect(trazoValido(firma)).toBe(true)
    expect(trazoValido('M1 1L2 2')).toBe(false)
    expect(trazoValido('M1 1"/><script>')).toBe(false)
  })
  it('oculta el correo', () => {
    expect(ocultarCorreo('camila@x.co')).toBe('ca••••@x.co')
  })
})
