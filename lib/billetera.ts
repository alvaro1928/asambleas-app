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
