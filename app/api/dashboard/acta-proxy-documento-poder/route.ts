import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { BUCKET_PODERES, rutaDocumentoPoder } from '@/lib/documento-poder'
import { createSessionClient, getVerifiedSession } from '@/lib/server-auth'

export const dynamic = 'force-dynamic'

/**
 * GET /api/dashboard/acta-proxy-documento-poder?poder_id=...
 * Entrega el documento de un poder para armar el ZIP de anexos del acta. RLS limita a los conjuntos del usuario.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createSessionClient()
    const session = await getVerifiedSession(supabase)
    if (!session?.user?.id) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const poderId = request.nextUrl.searchParams.get('poder_id') ?? ''
    const { data: poder } = await supabase
      .from('poderes')
      .select('archivo_poder')
      .eq('id', poderId)
      .maybeSingle()
    const ruta = rutaDocumentoPoder(poder?.archivo_poder)
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!ruta || !serviceRoleKey)
      return NextResponse.json({ error: 'Documento no encontrado' }, { status: 404 })

    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
      auth: { persistSession: false },
    })
    const { data: archivo, error } = await admin.storage.from(BUCKET_PODERES).download(ruta)
    if (error || !archivo)
      return NextResponse.json({ error: 'No se pudo obtener el documento' }, { status: 502 })

    return new NextResponse(await archivo.arrayBuffer(), {
      headers: {
        'Content-Type': archivo.type || 'application/octet-stream',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    console.error('acta-proxy-documento-poder:', e)
    return NextResponse.json({ error: 'Error al obtener el documento' }, { status: 500 })
  }
}
