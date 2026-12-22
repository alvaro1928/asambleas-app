import type { SupabaseClient, User } from '@supabase/supabase-js'

export interface VerifiedSession {
  user: User
}

interface AuthClient {
  auth: Pick<SupabaseClient['auth'], 'getUser'>
}

/**
 * Sesión comprobada contra Supabase Auth.
 *
 * En el servidor no se debe usar `auth.getSession()`: solo decodifica la cookie, que el navegador
 * puede inventar (incluido el correo de un super admin). `getUser()` valida el token.
 */
export async function getVerifiedSession(client: AuthClient): Promise<VerifiedSession | null> {
  const { data, error } = await client.auth.getUser()
  if (error || !data.user) return null
  return { user: data.user }
}

/** ¿El usuario tiene perfil en el conjunto? Requiere el cliente service_role. */
export async function userHasOrgAccess(
  admin: SupabaseClient,
  userId: string,
  organizationId: string | null | undefined
): Promise<boolean> {
  if (!organizationId || !/^[0-9a-f-]{36}$/i.test(userId)) return false
  const { data, error } = await admin
    .from('profiles')
    .select('id')
    .eq('organization_id', organizationId)
    .or(`user_id.eq.${userId},id.eq.${userId}`)
    .limit(1)
  return !error && (data?.length ?? 0) > 0
}
