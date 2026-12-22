/** Plan anual por conjunto: un pago, 12 meses, todas las funciones. Se enciende en Super Admin > Ajustes. */

export interface EstadoPlanAnual {
  activo: boolean
  /** Fin del plan contando renovaciones ya pagadas; también se informa si ya venció. */
  vence: string | null
  precio_cop: number
}

export const PRECIO_PLAN_ANUAL_COP = 600_000
/** Desde cuántos días antes se avisa que el plan vence. */
export const DIAS_AVISO_VENCIMIENTO = 30

const DIA_MS = 86_400_000

export function resumirPlan(
  suscripciones: { inicio: string; vence: string }[],
  precioCop: number,
  ahora: Date = new Date()
): EstadoPlanAnual {
  const t = ahora.getTime()
  const activo = suscripciones.some((s) => Date.parse(s.inicio) <= t && t < Date.parse(s.vence))
  const vence = suscripciones.reduce<string | null>(
    (max, s) => (max === null || Date.parse(s.vence) > Date.parse(max) ? s.vence : max),
    null
  )
  return { activo, vence, precio_cop: precioCop }
}

/** Días que quedan, redondeados hacia arriba. null = sin plan vigente. */
export function diasRestantes(plan: EstadoPlanAnual, ahora: Date = new Date()): number | null {
  if (!plan.activo || !plan.vence) return null
  return Math.max(0, Math.ceil((Date.parse(plan.vence) - ahora.getTime()) / DIA_MS))
}

export function fechaPlan(iso: string): string {
  return new Date(iso).toLocaleDateString('es-CO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Bogota',
  })
}

export function pesos(cop: number): string {
  return '$' + Math.round(cop).toLocaleString('es-CO')
}

/** Pide el enlace de pago de Wompi y lleva al usuario allí. Lanza un Error con el mensaje para mostrar. */
export async function pagarPlanAnual(userId: string, conjuntoId: string): Promise<void> {
  const res = await fetch('/api/pagos/checkout-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, conjunto_id: conjuntoId, tipo: 'plan_anual' }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) throw new Error(data?.error ?? 'No se pudo generar el enlace de pago')
  window.location.href = data.url
}
