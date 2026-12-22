import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { acreditarPago, acreditarPlanAnual, buscarCompra, problemaCompraPlan } from '@/lib/billetera'
import { canAccessSuperAdminEmail } from '@/lib/super-admin'
import { createSessionClient, getVerifiedSession } from '@/lib/server-auth'

export const dynamic = 'force-dynamic'

/**
 * POST /api/pagos/reprocesar
 * Reprocesa manualmente un pago aprobado en Wompi que no acreditó tokens (ej. webhook falló o no llegó).
 * Solo super-admin. Body: { wompi_transaction_id: string }
 * Idempotente: si ya está en pagos_log como APPROVED, no vuelve a acreditar.
 */
export async function POST(request: NextRequest) {
  try {
    const supabaseAuth = await createSessionClient()
    const session = await getVerifiedSession(supabaseAuth)
    if (!session?.user?.email || !(await canAccessSuperAdminEmail(supabaseAuth, session.user.email))) {
      return NextResponse.json({ error: 'Solo super administrador' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const txId = typeof body?.wompi_transaction_id === 'string' ? body.wompi_transaction_id.trim() : null
    if (!txId) {
      return NextResponse.json({ error: 'Falta wompi_transaction_id en el body' }, { status: 400 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const privateKey = process.env.WOMPI_PRIVATE_KEY
    if (!supabaseUrl || !serviceRoleKey || !privateKey || !privateKey.startsWith('prv_')) {
      return NextResponse.json(
        {
          error: 'Faltan NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY o WOMPI_PRIVATE_KEY',
        },
        { status: 500 }
      )
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
    const baseUrl = privateKey.startsWith('prv_prod_')
      ? 'https://production.wompi.co/v1'
      : 'https://sandbox.wompi.co/v1'

    const txRes = await fetch(`${baseUrl}/transactions/${encodeURIComponent(txId)}`, {
      headers: { Authorization: `Bearer ${privateKey}` },
    })
    const txJson = await txRes.json().catch(() => ({}))
    const txData = txJson?.data ?? txJson
    const status = (txData?.status ?? '').toString().toUpperCase()
    const amountInCents = typeof txData?.amount_in_cents === 'number' ? txData.amount_in_cents : 0
    const paymentLinkId = txData?.payment_link_id ?? null

    if (status !== 'APPROVED') {
      return NextResponse.json(
        {
          error: `La transacción no está aprobada en Wompi. Estado: ${status}`,
          status,
        },
        { status: 400 }
      )
    }

    const linkId = paymentLinkId && typeof paymentLinkId === 'string' ? paymentLinkId.trim() : null
    if (!linkId) {
      return NextResponse.json(
        {
          error: 'La transacción en Wompi no tiene payment_link_id; no se puede asociar al usuario.',
          wompi_transaction_id: txId,
        },
        { status: 400 }
      )
    }

    const linkRes = await fetch(`${baseUrl}/payment_links/${encodeURIComponent(linkId)}`, {
      headers: { Authorization: `Bearer ${privateKey}` },
    })
    const linkJson = await linkRes.json().catch(() => ({}))
    const linkData = linkJson?.data ?? linkJson
    const sku =
      (typeof linkData?.sku === 'string' ? linkData.sku : null) ??
      (typeof linkData?.attributes?.sku === 'string' ? linkData.attributes.sku : null)
    if (!sku || typeof sku !== 'string') {
      return NextResponse.json(
        {
          error: 'El payment link no tiene sku; no se puede asociar al usuario.',
          wompi_transaction_id: txId,
        },
        { status: 400 }
      )
    }

    const compra = await buscarCompra(supabase, sku)
    const userId = compra?.user_id
    if (!compra || !userId) {
      return NextResponse.json(
        {
          error:
            'No se encontró usuario para el ref/sku del checkout. El ref puede haber expirado o no existir en pagos_checkout_ref.',
          sku,
          wompi_transaction_id: txId,
        },
        { status: 404 }
      )
    }

    if (compra.tipo === 'plan_anual') {
      const problema = problemaCompraPlan(compra, amountInCents)
      if (problema) return NextResponse.json({ error: problema }, { status: 400 })
      const { acreditado, vence } = await acreditarPlanAnual(supabase, {
        transactionId: txId,
        userId,
        montoCentavos: amountInCents,
        organizationId: compra.organization_id!,
      })
      return NextResponse.json({
        ok: true,
        message: acreditado
          ? 'Pago reprocesado; plan anual activado.'
          : 'Ya estaba procesada; no se suma otro año.',
        vence,
        wompi_transaction_id: txId,
      })
    }

    const { data: configRow } = await supabase
      .from('configuracion_global')
      .select('precio_por_token_cop')
      .eq('key', 'landing')
      .maybeSingle()
    const precioCop = configRow?.precio_por_token_cop != null ? Number(configRow.precio_por_token_cop) : 0
    const precioCentavosPorToken = Math.max(0, Math.round(precioCop * 100))
    if (precioCentavosPorToken <= 0) {
      return NextResponse.json(
        { error: 'Precio por token no configurado (configuracion_global)' },
        { status: 500 }
      )
    }
    const tokensComprados = Math.floor(amountInCents / precioCentavosPorToken)
    if (tokensComprados < 1) {
      return NextResponse.json(
        {
          error: `Monto insuficiente para 1 token (${amountInCents} centavos, precio ${precioCop} COP)`,
        },
        { status: 400 }
      )
    }

    const { data: byUserId } = await supabase
      .from('profiles')
      .select('id, user_id, tokens_disponibles, organization_id')
      .eq('user_id', userId)
    const { data: byId } = await supabase
      .from('profiles')
      .select('id, user_id, tokens_disponibles, organization_id')
      .eq('id', userId)
    const listByUser = Array.isArray(byUserId) ? byUserId : byUserId ? [byUserId] : []
    const listById = Array.isArray(byId) ? byId : byId ? [byId] : []
    const seen = new Set<string>()
    const perfiles = [...listByUser, ...listById].filter((p: { id: string }) => {
      if (seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
    if (perfiles.length === 0) {
      return NextResponse.json({ error: 'Usuario no encontrado en profiles' }, { status: 404 })
    }
    const firstProfile = perfiles[0] as { organization_id?: string }
    let orgIdForLog = firstProfile?.organization_id ?? null
    if (!orgIdForLog) {
      const { data: profOrg } = await supabase
        .from('profiles')
        .select('organization_id')
        .or(`id.eq.${userId},user_id.eq.${userId}`)
        .not('organization_id', 'is', null)
        .limit(1)
        .maybeSingle()
      orgIdForLog = (profOrg as { organization_id?: string } | null)?.organization_id ?? null
    }
    if (!orgIdForLog) {
      const { data: orgOwner } = await supabase
        .from('organizations')
        .select('id')
        .eq('owner_id', userId)
        .limit(1)
        .maybeSingle()
      orgIdForLog = (orgOwner as { id?: string } | null)?.id ?? null
    }

    // Lo decide pagos_log, no el saldo: antes, quien ya tenía suficientes tokens no recibía los que pagó.
    const { acreditado, saldo } = await acreditarPago(supabase, {
      transactionId: txId,
      userId,
      montoCentavos: amountInCents,
      tokens: tokensComprados,
      organizationId: orgIdForLog,
    })

    return NextResponse.json({
      ok: true,
      message: acreditado
        ? 'Pago reprocesado; tokens acreditados.'
        : 'Ya estaba procesada; no se vuelve a acreditar.',
      user_id: userId,
      tokens_comprados: tokensComprados,
      tokens_disponibles: saldo,
      wompi_transaction_id: txId,
    })
  } catch (e) {
    console.error('[pagos reprocesar]', e)
    return NextResponse.json({ error: 'Error al reprocesar el pago' }, { status: 500 })
  }
}
