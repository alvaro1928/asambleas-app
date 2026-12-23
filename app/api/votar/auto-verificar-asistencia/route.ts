import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { upsertPresenceHeartbeat } from '@/lib/quorum/presence-service'
import { recalculateQuorumAndLog } from '@/lib/quorum/quorum-service'
import { exigirPase } from '@/lib/pase-voto'

export const dynamic = 'force-dynamic'

type ReqBody = {
  asamblea_id?: string
  identificador?: string
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as ReqBody
    const asambleaId = String(body.asamblea_id || '').trim()
    const identificador = String(body.identificador || '').trim()

    if (!asambleaId || !identificador || !/^[0-9a-f-]{36}$/i.test(asambleaId)) {
      return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    if (!serviceRoleKey || !supabaseUrl) {
      return NextResponse.json({ error: 'Configuración interna incompleta' }, { status: 500 })
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })

    const { data: asamblea, error: asambleaErr } = await admin
      .from('asambleas')
      .select('id, verificacion_asistencia_activa')
      .eq('id', asambleaId)
      .single()
    if (asambleaErr || !asamblea) {
      return NextResponse.json({ error: 'Asamblea no encontrada' }, { status: 404 })
    }

    const sinPase = await exigirPase(request, admin, asambleaId, identificador)
    if (sinPase) return sinPase

    let marcaEn = new Date().toISOString()
    let origen: 'activa' | 'ultima_cerrada' | 'sin_sesion' = 'activa'

    if (!asamblea.verificacion_asistencia_activa) {
      const { data: ultimaSesion } = await admin
        .from('verificacion_asamblea_sesiones')
        .select('cierre_at')
        .eq('asamblea_id', asambleaId)
        .is('pregunta_id', null)
        .not('cierre_at', 'is', null)
        .order('cierre_at', { ascending: false })
        .limit(1)
      const cierreAt = ultimaSesion?.[0]?.cierre_at
      if (cierreAt) {
        marcaEn = cierreAt
        origen = 'ultima_cerrada'
      } else {
        origen = 'sin_sesion'
      }
    }

    // Solo cuenta como presente quien ya votó: sin esto cualquiera podía sumar asistencia a una sesión cerrada.
    const { data: voto, error: votoErr } = await admin
      .from('votos')
      .select('id, preguntas!inner(asamblea_id)')
      .eq('preguntas.asamblea_id', asambleaId)
      .eq('votante_email', identificador.toLowerCase())
      .limit(1)
    if (votoErr) throw votoErr
    if (!voto?.length) {
      return NextResponse.json({ error: 'No hay un voto registrado con este identificador' }, { status: 403 })
    }

    const { error: asegurarErr } = await admin.rpc('asegurar_quorum_para_identificador', {
      p_asamblea_id: asambleaId,
      p_email: identificador,
    })
    const { data: idRows, error: idRowsErr } = await admin.rpc('quorum_ids_para_verificar_asistencia', {
      p_asamblea_id: asambleaId,
      p_email: identificador,
    })
    if (asegurarErr || idRowsErr) {
      console.error('[auto-verificar-asistencia] rpc quorum ids:', asegurarErr ?? idRowsErr)
      return NextResponse.json(
        { error: 'No se pudo completar la confirmación automática de presencia' },
        { status: 500 }
      )
    }
    const filas = ((idRows ?? []) as { quorum_id: string }[]).map((r) => ({ id: r.quorum_id }))

    if (filas.length === 0) {
      return NextResponse.json({ ok: true, filas_actualizadas: 0, origen, marca_en: marcaEn })
    }

    const preguntaId: string | null = null
    const registros = filas.map((row) => ({
      asamblea_id: asambleaId,
      quorum_asamblea_id: row.id,
      pregunta_id: preguntaId,
      creado_en: marcaEn,
    }))
    const { error: upsertRegErr } = await admin.from('verificacion_asistencia_registro').upsert(registros, {
      onConflict: 'quorum_asamblea_id,pregunta_id',
      ignoreDuplicates: false,
    })
    if (upsertRegErr) {
      console.error('[auto-verificar-asistencia] upsert registros:', upsertRegErr)
      return NextResponse.json(
        { error: 'No se pudo guardar la confirmación automática de presencia' },
        { status: 500 }
      )
    }

    const ids = filas.map((f) => f.id)
    await admin
      .from('quorum_asamblea')
      .update({ verifico_asistencia: true, hora_verificacion: marcaEn })
      .in('id', ids)

    try {
      await upsertPresenceHeartbeat({
        asambleaId,
        identificador,
        eventType: 'vote_cast',
        activityHint: true,
        idempotencyKey: `auto-verify:${asambleaId}:${identificador}:${Math.floor(Date.now() / 5000)}`,
      })
      await recalculateQuorumAndLog(asambleaId, {
        triggeredBy: 'auto_verify_asistencia',
      })
    } catch (presenceErr) {
      console.warn('[auto-verificar-asistencia] no se pudo actualizar presencia:', presenceErr)
    }

    return NextResponse.json({
      ok: true,
      filas_actualizadas: filas.length,
      origen,
      marca_en: marcaEn,
    })
  } catch (e) {
    console.error('POST /api/votar/auto-verificar-asistencia:', e)
    return NextResponse.json({ error: 'Error temporal al registrar presencia automática' }, { status: 500 })
  }
}
