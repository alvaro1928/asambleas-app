import { timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { normalizeCodigoAccesoFromUrl } from '@/lib/codigoAcceso'
import { logRouteError, publicErrorMessage } from '@/lib/route-errors'
import { markPresenceOnVote } from '@/lib/quorum/participation'
import { getSupabaseAdminClient } from '@/lib/quorum/supabase-admin'
import { resolverVotante } from '@/lib/votante-server'
import { exigirPase } from '@/lib/pase-voto'

const UUID = /^[0-9a-f-]{36}$/i

function secretoCoincide(recibido: string | null, esperado: string | undefined): boolean {
  if (!recibido || !esperado) return false
  const a = Buffer.from(recibido)
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

function texto(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

/**
 * POST /api/votar
 * Único punto por el que vota un copropietario. No usa sesión: se identifica con el código de la
 * asamblea y su correo, teléfono o documento, y el servidor comprueba todo antes de registrar:
 * votación abierta, consentimiento de esta sesión y que la unidad sea suya o delegada.
 *
 * Body: { codigo, votante_email, pregunta_id, opcion_id, unidad_id, votante_nombre? }
 *
 * Prueba de carga: cabecera x-stress-test-secret === STRESS_TEST_SECRET → INSERT directo.
 */
export async function POST(request: NextRequest) {
  const startMs = performance.now()
  const responder = (body: object, status = 200) =>
    NextResponse.json(body, {
      status,
      headers: { 'X-Response-Time-Ms': String(Math.round(performance.now() - startMs)) },
    })

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const preguntaId = texto(body.pregunta_id)
    const opcionId = texto(body.opcion_id)
    const unidadId = texto(body.unidad_id)
    const identificador = texto(body.votante_email).toLowerCase()
    const nombre = texto(body.votante_nombre) || 'Votante'

    if (!UUID.test(preguntaId) || !UUID.test(opcionId) || !UUID.test(unidadId) || !identificador) {
      return responder({ error: 'Faltan pregunta_id, opcion_id, unidad_id o votante_email' }, 400)
    }

    const admin = getSupabaseAdminClient()

    if (secretoCoincide(request.headers.get('x-stress-test-secret'), process.env.STRESS_TEST_SECRET)) {
      const { error } = await admin.from('votos').insert({
        pregunta_id: preguntaId,
        unidad_id: unidadId,
        opcion_id: opcionId,
        votante_email: identificador,
        votante_nombre: nombre,
      })
      return error ? responder({ error: error.message }, 400) : responder({ success: true })
    }

    const codigo = normalizeCodigoAccesoFromUrl(texto(body.codigo))
    if (!codigo) return responder({ error: 'Falta el código de la asamblea' }, 400)

    const { data: asamblea, error: asambleaErr } = await admin
      .from('asambleas')
      .select('id, acceso_publico, session_mode, session_seq')
      .eq('codigo_acceso', codigo)
      .maybeSingle()
    if (asambleaErr) throw asambleaErr
    if (!asamblea?.acceso_publico || asamblea.session_mode !== 'voting') {
      return responder({ error: 'La votación no está abierta en este momento' }, 403)
    }

    const sinPase = await exigirPase(request, admin, asamblea.id, identificador)
    if (sinPase) return sinPase

    const [pregunta, consentimiento, unidades] = await Promise.all([
      admin.from('preguntas').select('id').eq('id', preguntaId).eq('asamblea_id', asamblea.id).maybeSingle(),
      admin
        .from('consentimiento_tratamiento_datos')
        .select('id')
        .eq('asamblea_id', asamblea.id)
        .eq('identificador', identificador)
        .eq('session_seq', asamblea.session_seq ?? 1)
        .maybeSingle(),
      resolverVotante(admin, asamblea.id, identificador),
    ])
    if (pregunta.error) throw pregunta.error
    if (consentimiento.error) throw consentimiento.error

    if (!pregunta.data) return responder({ error: 'La pregunta no pertenece a esta asamblea' }, 400)
    const unidad = unidades.find((u) => u.unidad_id === unidadId)
    if (!unidad) return responder({ error: 'Esta unidad no está autorizada para tu identificador' }, 403)
    if (!consentimiento.data) {
      return responder(
        {
          error: 'Se abrió una nueva sesión: recarga la página y acepta el tratamiento de datos para votar',
          code: 'CONSENTIMIENTO',
        },
        403
      )
    }

    const { data, error } = await admin.rpc('registrar_voto_con_trazabilidad', {
      p_pregunta_id: preguntaId,
      p_unidad_id: unidadId,
      p_opcion_id: opcionId,
      p_votante_email: identificador,
      p_votante_nombre: nombre,
      p_es_poder: unidad.es_poder,
      p_poder_id: unidad.poder_id,
      p_ip_address:
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        null,
      p_user_agent: request.headers.get('user-agent') || null,
    })
    // P0001 = RAISE EXCEPTION propio (pregunta cerrada, opción ajena): el mensaje es para el votante.
    if (error) {
      if (error.code === 'P0001') return responder({ error: error.message }, 400)
      throw error
    }

    try {
      await markPresenceOnVote({
        asambleaId: asamblea.id,
        identificador,
        preguntaId,
        idempotencyKey: `vote:${preguntaId}:${unidadId}:${opcionId}`,
      })
    } catch (presenceError) {
      console.warn('[api/votar] voto registrado, presencia no actualizada:', presenceError)
    }

    return responder({ success: true, data: data?.[0] ?? data })
  } catch (e) {
    logRouteError('api/votar', e)
    return responder({ error: publicErrorMessage(e, 'Error al registrar voto') }, 500)
  }
}
