import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { enlaceTemporalDocumento } from '@/lib/documento-poder'
import { createSessionClient, getVerifiedSession } from '@/lib/server-auth'

export const dynamic = 'force-dynamic'

/** GET: abre el documento de un poder con un enlace temporal, solo para quien administra ese conjunto (RLS). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createSessionClient()
  const session = await getVerifiedSession(supabase)
  if (!session?.user?.id) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const { data: poder } = await supabase.from('poderes').select('archivo_poder').eq('id', id).maybeSingle()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!poder || !serviceRoleKey)
    return NextResponse.json({ error: 'Documento no encontrado' }, { status: 404 })

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { persistSession: false },
  })
  const enlace = await enlaceTemporalDocumento(admin, poder.archivo_poder, 60)
  if (!enlace) return NextResponse.json({ error: 'Documento no encontrado' }, { status: 404 })
  return NextResponse.redirect(enlace, { headers: { 'Cache-Control': 'private, no-store' } })
}
