import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { normalizeCodigoAccesoFromUrl } from '@/lib/codigoAcceso'
import { verifyDelegadoToken } from '@/lib/delegado-verify'
import { resolverVotante } from '@/lib/votante-server'
import { exigirPase } from '@/lib/pase-voto'

export const dynamic = 'force-dynamic'

/** PostgREST/Supabase suele armar filtros `in.(...)` en la URL; ~100+ UUIDs supera el límite en varios entornos. */
const UNIDAD_IDS_CHUNK = 45

const noStoreHeaders = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
} as const

type ReqBody = {
  codigo?: string
  /** Votante: solo ve los votos de sus propias unidades y las que representa. */
  identificador?: string
  /** Asistente delegado: ve todas. */
  token?: string
  preguntaIds?: string[]
  unidadIds?: string[]
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as ReqBody
    const codigoRaw = typeof body.codigo === 'string' ? body.codigo : ''
    const codigo = codigoRaw ? normalizeCodigoAccesoFromUrl(codigoRaw) : ''
    const preguntaIds = Array.isArray(body.preguntaIds) ? body.preguntaIds.filter(Boolean) : []
    let unidadIds = Array.isArray(body.unidadIds) ? body.unidadIds.filter(Boolean) : []

    if (!codigo) {
      return NextResponse.json({ error: 'Falta codigo' }, { status: 400, headers: noStoreHeaders })
    }
    if (preguntaIds.length === 0 || unidadIds.length === 0) {
      return NextResponse.json({ votos: [] }, { status: 200, headers: noStoreHeaders })
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !serviceRoleKey) {
      return NextResponse.json(
        { error: 'Configuración del servidor incompleta' },
        { status: 500, headers: noStoreHeaders }
      )
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const { data: codigoData, error: codigoError } = await admin.rpc('validar_codigo_acceso', {
      p_codigo: codigo,
    })
    if (codigoError || !codigoData || codigoData.length === 0 || !codigoData[0]?.acceso_valido) {
      return NextResponse.json({ votos: [] }, { status: 200, headers: noStoreHeaders })
    }

    const asambleaId = codigoData[0].asamblea_id as string

    if (body.token) {
      const delegado = await verifyDelegadoToken(codigo, body.token)
      if (!delegado.ok) {
        return NextResponse.json(
          { error: delegado.error },
          { status: delegado.status, headers: noStoreHeaders }
        )
      }
    } else {
      const identificador = typeof body.identificador === 'string' ? body.identificador.trim() : ''
      const sinPase = await exigirPase(request, admin, asambleaId, identificador)
      if (sinPase) return sinPase
      const propias = new Set(
        identificador ? (await resolverVotante(admin, asambleaId, identificador)).map((u) => u.unidad_id) : []
      )
      unidadIds = unidadIds.filter((id) => propias.has(id))
      if (unidadIds.length === 0)
        return NextResponse.json({ votos: [] }, { status: 200, headers: noStoreHeaders })
    }

    const { data: preguntasValidas, error: preguntasErr } = await admin
      .from('preguntas')
      .select('id')
      .eq('asamblea_id', asambleaId)
      .in('id', preguntaIds)
    if (preguntasErr) {
      return NextResponse.json({ error: preguntasErr.message }, { status: 500, headers: noStoreHeaders })
    }
    const preguntaIdsValidos = (preguntasValidas || []).map((p: { id: string }) => p.id)
    if (preguntaIdsValidos.length === 0) {
      return NextResponse.json({ votos: [] }, { status: 200, headers: noStoreHeaders })
    }

    const votosDataAcc: Record<string, unknown>[] = []
    for (let i = 0; i < unidadIds.length; i += UNIDAD_IDS_CHUNK) {
      const chunk = unidadIds.slice(i, i + UNIDAD_IDS_CHUNK)
      const { data: chunkData, error: votosErr } = await admin
        .from('votos')
        .select('pregunta_id, unidad_id, opcion_id, es_poder, opciones_pregunta(texto_opcion)')
        .in('pregunta_id', preguntaIdsValidos)
        .in('unidad_id', chunk)
      if (votosErr) {
        console.error('[votos-por-unidades] chunk unidad_ids', i, votosErr.message)
        return NextResponse.json({ error: votosErr.message }, { status: 500, headers: noStoreHeaders })
      }
      votosDataAcc.push(...(chunkData || []))
    }

    const votos = votosDataAcc.map((v: Record<string, unknown>) => ({
      pregunta_id: String(v.pregunta_id || ''),
      unidad_id: String(v.unidad_id || ''),
      opcion_id: String(v.opcion_id || ''),
      es_poder: v.es_poder === true,
      opcion_texto: (v.opciones_pregunta as { texto_opcion?: string } | null | undefined)?.texto_opcion || '',
    }))

    return NextResponse.json({ votos }, { status: 200, headers: noStoreHeaders })
  } catch (e) {
    console.error('POST /api/votar/votos-por-unidades:', e)
    return NextResponse.json({ error: 'Error interno' }, { status: 500, headers: noStoreHeaders })
  }
}
