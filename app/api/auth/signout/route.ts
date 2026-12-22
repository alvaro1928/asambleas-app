import { NextResponse } from 'next/server'
import { logRouteError, publicErrorMessage } from '@/lib/route-errors'
import { createSessionWriteClient } from '@/lib/server-auth'

/**
 * Cierra sesión solo en el servidor (borra cookies de sesión).
 * No llamamos signOut() en el cliente para no borrar el code_verifier de PKCE,
 * así "Entrar con Google" sigue funcionando después de cerrar sesión.
 */
export async function POST() {
  const supabase = await createSessionWriteClient()

  try {
    await supabase.auth.signOut()
    return NextResponse.json({ success: true })
  } catch (e) {
    logRouteError('api/auth/signout', e)
    return NextResponse.json(
      { error: publicErrorMessage(e, 'No se pudo cerrar la sesión') },
      { status: 500 }
    )
  }
}
