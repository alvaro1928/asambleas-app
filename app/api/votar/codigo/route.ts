import { NextRequest, NextResponse } from 'next/server'
import {
  correoRegistrado,
  enviarCodigo,
  hashCodigo,
  RE_CORREO,
  unidadesPropias,
} from '@/lib/codigo-verificacion'
import { crearPase, ponerPase } from '@/lib/pase-voto'
import { ocultarCorreo } from '@/lib/poder-digital'
import { getSupabaseAdminClient } from '@/lib/quorum/supabase-admin'
import { logRouteError } from '@/lib/route-errors'
import { resolverVotante } from '@/lib/votante-server'

export const dynamic = 'force-dynamic'

const fallo = (error: string, status = 400, extra: object = {}) =>
  NextResponse.json({ error, ...extra }, { status })
const texto = (v: unknown, max = 160) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * POST /api/votar/codigo  { accion, codigo, identificador, numero? }
 * 'enviar' manda un código al correo registrado; 'confirmar' lo cambia por el pase para votar; 'salir' borra el pase.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const accion = texto(body.accion, 20)
    const identificador = texto(body.identificador).toLowerCase()
    const codigo = texto(body.codigo, 40)
    if (!codigo || !identificador) return fallo('Faltan datos')

    const clave = process.env.SUPABASE_SERVICE_ROLE_KEY!
    const admin = getSupabaseAdminClient()
    const { data: filas, error: accesoError } = await admin.rpc('validar_codigo_acceso', { p_codigo: codigo })
    if (accesoError) throw accesoError
    const acceso = filas?.[0]
    if (!acceso?.asamblea_id) return fallo('Código de acceso inválido', 403)
    const asambleaId = String(acceso.asamblea_id)

    if (accion === 'salir') {
      const res = NextResponse.json({ ok: true })
      ponerPase(res, asambleaId, identificador, '')
      return res
    }
    if (!acceso.acceso_valido) return fallo(acceso.mensaje || 'La votación no está abierta', 403)

    if (accion === 'confirmar') {
      const numero = texto(body.numero, 12).replace(/\D/g, '')
      const { data: valido, error } = await admin.rpc('confirmar_codigo_voto', {
        p_asamblea_id: asambleaId,
        p_identificador: identificador,
        p_codigo_hash: hashCodigo('voto', numero, clave),
      })
      if (error) throw error
      if (!valido) return fallo('El código no es correcto o ya venció. Revisa el correo o pide otro.', 403)
      const res = NextResponse.json({ ok: true })
      ponerPase(res, asambleaId, identificador, crearPase(asambleaId, identificador, clave))
      return res
    }

    if (accion !== 'enviar') return fallo('Acción no válida')
    if ((await resolverVotante(admin, asambleaId, identificador)).length === 0) {
      return fallo('No encontramos unidades con ese dato.', 403)
    }
    const correo = correoRegistrado(identificador, await unidadesPropias(admin, asambleaId, identificador))
    if (!correo || !RE_CORREO.test(correo)) {
      return fallo(
        'No tienes un correo registrado para recibir el código. Pide a la administración que lo agregue o que registre tu voto.',
        409,
        { code: 'SIN_CORREO' }
      )
    }
    const envio = await enviarCodigo(admin, {
      asambleaId,
      identificador,
      correo,
      proposito: 'voto',
      motivo: 'votar en la asamblea',
      conjunto: String(acceso.nombre_conjunto ?? 'tu conjunto'),
      clave,
    })
    const destino = ocultarCorreo(correo)
    if (envio.estado === 'limite') {
      return fallo(
        'Ya enviamos varios códigos. Usa el último que recibiste o espera unos minutos para pedir otro.',
        429,
        { destino }
      )
    }
    if (envio.estado === 'fallo') {
      return fallo('No pudimos enviar el correo. Intenta de nuevo o avisa a la administración.', 502)
    }
    return NextResponse.json({ ok: true, destino })
  } catch (e) {
    logRouteError('api/votar/codigo', e)
    return fallo('No se pudo completar la solicitud. Intenta de nuevo.', 500)
  }
}
