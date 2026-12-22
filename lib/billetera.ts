import type { SupabaseClient } from '@supabase/supabase-js'

export interface PagoAprobado {
  transactionId: string
  userId: string
  montoCentavos: number
  tokens: number
  organizationId: string | null
}

/** Acredita y registra el pago en una sola transacción. Repetir el mismo pago no acredita dos veces. */
export async function acreditarPago(
  admin: SupabaseClient,
  pago: PagoAprobado
): Promise<{ acreditado: boolean; saldo: number }> {
  const { data, error } = await admin.rpc('acreditar_pago_wompi', {
    p_transaction_id: pago.transactionId,
    p_user_id: pago.userId,
    p_monto: pago.montoCentavos,
    p_tokens: pago.tokens,
    p_organization_id: pago.organizationId,
  })
  const row = Array.isArray(data) ? data[0] : null
  if (error || !row) throw new Error(`acreditar_pago_wompi: ${error?.message ?? 'sin respuesta'}`)
  return { acreditado: row.acreditado === true, saldo: Number(row.saldo) || 0 }
}

/** Suma (delta > 0) o descuenta (delta < 0) tokens. null = saldo insuficiente o sin perfil; no cambia nada. */
export async function ajustarTokens(
  admin: SupabaseClient,
  userId: string,
  delta: number
): Promise<number | null> {
  const { data, error } = await admin.rpc('ajustar_tokens_gestor', { p_user_id: userId, p_delta: delta })
  if (error) throw new Error(`ajustar_tokens_gestor: ${error.message}`)
  return typeof data === 'number' ? data : null
}

/** Registra el pago y activa un año para el conjunto. Repetir el mismo pago no suma otro año. */
export async function acreditarPlanAnual(
  admin: SupabaseClient,
  pago: Omit<PagoAprobado, 'tokens'> & { organizationId: string }
): Promise<{ acreditado: boolean; vence: string | null }> {
  const { data, error } = await admin.rpc('acreditar_plan_anual', {
    p_transaction_id: pago.transactionId,
    p_user_id: pago.userId,
    p_monto: pago.montoCentavos,
    p_organization_id: pago.organizationId,
  })
  const row = Array.isArray(data) ? data[0] : null
  if (error || !row) throw new Error(`acreditar_plan_anual: ${error?.message ?? 'sin respuesta'}`)
  return { acreditado: row.acreditado === true, vence: row.vence ?? null }
}

/** Lo que se compró con un enlace de pago (`sku` del enlace). */
export interface CompraRef {
  user_id: string
  tipo: 'tokens' | 'plan_anual'
  organization_id: string | null
  amount_cents: number
}

/** Lanza si la base falla: así Wompi reintenta en vez de perder el pago. */
export async function buscarCompra(admin: SupabaseClient, ref: string): Promise<CompraRef | null> {
  const { data, error } = await admin
    .from('pagos_checkout_ref')
    .select('user_id, tipo, organization_id, amount_cents')
    .eq('ref', ref.trim())
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`pagos_checkout_ref: ${error.message}`)
  return data as CompraRef | null
}

/** null si se puede activar el plan; si no, el motivo por el que alguien debe revisarlo. */
export function problemaCompraPlan(compra: CompraRef, montoCentavos: number): string | null {
  if (!compra.organization_id) return 'El conjunto del plan anual ya no existe'
  if (montoCentavos < compra.amount_cents) return 'El monto pagado es menor que el precio del plan anual'
  return null
}
