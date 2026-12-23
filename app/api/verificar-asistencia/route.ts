import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { logRouteError, publicErrorMessage } from '@/lib/route-errors'
import { exigirPase } from '@/lib/pase-voto'

/**
 * POST /api/verificar-asistencia
 * El votante confirma su asistencia cuando el administrador activa
 * la verificación de quórum. Actualiza quorum_asamblea.verifico_asistencia = true.
 * Body: { asamblea_id: string, email: string }
 *
 * Sin sesión requerida (votantes acceden via código público), pero:
 *  - El asamblea_id debe ser UUID válido y la verificación debe estar activa.
 *  - El email debe existir ya en quorum_asamblea para esa asamblea (creado al validar el votante).
 *  - Si el email no está registrado la operación afecta 0 filas → 404 al cliente.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const { asamblea_id, email } = body as { asamblea_id?: string; email?: string }

    // Validación básica de inputs
    if (
      !asamblea_id ||
      !email ||
      typeof asamblea_id !== 'string' ||
      typeof email !== 'string' ||
      !email.trim() ||
      // Validación básica de formato UUID (evita inyecciones a nivel de query)
      !/^[0-9a-f-]{36}$/i.test(asamblea_id.trim())
    ) {
      return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'Configuración interna incompleta' }, { status: 500 })
    }

    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
      auth: { persistSession: false },
    })

    // Verificar que la asamblea existe y tiene la verificación activa
    const { data: asamblea, error: fetchErr } = await admin
      .from('asambleas')
      .select('id, verificacion_asistencia_activa')
      .eq('id', asamblea_id.trim())
      .single()

    if (fetchErr || !asamblea) {
      return NextResponse.json({ error: 'Asamblea no encontrada' }, { status: 404 })
    }

    const sinPase = await exigirPase(request, admin, asamblea.id, email)
    if (sinPase) return sinPase

    if (!asamblea.verificacion_asistencia_activa) {
      return NextResponse.json(
        { error: 'La confirmación manual de respaldo no está activa en este momento' },
        { status: 409 }
      )
    }

    /** Solo sesión general (misma fila que pregunta_id IS NULL en registro). */
    const preguntaId: string | null = null

    const { error: asegurarErr } = await admin.rpc('asegurar_quorum_para_identificador', {
      p_asamblea_id: asamblea_id.trim(),
      p_email: email.trim(),
    })
    const { data: idRows, error: fetchFilasErr } = await admin.rpc('quorum_ids_para_verificar_asistencia', {
      p_asamblea_id: asamblea_id.trim(),
      p_email: email.trim(),
    })
    if (asegurarErr || fetchFilasErr) {
      console.error('verificar-asistencia fetch filas:', asegurarErr ?? fetchFilasErr)
      return NextResponse.json({ error: 'Error al buscar registro' }, { status: 500 })
    }
    const filas = ((idRows ?? []) as { quorum_id: string }[]).map((r) => ({ id: r.quorum_id }))

    if (filas.length === 0) {
      return NextResponse.json(
        {
          error:
            'No encontramos tu presencia en esta asamblea. Reingresa para reactivar el registro automático.',
        },
        { status: 404 }
      )
    }

    const MAX_FILAS_VERIFICACION = 100
    if (filas.length > MAX_FILAS_VERIFICACION) {
      return NextResponse.json(
        { error: 'Demasiados registros asociados a este identificador. Contacta al administrador.' },
        { status: 400 }
      )
    }

    const now = new Date().toISOString()

    // Un solo upsert en bloque (evita N round-trips y posibles timeouts con varios poderes / filas).
    const registros = filas.map((row) => ({
      asamblea_id: asamblea_id.trim(),
      quorum_asamblea_id: row.id,
      pregunta_id: preguntaId,
      creado_en: now,
    }))
    const { error: upsertRegErr } = await admin.from('verificacion_asistencia_registro').upsert(registros, {
      onConflict: 'quorum_asamblea_id,pregunta_id',
      ignoreDuplicates: false,
    })
    if (upsertRegErr) {
      console.error('verificar-asistencia upsert registros:', upsertRegErr)
      return NextResponse.json(
        { error: 'No se pudo registrar la confirmación manual de respaldo' },
        { status: 500 }
      )
    }

    const insertadas = filas.length

    // Mantener quorum_asamblea.verifico_asistencia/hora para compatibilidad (cualquier verificación = presente)
    const ids = filas.map((f) => f.id)
    await admin
      .from('quorum_asamblea')
      .update({ verifico_asistencia: true, hora_verificacion: now })
      .in('id', ids)

    return NextResponse.json({ ok: true, filas_actualizadas: insertadas })
  } catch (e) {
    logRouteError('api/verificar-asistencia', e)
    return NextResponse.json(
      { error: publicErrorMessage(e, 'No se pudo registrar la confirmación manual de respaldo') },
      { status: 500 }
    )
  }
}
