import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { getVerifiedSession, userHasOrgAccess } from '@/lib/server-auth'

/**
 * POST /api/dashboard/descontar-token-acta
 * El cobro de tokens es solo al activar la asamblea (descontar-token-asamblea-pro).
 * Si la asamblea ya tiene pago_realizado, permite generar el acta sin descontar.
 * Si no, devuelve 400: debe activar la asamblea primero.
 */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value
          },
          set() {},
          remove() {},
        },
      }
    )

    const session = await getVerifiedSession(supabase)

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const { asamblea_id, finalizar_asamblea } = body as { asamblea_id?: string; finalizar_asamblea?: boolean }
    if (!asamblea_id) {
      return NextResponse.json({ error: 'Falta asamblea_id' }, { status: 400 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'Configuración del servidor incompleta' }, { status: 500 })
    }

    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      serviceRoleKey,
      { auth: { persistSession: false } }
    )

    const { data: asambleaRow, error: asambleaError } = await admin
      .from('asambleas')
      .select('*')
      .eq('id', asamblea_id)
      .maybeSingle()

    if (asambleaError || !asambleaRow) {
      return NextResponse.json({ error: 'Asamblea no encontrada' }, { status: 404 })
    }

    const asamblea = asambleaRow as { organization_id?: string; pago_realizado?: boolean; is_demo?: boolean; estado?: string }
    const orgId = asamblea.organization_id
    if (!orgId) {
      return NextResponse.json({ error: 'Asamblea sin conjunto' }, { status: 400 })
    }

    if (!(await userHasOrgAccess(admin, session.user.id, orgId))) {
      return NextResponse.json({ error: 'No tienes acceso a este conjunto' }, { status: 403 })
    }

    if (asamblea.is_demo === true) {
      return NextResponse.json({
        ok: true,
        ya_pagada: true,
        pago_realizado: true,
        tokens_restantes: 0,
        costo: 0,
      })
    }

    // Acceso gratuito al acta si la asamblea está activa o finalizada (cobro único fue al activar)
    if (asamblea.estado === 'activa' || asamblea.estado === 'finalizada') {
      const { data: byUser } = await admin.from('profiles').select('tokens_disponibles').eq('user_id', session.user.id)
      const { data: byId } = await admin.from('profiles').select('tokens_disponibles').eq('id', session.user.id)
      const allTokens = [
        ...(Array.isArray(byUser) ? byUser : byUser ? [byUser] : []),
        ...(Array.isArray(byId) ? byId : byId ? [byId] : []),
      ].map((p: { tokens_disponibles?: number }) => Math.max(0, Number(p?.tokens_disponibles ?? 0)))
      const saldo = allTokens.length ? Math.max(...allTokens) : 0
      // Al generar acta definitiva: pasar asamblea a finalizada (bloquea modificaciones posteriores)
      if (finalizar_asamblea === true && asamblea.estado === 'activa' && !asamblea.is_demo) {
        await admin.from('asambleas').update({ estado: 'finalizada' }).eq('id', asamblea_id)
      }
      return NextResponse.json({
        ok: true,
        ya_pagada: true,
        pago_realizado: true,
        tokens_restantes: saldo,
        costo: 0,
      })
    }

    // El cobro es solo al activar la asamblea; activar habilita generar el acta sin nuevo cobro
    if (asamblea.pago_realizado === true) {
      const { data: byUser } = await admin.from('profiles').select('tokens_disponibles').eq('user_id', session.user.id)
      const { data: byId } = await admin.from('profiles').select('tokens_disponibles').eq('id', session.user.id)
      const allTokens = [
        ...(Array.isArray(byUser) ? byUser : byUser ? [byUser] : []),
        ...(Array.isArray(byId) ? byId : byId ? [byId] : []),
      ].map((p: { tokens_disponibles?: number }) => Math.max(0, Number(p?.tokens_disponibles ?? 0)))
      const saldo = allTokens.length ? Math.max(...allTokens) : 0
      if (finalizar_asamblea === true && asamblea.estado === 'activa' && !asamblea.is_demo) {
        await admin.from('asambleas').update({ estado: 'finalizada' }).eq('id', asamblea_id)
      }
      return NextResponse.json({
        ok: true,
        ya_pagada: true,
        pago_realizado: true,
        tokens_restantes: saldo,
        costo: 0,
      })
    }

    // No se cobra aquí: el cobro es solo al activar la asamblea
    return NextResponse.json(
      { error: 'Debes activar la asamblea primero. El cobro de tokens es una sola vez al activar y eso habilita generar el acta.' },
      { status: 400 }
    )
  } catch (e) {
    console.error('descontar-token-acta:', e)
    return NextResponse.json({ error: 'Error al descontar tokens' }, { status: 500 })
  }
}
