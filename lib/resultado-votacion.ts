export interface OpcionResultado {
  texto: string
  pct: number
}

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const esAFavor = (t: string) =>
  /\ba favor\b/.test(t) || /^(si|apruebo|aprobar|aprobado|de acuerdo|acepto)\b/.test(t)
const esNoAprobatoria = (t: string) =>
  /\ben contra\b|\babst|\ben blanco\b|\bdesacuerdo\b/.test(t) ||
  /^(no|blanco|nulo|ningun[oa]?|rechazo|rechazar|desapruebo)\b/.test(t)

/**
 * Opción cuyo porcentaje se compara con el umbral de aprobación:
 * la de «a favor / sí» si existe; en elecciones (candidatos, propuestas A/B), la más votada.
 * Nunca «en contra», «no», abstención o voto en blanco. Hay que pasar TODAS las opciones,
 * también las que tienen 0 votos.
 */
export function opcionDecisiva(opciones: OpcionResultado[]): OpcionResultado | null {
  const favor = opciones.find((o) => esAFavor(normalizar(o.texto)))
  if (favor) return favor
  return opciones
    .filter((o) => !esNoAprobatoria(normalizar(o.texto)))
    .reduce<OpcionResultado | null>((max, o) => (!max || o.pct > max.pct ? o : max), null)
}

export function evaluarAprobacion(opciones: OpcionResultado[], umbral: number) {
  const opcion = opcionDecisiva(opciones)
  const pct = opcion?.pct ?? 0
  return { opcion, pct, aprobado: pct > 0 && pct >= umbral }
}
