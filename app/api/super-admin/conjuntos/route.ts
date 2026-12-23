import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { motivoNoBorrable } from '@/lib/conjunto-borrable'
import { resumirPlan } from '@/lib/plan-anual'
import { canAccessSuperAdminEmail } from '@/lib/super-admin'
import { createSessionClient, getVerifiedSession } from '@/lib/server-auth'

/** GET: lista todos los conjuntos (solo super admin) */
export async function GET() {
  try {
    const supabase = await createSessionClient()

    const session = await getVerifiedSession(supabase)

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }
    if (!(await canAccessSuperAdminEmail(supabase, session.user.email))) {
      return NextResponse.json({ error: 'Acceso denegado. Solo administrador.' }, { status: 403 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, { status: 500 })
    }

    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const { data: orgs, error: orgsError } = await admin
      .from('organizations')
      .select('id, name, slug, nit, created_at')
      .order('created_at', { ascending: false })
    if (orgsError) {
      console.error('super-admin conjuntos:', orgsError)
      return NextResponse.json({ error: orgsError.message }, { status: 500 })
    }

    const { data: suscripciones, error: planError } = await admin
      .from('suscripciones')
      .select('organization_id, inicio, vence')
      .is('anulada_at', null)
    if (planError) {
      console.error('super-admin conjuntos (planes):', planError)
      return NextResponse.json({ error: planError.message }, { status: 500 })
    }

    const { data: pagosResumen } = await admin
      .from('pagos_log')
      .select('organization_id, monto')
      .eq('estado', 'APPROVED')

    const conjuntosQuePagaron = new Set(
      (pagosResumen || []).map((r) => (r as { organization_id: string }).organization_id)
    ).size
    const dineroTotalCentavos = (pagosResumen || []).reduce(
      (acc, r) => acc + Number((r as { monto: number }).monto ?? 0),
      0
    )

    const orgIds = (orgs || []).map((o) => o.id) as string[]

    const { data: asambleasActivasFinalizadas } = await admin
      .from('asambleas')
      .select('organization_id')
      .in('organization_id', orgIds)
      .in('estado', ['activa', 'finalizada'])
    const orgIdsConAsambleasActivasFinalizadas = new Set(
      (asambleasActivasFinalizadas || []).map((a) => (a as { organization_id: string }).organization_id)
    )

    const { data: unidades } = await admin.from('unidades').select('organization_id')

    const { data: profiles } = await admin
      .from('profiles')
      .select('organization_id, email, role')
      .in('organization_id', orgIds)
      .in('role', ['owner', 'admin'])

    const countByOrg: Record<string, number> = {}
    for (const u of unidades || []) {
      const id = (u as { organization_id: string }).organization_id
      countByOrg[id] = (countByOrg[id] || 0) + 1
    }

    const adminEmailByOrg: Record<string, string> = {}
    const roleOrder = { owner: 0, admin: 1 }
    const sortedProfiles = [...(profiles || [])].sort(
      (a, b) =>
        (roleOrder[(a as { role: string }).role as keyof typeof roleOrder] ?? 2) -
        (roleOrder[(b as { role: string }).role as keyof typeof roleOrder] ?? 2)
    )
    for (const p of sortedProfiles) {
      const row = p as { organization_id: string; email: string | null; role: string }
      if (row.organization_id && row.email && !adminEmailByOrg[row.organization_id]) {
        adminEmailByOrg[row.organization_id] = row.email
      }
    }

    const conjuntos = (orgs || []).map((o) => {
      const id = o.id as string
      return {
        ...o,
        unidades_count: countByOrg[id] ?? 0,
        admin_email: adminEmailByOrg[id] ?? null,
        plan: resumirPlan(
          (suscripciones ?? []).filter((s) => s.organization_id === id),
          0
        ),
        puede_eliminar: !orgIdsConAsambleasActivasFinalizadas.has(id),
      }
    })

    return NextResponse.json({
      conjuntos,
      resumen: {
        conjuntos_que_pagaron: conjuntosQuePagaron,
        dinero_total_centavos: dineroTotalCentavos,
      },
    })
  } catch (e) {
    console.error('super-admin conjuntos GET:', e)
    return NextResponse.json({ error: 'Error al listar conjuntos' }, { status: 500 })
  }
}

/** PATCH: { id, accion: 'agregar_cortesia' | 'anular' } sobre el plan anual del conjunto (solo super admin). */
export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createSessionClient()
    const session = await getVerifiedSession(supabase)
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }
    if (!(await canAccessSuperAdminEmail(supabase, session.user.email))) {
      return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 })
    }

    const { id, accion } = (await request.json().catch(() => ({}))) as { id?: string; accion?: string }
    if (!id || (accion !== 'agregar_cortesia' && accion !== 'anular')) {
      return NextResponse.json({ error: 'Falta el conjunto o la acción' }, { status: 400 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, { status: 500 })
    }
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const ahora = new Date().toISOString()
    const { error } =
      accion === 'agregar_cortesia'
        ? await admin.rpc('agregar_plan_anual', {
            p_organization_id: id,
            p_origen: 'cortesia',
            p_user_id: session.user.id,
          })
        : await admin
            .from('suscripciones')
            .update({ anulada_at: ahora })
            .eq('organization_id', id)
            .is('anulada_at', null)
            .gt('vence', ahora)
    if (error) throw error

    const { data: vigentes, error: planError } = await admin
      .from('suscripciones')
      .select('inicio, vence')
      .eq('organization_id', id)
      .is('anulada_at', null)
    if (planError) throw planError
    return NextResponse.json({ ok: true, plan: resumirPlan(vigentes ?? [], 0) })
  } catch (e) {
    console.error('super-admin conjuntos PATCH:', e)
    return NextResponse.json({ error: 'Error al actualizar el plan' }, { status: 500 })
  }
}

/**
 * DELETE /api/super-admin/conjuntos
 * Elimina un conjunto (organización) y todos los datos asociados: asambleas, preguntas, votos,
 * historial de votos, quórum, poderes, unidades, registros de pago. Los perfiles de usuario
 * se desvinculan (organization_id = null). Solo super admin.
 */
export async function DELETE(request: NextRequest) {
  try {
    const supabase = await createSessionClient()

    const session = await getVerifiedSession(supabase)

    if (!session?.user?.email) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }
    if (!(await canAccessSuperAdminEmail(supabase, session.user.email))) {
      return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 })
    }

    const body = await request.json().catch(() => ({}))
    const { id } = body as { id?: string }
    if (!id) {
      return NextResponse.json({ error: 'Falta id del conjunto' }, { status: 400 })
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, { status: 500 })
    }

    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const { data: org, error: fetchOrg } = await admin
      .from('organizations')
      .select('id, name')
      .eq('id', id)
      .single()

    if (fetchOrg || !org) {
      return NextResponse.json({ error: 'Conjunto no encontrado' }, { status: 404 })
    }

    const orgId = org.id as string

    const { data: asambleasActivasFinalizadas } = await admin
      .from('asambleas')
      .select('id')
      .eq('organization_id', orgId)
      .in('estado', ['activa', 'finalizada'])
    if (asambleasActivasFinalizadas && asambleasActivasFinalizadas.length > 0) {
      return NextResponse.json(
        {
          error:
            'No se puede eliminar el conjunto porque tiene asambleas activas o finalizadas. Solo se pueden eliminar conjuntos sin asambleas o cuyas asambleas estén todas en borrador.',
        },
        { status: 400 }
      )
    }

    const motivo = await motivoNoBorrable(admin, orgId)
    if (motivo) return NextResponse.json({ error: motivo }, { status: 400 })

    const { data: asambleas } = await admin.from('asambleas').select('id').eq('organization_id', orgId)
    const asambleaIds = (asambleas || []).map((a) => (a as { id: string }).id)

    if (asambleaIds.length > 0) {
      const { data: preguntas } = await admin.from('preguntas').select('id').in('asamblea_id', asambleaIds)
      const preguntaIds = (preguntas || []).map((p) => (p as { id: string }).id)

      if (preguntaIds.length > 0) {
        const { data: votos } = await admin.from('votos').select('id').in('pregunta_id', preguntaIds)
        const votoIds = (votos || []).map((v) => (v as { id: string }).id)
        if (votoIds.length > 0) {
          await admin.from('historial_votos').delete().in('voto_id', votoIds)
        }
        await admin.from('votos').delete().in('pregunta_id', preguntaIds)
        await admin.from('opciones_pregunta').delete().in('pregunta_id', preguntaIds)
      }
      await admin.from('preguntas').delete().in('asamblea_id', asambleaIds)
      await admin.from('quorum_asamblea').delete().in('asamblea_id', asambleaIds)
      await admin.from('poderes').delete().in('asamblea_id', asambleaIds)
    }
    await admin.from('asambleas').delete().eq('organization_id', orgId)

    await admin.from('unidades').delete().eq('organization_id', orgId)

    await admin.from('profiles').update({ organization_id: null }).eq('organization_id', orgId)
    await admin.from('pagos_log').delete().eq('organization_id', orgId)
    await admin.from('configuracion_poderes').delete().eq('organization_id', orgId)

    const { error: deleteOrgErr } = await admin.from('organizations').delete().eq('id', orgId)

    if (deleteOrgErr) {
      console.error('super-admin conjuntos DELETE:', deleteOrgErr)
      return NextResponse.json({ error: deleteOrgErr.message }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('super-admin conjuntos DELETE:', e)
    return NextResponse.json({ error: 'Error al eliminar el conjunto' }, { status: 500 })
  }
}
