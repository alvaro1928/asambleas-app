import type { SupabaseClient } from '@supabase/supabase-js'

/** Por qué no se puede borrar el conjunto (tiene pagos aprobados o plan vigente), o null si se puede. */
export async function motivoNoBorrable(admin: SupabaseClient, orgId: string): Promise<string | null> {
  const [pagos, planes] = await Promise.all([
    admin
      .from('pagos_log')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId)
      .eq('estado', 'APPROVED'),
    admin
      .from('suscripciones')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', orgId)
      .is('anulada_at', null)
      .gt('vence', new Date().toISOString()),
  ])
  if (pagos.error) throw pagos.error
  if (planes.error) throw planes.error
  if (planes.count) return 'Este conjunto tiene el plan anual vigente y no se puede eliminar.'
  if (pagos.count)
    return 'Este conjunto tiene pagos aprobados. No se puede eliminar porque se perdería el registro de esos pagos.'
  return null
}
