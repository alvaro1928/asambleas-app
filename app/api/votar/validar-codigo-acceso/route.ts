import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { logRouteError, publicErrorMessage } from '@/lib/route-errors'

export const dynamic = 'force-dynamic'

const noStoreHeaders = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
} as const

/**
 * POST /api/votar/validar-codigo-acceso
 * Body: { codigo: string }
 *
 * Valida el código con service_role (igual que preguntas-abiertas / estado-verificacion).
 * Así no depende del JWT del navegador: un usuario authenticated de otra organización
 * no recibe "código inválido" por RLS al abrir /votar en la misma ventana.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const codigo = typeof body?.codigo === 'string' ? body.codigo.trim() : ''
    if (!codigo) {
      return NextResponse.json({ ok: false, error: 'Falta codigo' }, { status: 400, headers: noStoreHeaders })
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !serviceRoleKey) {
      return NextResponse.json(
        { ok: false, error: 'Configuración del servidor incompleta' },
        { status: 500, headers: noStoreHeaders }
      )
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const { data: codigoData, error: codigoError } = await admin.rpc('validar_codigo_acceso', {
      p_codigo: codigo,
    })

    if (codigoError) {
      logRouteError('api/votar/validar-codigo-acceso', codigoError, { rpc: 'validar_codigo_acceso' })
      return NextResponse.json(
        {
          ok: false,
          error: publicErrorMessage(codigoError, 'No se pudo validar el código. Intenta de nuevo.'),
        },
        { status: 500, headers: noStoreHeaders }
      )
    }

    if (!codigoData || codigoData.length === 0) {
      return NextResponse.json(
        { ok: false, mensaje: 'Código de acceso inválido' },
        { status: 403, headers: noStoreHeaders }
      )
    }

    const row = codigoData[0] as {
      acceso_valido?: boolean
      mensaje?: string
      asamblea_id?: string
    }

    if (!row.acceso_valido) {
      const { data: asamblea } = row.asamblea_id
        ? await admin.from('asambleas').select('estado').eq('id', row.asamblea_id).maybeSingle()
        : { data: null }
      if (asamblea?.estado === 'finalizada')
        return NextResponse.json(
          { ok: false, terminada: true, mensaje: 'Esta asamblea ya terminó.' },
          { status: 403, headers: noStoreHeaders }
        )
      return NextResponse.json(
        { ok: false, mensaje: row.mensaje || 'Acceso denegado' },
        { status: 403, headers: noStoreHeaders }
      )
    }

    return NextResponse.json({ ok: true, asamblea: codigoData[0] }, { status: 200, headers: noStoreHeaders })
  } catch (e: unknown) {
    logRouteError('api/votar/validar-codigo-acceso', e)
    return NextResponse.json(
      { ok: false, error: publicErrorMessage(e, 'Error al validar el código. Intenta de nuevo.') },
      { status: 500, headers: noStoreHeaders }
    )
  }
}
