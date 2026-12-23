import { describe, expect, it } from 'vitest'
import {
  correosInvalidos,
  decodificarCsv,
  extractUnidadImportRow,
  filaDeEncabezados,
  filasConTitulos,
} from './import-unidades-sheet'

describe('archivo de unidades', () => {
  it('detecta correos mal escritos y acepta varios', () => {
    expect(correosInvalidos('')).toEqual([])
    expect(correosInvalidos('ana@x.co; beto@y.com.co')).toEqual([])
    expect(correosInvalidos('juan@@gmail.com')).toEqual(['juan@@gmail.com'])
    expect(correosInvalidos('ana@gmail,com')).toEqual(['ana@gmail,com'])
    expect(correosInvalidos('ana@gmail')).toEqual(['ana@gmail'])
  })
  it('lee tildes en UTF-8 y en ANSI de Windows', () => {
    expect(decodificarCsv(new TextEncoder().encode('José Peña').buffer as ArrayBuffer)).toBe('José Peña')
    expect(decodificarCsv(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]).buffer)).toBe('José')
  })
  it('salta el título del conjunto y usa el coeficiente real, no el redondeado', () => {
    const vistas = [
      ['CONJUNTO LOS ROBLES', '', ''],
      ['', '', ''],
      ['Torre', 'Apto', 'Coeficiente'],
      ['A', '101', '16.67'],
      ['A', '102', '16.67%'],
    ]
    const reales = [
      ['CONJUNTO LOS ROBLES'],
      [],
      ['Torre', 'Apto', 'Coeficiente'],
      ['A', 101, 16.666667],
      ['A', 102, 0.16666667],
    ]
    expect(filaDeEncabezados(vistas)).toBe(2)
    const [a, b] = filasConTitulos(vistas, reales).map(extractUnidadImportRow)
    expect(a).toMatchObject({ torre: 'A', numero: '101', coeficienteStr: '16.666667' })
    expect(b.coeficienteStr).toBe('16.666667')
  })
  it('deja el texto tal cual cuando el coeficiente viene con coma', () => {
    const f = [
      ['unidad', 'coeficiente'],
      ['1', '1,25'],
    ]
    expect(extractUnidadImportRow(filasConTitulos(f, f)[0]).coeficienteStr).toBe('1,25')
  })
})
