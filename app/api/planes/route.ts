import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

// Sin esto Next.js congela la respuesta en el build y los cambios de Super Admin no se ven hasta redesplegar.
export const dynamic = 'force-dynamic'

/**
 * GET /api/planes
 * Lista planes activos (nombre, key, precio_cop_anual) para mostrar en landing/dashboard.
 * Público: no requiere auth.
 */
export async function GET() {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!supabaseUrl || !anonKey) {
      return NextResponse.json({ error: 'Supabase no configurado' }, { status: 500 })
    }

    const supabase = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } })

    const { data, error } = await supabase
      .from('planes')
      .select('key, nombre, precio_por_asamblea_cop, max_preguntas_por_asamblea, incluye_acta_detallada')
      .eq('activo', true)
      .order('precio_por_asamblea_cop', { ascending: true })

    if (error) {
      console.error('GET /api/planes:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ planes: data ?? [] })
  } catch (e) {
    console.error('GET /api/planes:', e)
    return NextResponse.json({ error: 'Error al listar planes' }, { status: 500 })
  }
}
