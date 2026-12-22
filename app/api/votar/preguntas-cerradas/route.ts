import { NextRequest, NextResponse } from 'next/server'
import { logRouteError } from '@/lib/route-errors'
import { getSupabaseAdminClient } from '@/lib/quorum/supabase-admin'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store, max-age=0' }

interface OpcionRow {
  id: string
  texto_opcion: string
  color: string
  orden: number | null
}

/** POST /api/votar/preguntas-cerradas  { codigo } → historial de preguntas cerradas con sus opciones. */
export async function POST(request: NextRequest) {
  try {
    const { codigo } = (await request.json().catch(() => ({}))) as { codigo?: unknown }
    if (typeof codigo !== 'string' || !codigo.trim()) {
      return NextResponse.json({ error: 'Falta codigo' }, { status: 400 })
    }
    const admin = getSupabaseAdminClient()
    const { data: acceso, error: accesoErr } = await admin.rpc('validar_codigo_acceso', {
      p_codigo: codigo.trim(),
    })
    if (accesoErr) throw accesoErr
    if (!acceso?.[0]?.acceso_valido) return NextResponse.json({ preguntas: [] }, { headers: noStore })

    const { data, error } = await admin
      .from('preguntas')
      .select(
        'id, texto_pregunta, descripcion, tipo_votacion, estado, umbral_aprobacion, opciones_pregunta(id, texto_opcion, color, orden)'
      )
      .eq('asamblea_id', acceso[0].asamblea_id)
      .eq('estado', 'cerrada')
      .eq('is_archived', false)
      .order('created_at', { ascending: true })
    if (error) throw error

    const preguntas = (data ?? []).map(({ opciones_pregunta, ...p }) => ({
      ...p,
      opciones: [...((opciones_pregunta ?? []) as OpcionRow[])]
        .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
        .map((o) => ({ id: o.id, texto: o.texto_opcion, color: o.color })),
    }))
    return NextResponse.json({ preguntas }, { headers: noStore })
  } catch (e) {
    logRouteError('api/votar/preguntas-cerradas', e)
    return NextResponse.json({ error: 'No se pudo cargar el historial' }, { status: 500 })
  }
}
