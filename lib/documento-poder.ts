import type { SupabaseClient } from '@supabase/supabase-js'

export const BUCKET_PODERES = 'poderes-docs'

/** Ruta dentro del bucket. Acepta la ruta sola (formato actual) o la URL pública que se guardaba antes. */
export function rutaDocumentoPoder(valor: string | null | undefined): string | null {
  if (!valor) return null
  const conBucket = valor.split(`/${BUCKET_PODERES}/`)[1]
  const ruta = decodeURIComponent((conBucket ?? valor).split('?')[0])
  return /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/doc\.(pdf|docx?)$/i.test(ruta) ? ruta : null
}

/** Enlace temporal al documento (requiere cliente con clave de servicio). */
export async function enlaceTemporalDocumento(
  admin: SupabaseClient,
  valor: string | null | undefined,
  segundos = 600
): Promise<string | null> {
  const ruta = rutaDocumentoPoder(valor)
  if (!ruta) return null
  const { data, error } = await admin.storage.from(BUCKET_PODERES).createSignedUrl(ruta, segundos)
  return error ? null : data.signedUrl
}
