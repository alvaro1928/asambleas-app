import { createServerClient } from '@supabase/ssr'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

/** Cliente con la sesión del navegador (respeta RLS). Solo lectura de cookies: renovarlas es trabajo de `proxy.ts`. */
export async function createSessionClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} },
    }
  )
}

/** Igual, pero puede escribir cookies: solo para iniciar o cerrar sesión. */
export async function createSessionWriteClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => list.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
      },
    }
  )
}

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
