const DIA_MS = 86_400_000

/**
 * Hasta cuándo sigue abierta una asamblea activa antes de cerrarse sola. Se cuenta desde lo último entre la activación
 * y la fecha de la reunión: quien activa con semanas de anticipación no debe encontrarla cerrada ese día.
 */
export function cierreAutomatico(
  activadaEn: string | null | undefined,
  fecha: string | null | undefined,
  dias: number
): number | null {
  if (!activadaEn) return null
  const base = Math.max(Date.parse(activadaEn), fecha ? Date.parse(fecha) || 0 : 0)
  return Number.isFinite(base) ? base + dias * DIA_MS : null
}
