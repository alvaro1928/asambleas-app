/** Datos de la reunión que el acta debe indicar según el artículo 47 de la Ley 675 de 2001. */
export interface ActaDatos {
  tipo?: 'ordinaria' | 'extraordinaria'
  modalidad?: 'presencial' | 'virtual' | 'mixta'
  segunda_convocatoria?: boolean
  convocatoria_forma?: string
  convocatoria_fecha?: string
  convocada_por?: string
  lugar?: string
  hora_inicio?: string
  hora_fin?: string
  presidente_nombre?: string
  presidente_documento?: string
  secretario_nombre?: string
  secretario_documento?: string
  verificadores?: string
  desarrollo?: string
}

const OBLIGATORIOS: Array<[keyof ActaDatos, string]> = [
  ['tipo', 'si la reunión fue ordinaria o extraordinaria'],
  ['convocatoria_forma', 'la forma de la convocatoria'],
  ['presidente_nombre', 'el presidente de la asamblea'],
  ['secretario_nombre', 'el secretario'],
]

export function faltantesActa(datos: ActaDatos, puntosOrdenDia: number): string[] {
  const faltan = OBLIGATORIOS.filter(([campo]) => !String(datos[campo] ?? '').trim()).map(
    ([, texto]) => texto
  )
  if (puntosOrdenDia === 0) faltan.push('el orden del día')
  return faltan
}

/** Suma días hábiles (lunes a viernes; no descuenta festivos, así que la fecha real puede ser posterior). */
export function sumarDiasHabiles(desde: Date, dias: number): Date {
  const fecha = new Date(desde)
  while (dias > 0) {
    fecha.setDate(fecha.getDate() + 1)
    if (fecha.getDay() !== 0 && fecha.getDay() !== 6) dias -= 1
  }
  return fecha
}
