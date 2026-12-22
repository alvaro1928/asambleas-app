/** Texto y validaciones del poder que el propietario firma desde el celular. */

export interface DatosPoderDigital {
  conjunto: string
  nit?: string | null
  asamblea: string
  fecha: string
  unidades: string[]
  otorgante: { nombre: string; documento: string }
  apoderado: { nombre: string; documento: string }
  instrucciones?: string
}

export interface FirmaPoder {
  texto: string
  trazo: string
  sha256: string
  firmado_en: string
  identificador: string
  identidad_verificada: boolean
  correo_verificado: string | null
  ip: string | null
  navegador: string | null
}

export const MAX_INSTRUCCIONES = 600

const limpiar = (s: string) => s.replace(/\s+/g, ' ').trim()

export function formatoFechaLarga(fecha: string): string {
  return new Date(`${fecha.slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

export function redactarPoder(d: DatosPoderDigital): string {
  const varias = d.unidades.length > 1
  const parrafos = [
    `PODER PARA REPRESENTACIÓN EN ASAMBLEA`,
    `Yo, ${limpiar(d.otorgante.nombre)}, con documento de identidad ${limpiar(d.otorgante.documento)}, propietario(a) de ${
      varias ? 'las unidades' : 'la unidad'
    } ${d.unidades.join(', ')} de ${limpiar(d.conjunto)}${d.nit ? ` (NIT ${d.nit})` : ''}, otorgo poder a ${limpiar(
      d.apoderado.nombre
    )}, con documento de identidad ${limpiar(d.apoderado.documento)}, para que me represente en la asamblea «${limpiar(
      d.asamblea
    )}», citada para el ${formatoFechaLarga(d.fecha)}, y en su continuación o segunda convocatoria.`,
    `La persona apoderada puede deliberar y votar en mi nombre todos los puntos del orden del día, con el coeficiente de ${
      varias ? 'las unidades indicadas' : 'la unidad indicada'
    }.`,
  ]
  const instrucciones = limpiar(d.instrucciones ?? '')
  if (instrucciones) parrafos.push(`Instrucciones: ${instrucciones}`)
  parrafos.push('Puedo revocar este poder en cualquier momento antes de la votación.')
  return parrafos.join('\n\n')
}

/** Trazo de la firma como ruta SVG (solo M, L y números): se guarda como texto y no puede contener código. */
export function trazoValido(trazo: unknown): trazo is string {
  return (
    typeof trazo === 'string' &&
    trazo.length <= 40_000 &&
    /^M\d{1,4} \d{1,4}(?: ?[ML]\d{1,4} \d{1,4})+$/.test(trazo) &&
    (trazo.match(/L/g)?.length ?? 0) >= 12
  )
}

export const ocultarCorreo = (correo: string) => {
  const [usuario, dominio] = correo.split('@')
  return `${usuario.slice(0, 2)}${'•'.repeat(Math.max(3, usuario.length - 2))}@${dominio}`
}
