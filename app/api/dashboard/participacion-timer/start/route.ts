import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { getVerifiedSession } from '@/lib/server-auth'

/**
 * POST /api/dashboard/participacion-timer/start
 * Inicia/reinicia el cronómetro de participación (solo indicador).
 * Body: { asamblea_id: string, minutes?: number }
 */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value
          },
          set() {},
          remove() {},
        },
      }
    )

    const session = await getVerifiedSession(supabase)

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const asambleaId = typeof body?.asamblea_id === 'string' ? body.asamblea_id.trim() : ''
    const minutesRaw = body?.minutes
    const minutes = Number.isFinite(minutesRaw) ? Number(minutesRaw) : typeof minutesRaw === 'number' ? minutesRaw : null

    if (!asambleaId || minutes === null) {
      return NextResponse.json({ error: 'Faltan asamblea_id o minutes (número)' }, { status: 400 })
    }

    const MIN_MINUTES = 1
    const MAX_MINUTES = 180
    if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
      return NextResponse.json({ error: `minutes debe ser entero entre ${MIN_MINUTES} y ${MAX_MINUTES}` }, { status: 400 })
    }

    // Validar ownership por organización (misma regla usada en otros endpoints admin).
    const { data: asamblea, error: errAsamblea } = await supabase
      .from('asambleas')
      .select('id, organization_id, participacion_timer_enabled')
      .eq('id', asambleaId)
      .single()

    if (errAsamblea || !asamblea) {
      return NextResponse.json({ error: 'Asamblea no encontrada' }, { status: 404 })
    }

    const orgId = (asamblea as { organization_id?: string }).organization_id
    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('user_id', session.user.id)
      .eq('organization_id', orgId)
      .maybeSingle()

    if (!profile?.organization_id) {
      return NextResponse.json({ error: 'Sin permiso para esta asamblea' }, { status: 403 })
    }

    if ((asamblea as { participacion_timer_enabled?: boolean | null }).participacion_timer_enabled === false) {
      return NextResponse.json({ error: 'Cronómetro desactivado para esta asamblea' }, { status: 403 })
    }

    const now = Date.now()
    const endAt = new Date(now + minutes * 60 * 1000).toISOString()

    const { error: updateError } = await supabase
      .from('asambleas')
      .update({
        participacion_timer_end_at: endAt,
      })
      .eq('id', asambleaId)

    if (updateError) {
      return NextResponse.json({ error: 'Error al iniciar cronómetro' }, { status: 500 })
    }

    return NextResponse.json({ ok: true, participacion_timer_end_at: endAt })
  } catch (e) {
    console.error('participacion-timer/start (admin):', e)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

