import type { SupabaseClient } from '@supabase/supabase-js'

export interface UnidadVotante {
  unidad_id: string
  es_poder: boolean
  poder_id: string | null
}

/** Unidades (propias y por poder activo) que puede representar un identificador. Fuente única: SQL `resolver_votante`. */
export async function resolverVotante(
  admin: SupabaseClient,
  asambleaId: string,
  identificador: string
): Promise<UnidadVotante[]> {
  const { data, error } = await admin.rpc('resolver_votante', {
    p_asamblea_id: asambleaId,
    p_identificador: identificador,
  })
  if (error) throw new Error(`resolver_votante: ${error.message}`)
  return (data ?? []) as UnidadVotante[]
}
