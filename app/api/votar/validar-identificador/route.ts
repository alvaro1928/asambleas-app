import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { resolverVotante } from '@/lib/votante-server'
import { exigirPase } from '@/lib/pase-voto'

/**
 * POST /api/votar/validar-identificador
 * Valida acceso de votante por email, telefono o identificacion
 * incluyendo poderes activos a terceros.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const { codigo, identificador, contexto } = body as {
      codigo?: string
      identificador?: string
      contexto?: string
    }

    if (!codigo || !identificador || !codigo.trim() || !identificador.trim()) {
      return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'Configuración del servidor incompleta' }, { status: 500 })
    }

    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const { data: codigoData, error: codigoError } = await admin.rpc('validar_codigo_registro_poderes', {
      p_codigo: codigo.trim(),
    })
    if (codigoError || !codigoData || codigoData.length === 0 || !codigoData[0].acceso_valido) {
      return NextResponse.json({ error: 'Código de acceso inválido o cerrado' }, { status: 403 })
    }

    const asambleaId = codigoData[0].asamblea_id as string
    const ident = identificador.trim()

    const representadas = await resolverVotante(admin, asambleaId, ident)
    if (representadas.length === 0) {
      return NextResponse.json({
        puede_votar: false,
        unidades: [],
        mensaje: 'No se encontraron unidades para este email, teléfono o identificación',
      })
    }

    // Para registrar un poder no se exige: queda pendiente hasta que la administración lo apruebe.
    if (contexto !== 'registro_poderes') {
      const sinPase = await exigirPase(request, admin, asambleaId, ident)
      if (sinPase) return sinPase
    }

    const { data: unidadesRows, error: unidadesErr } = await admin
      .from('unidades')
      .select('id, torre, numero, coeficiente, nombre_propietario')
      .in(
        'id',
        representadas.map((r) => r.unidad_id)
      )
      .order('torre')
      .order('numero')
    if (unidadesErr) {
      return NextResponse.json({ error: 'Error consultando unidades' }, { status: 500 })
    }

    const porUnidad = new Map(representadas.map((r) => [r.unidad_id, r]))
    const unidades = (unidadesRows ?? []).map((u) => ({
      id: u.id as string,
      torre: u.torre,
      numero: u.numero,
      coeficiente: Number(u.coeficiente) || 0,
      es_poder: porUnidad.get(u.id)?.es_poder ?? false,
      poder_id: porUnidad.get(u.id)?.poder_id ?? null,
      nombre_otorgante: u.nombre_propietario ?? undefined,
    }))

    const totalCoeficiente = unidades.reduce((acc, u) => acc + (Number(u.coeficiente) || 0), 0)

    return NextResponse.json({
      puede_votar: true,
      unidades,
      total_unidades: unidades.length,
      total_coeficiente: totalCoeficiente,
      mensaje: 'Votante válido',
    })
  } catch (e) {
    console.error('[api/votar/validar-identificador]', e)
    return NextResponse.json({ error: 'Error al validar identificador' }, { status: 500 })
  }
}
