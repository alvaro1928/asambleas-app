import { cache } from 'react'
import { createSessionClient } from '@/lib/server-auth'

/** Nombre de asamblea para `<title>`; deduplicado en la misma petición. */
export const getAsambleaNombreForTitle = cache(async (asambleaId: string): Promise<string> => {
  const supabase = await createSessionClient()
  const { data } = await supabase
    .from('asambleas')
    .select('nombre')
    .eq('id', asambleaId)
    .single()

  return data?.nombre ?? 'Asamblea'
})
