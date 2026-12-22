import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { createSessionClient, getVerifiedSession } from '@/lib/server-auth'

export const dynamic = 'force-dynamic'

/**
 * GET /api/dashboard/whatsapp-costo
 * Devuelve tokens_por_mensaje_whatsapp para que el gestor vea cuántos tokens se descontarán antes de enviar.
 * No expone información de Super Admin.
 */
export async function GET() {
  try {
    const supabase = await createSessionClient()

    const session = await getVerifiedSession(supabase)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'Configuración del servidor incompleta' }, { status: 500 })
    }

    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      serviceRoleKey,
      { auth: { persistSession: false } }
    )

    const { data } = await admin
      .from('configuracion_whatsapp')
      .select('tokens_por_mensaje_whatsapp, habilitado')
      .eq('key', 'default')
      .maybeSingle()

    const tokensPorMensaje = data?.tokens_por_mensaje_whatsapp != null
      ? Math.max(1, Number(data.tokens_por_mensaje_whatsapp))
      : 1
    const habilitado = data?.habilitado !== false

    return NextResponse.json({
      tokens_por_mensaje_whatsapp: tokensPorMensaje,
      habilitado,
    })
  } catch (e) {
    console.error('GET /api/dashboard/whatsapp-costo:', e)
    return NextResponse.json({ error: 'Error al obtener costo' }, { status: 500 })
  }
}
