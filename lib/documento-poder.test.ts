import { describe, expect, it } from 'vitest'
import { rutaDocumentoPoder } from './documento-poder'

const A = '11111111-1111-1111-1111-111111111111'
const P = '22222222-2222-2222-2222-222222222222'

describe('rutaDocumentoPoder', () => {
  it('acepta la ruta y la URL pública antigua', () => {
    expect(rutaDocumentoPoder(`${A}/${P}/doc.pdf`)).toBe(`${A}/${P}/doc.pdf`)
    expect(
      rutaDocumentoPoder(`https://x.supabase.co/storage/v1/object/public/poderes-docs/${A}/${P}/doc.docx?t=1`)
    ).toBe(`${A}/${P}/doc.docx`)
  })
  it('rechaza rutas fuera del formato', () => {
    expect(rutaDocumentoPoder('https://otro.com/archivo.pdf')).toBeNull()
    expect(rutaDocumentoPoder(`${A}/../${P}/doc.pdf`)).toBeNull()
    expect(rutaDocumentoPoder(null)).toBeNull()
  })
})
