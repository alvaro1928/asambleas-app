import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import {
  correoRegistrado,
  correosDe,
  enviarCodigo,
  hashCodigo,
  RE_CORREO,
  unidadesPropias,
  type UnidadPropia,
} from '@/lib/codigo-verificacion'
import { sendDashboardEmail } from '@/lib/dashboard-email'
import {
  MAX_INSTRUCCIONES,
  ocultarCorreo,
  redactarPoder,
  trazoValido,
  type FirmaPoder,
} from '@/lib/poder-digital'
import { logRouteError } from '@/lib/route-errors'
import { identificadorCoincide, normDoc, normPhone } from '@/lib/votar-identificador'

export const dynamic = 'force-dynamic'

const ESTADOS_VIGENTES = ['activo', 'pendiente_verificacion']

const fallo = (error: string, status = 400) => NextResponse.json({ error }, { status })
const texto = (v: unknown, max = 160) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
const etiqueta = (u: UnidadPropia) => [u.torre, u.numero].filter(Boolean).join('-')

/**
 * POST /api/poder-digital: el propietario otorga su poder y lo firma desde el celular.
 * accion: 'listar' | 'enviar_codigo' | 'firmar' | 'retirar'. El poder queda pendiente hasta que el administrador lo apruebe.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const accion = texto(body.accion, 20)
    const codigo = texto(body.codigo, 40)
    const identificador = texto(body.identificador).toLowerCase()
    const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!codigo || !identificador) return fallo('Faltan datos obligatorios')
    if (!clave) return fallo('Configuración del servidor incompleta', 500)

    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, clave, {
      auth: { persistSession: false },
    })
    const { data: filas } = await admin.rpc('validar_codigo_registro_poderes', { p_codigo: codigo })
    const acceso = (filas as Array<Record<string, string | boolean>> | null)?.[0]
    if (!acceso?.acceso_valido) return fallo('Código de acceso inválido', 403)
    const asambleaId = String(acceso.asamblea_id)

    const [{ data: asamblea }, propias] = await Promise.all([
      admin.from('asambleas').select('estado, organization_id').eq('id', asambleaId).single(),
      unidadesPropias(admin, asambleaId, identificador),
    ])
    if (propias.length === 0) return fallo('No encontramos unidades a tu nombre con ese dato.', 403)
    const idsPropios = propias.map((u) => u.id)

    if (accion === 'listar') {
      const { data, error } = await admin
        .from('poderes')
        .select('id, unidad_otorgante_id, nombre_receptor, estado, origen, created_at')
        .eq('asamblea_id', asambleaId)
        .in('unidad_otorgante_id', idsPropios)
        .in('estado', ESTADOS_VIGENTES)
        .order('created_at')
      if (error) throw error
      return NextResponse.json({
        unidades: propias.map((u) => ({ id: u.id, etiqueta: etiqueta(u) })),
        nombre: propias.find((u) => u.nombre_propietario)?.nombre_propietario ?? '',
        poderes: data ?? [],
      })
    }

    if (asamblea?.estado === 'finalizada')
      return fallo('La asamblea ya finalizó; no se reciben más poderes.', 409)

    if (accion === 'retirar') {
      const { data, error } = await admin
        .from('poderes')
        .update({ estado: 'revocado', revocado_at: new Date().toISOString() })
        .eq('id', texto(body.poder_id, 40))
        .eq('asamblea_id', asambleaId)
        .eq('estado', 'pendiente_verificacion')
        .eq('origen', 'firma_digital')
        .in('unidad_otorgante_id', idsPropios)
        .select('id')
      if (error) throw error
      if (!data?.length)
        return fallo('Ese poder ya fue aprobado. Pide a la administración que lo revoque.', 409)
      return NextResponse.json({ ok: true })
    }

    const correo = correoRegistrado(identificador, propias)

    if (accion === 'enviar_codigo') {
      if (!correo) return NextResponse.json({ enviado: false })
      const envio = await enviarCodigo(admin, {
        asambleaId,
        identificador,
        correo,
        proposito: 'poder',
        motivo: 'firmar el poder',
        conjunto: String(acceso.nombre_conjunto),
        clave,
      })
      if (envio.estado === 'limite')
        return fallo('Pediste varios códigos seguidos. Espera 15 minutos e intenta de nuevo.', 429)
      if (envio.estado === 'fallo') return NextResponse.json({ enviado: false })
      return NextResponse.json({ enviado: true, codigo_id: envio.id, destino: ocultarCorreo(correo) })
    }

    if (accion !== 'firmar') return fallo('Acción no válida')

    const elegidas = propias.filter((u) => Array.isArray(body.unidad_ids) && body.unidad_ids.includes(u.id))
    const otorgante = { nombre: texto(body.otorgante_nombre), documento: texto(body.otorgante_documento, 30) }
    const apoderado = {
      nombre: texto(body.apoderado_nombre),
      documento: texto(body.apoderado_documento, 30),
      contacto: texto(body.apoderado_contacto).toLowerCase(),
    }
    if (elegidas.length === 0) return fallo('Elige al menos una unidad.')
    if (otorgante.nombre.length < 5 || normDoc(otorgante.documento).length < 5)
      return fallo('Escribe tu nombre completo y tu documento.')
    if (apoderado.nombre.length < 5 || normDoc(apoderado.documento).length < 5) {
      return fallo('Escribe el nombre completo y el documento de quien te representará.')
    }
    if (!RE_CORREO.test(apoderado.contacto) && normPhone(apoderado.contacto).length !== 10) {
      return fallo(
        'Escribe el correo o el celular de 10 dígitos de quien te representará; con ese dato entrará a votar.'
      )
    }
    if (identificadorCoincide(apoderado.contacto, identificador))
      return fallo('No puedes darte poder a ti mismo.')
    if (!trazoValido(body.trazo)) return fallo('Falta tu firma.')

    let identidadVerificada = false
    if (body.codigo_id) {
      const { data: valido, error } = await admin.rpc('usar_codigo_verificacion', {
        p_id: texto(body.codigo_id, 40),
        p_asamblea_id: asambleaId,
        p_identificador: identificador,
        p_codigo_hash: hashCodigo('poder', texto(body.codigo_correo, 6), clave),
      })
      if (error) throw error
      if (!valido) return fallo('El código no es correcto o ya venció. Revisa el correo o pide otro.', 403)
      identidadVerificada = true
    }

    const { data: vigentes } = await admin
      .from('poderes')
      .select('unidad_otorgante_id')
      .eq('asamblea_id', asambleaId)
      .in(
        'unidad_otorgante_id',
        elegidas.map((u) => u.id)
      )
      .in('estado', ESTADOS_VIGENTES)
    if (vigentes?.length) {
      const repetida = elegidas.find((u) => u.id === vigentes[0].unidad_otorgante_id)!
      return fallo(
        `La unidad ${etiqueta(repetida)} ya tiene un poder vigente. Retíralo primero o pide a la administración que lo revoque.`,
        409
      )
    }

    const { data: limite } = await admin.rpc('validar_limite_poderes', {
      p_asamblea_id: asambleaId,
      p_email_receptor: apoderado.contacto,
      p_organization_id: asamblea?.organization_id,
    })
    const cupo = (limite as Array<{ poderes_actuales: number; limite_maximo: number }> | null)?.[0]
    if (cupo && cupo.poderes_actuales + elegidas.length > cupo.limite_maximo) {
      return fallo(
        `Esa persona ya llegó al máximo de ${cupo.limite_maximo} poderes en este conjunto. Elige a otra.`,
        409
      )
    }

    const { data: org } = await admin
      .from('organizations')
      .select('name, nit')
      .eq('id', asamblea?.organization_id)
      .single()
    const receptorPropio = (await unidadesPropias(admin, asambleaId, apoderado.contacto))[0]
    const contenido = redactarPoder({
      conjunto: org?.name ?? String(acceso.nombre_conjunto),
      nit: org?.nit,
      asamblea: String(acceso.nombre),
      fecha: String(acceso.fecha),
      unidades: elegidas.map(etiqueta),
      otorgante,
      apoderado,
      instrucciones: texto(body.instrucciones, MAX_INSTRUCCIONES),
    })
    const firmadoEn = new Date().toISOString()
    const firma: FirmaPoder = {
      texto: contenido,
      trazo: body.trazo,
      sha256: createHash('sha256')
        .update([contenido, body.trazo, firmadoEn, identificador].join('\n'))
        .digest('hex'),
      firmado_en: firmadoEn,
      identificador,
      identidad_verificada: identidadVerificada,
      correo_verificado: identidadVerificada ? (correo ?? null) : null,
      ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      navegador: request.headers.get('user-agent')?.slice(0, 300) ?? null,
    }

    const { data: creados, error } = await admin
      .from('poderes')
      .insert(
        elegidas.map((u) => ({
          asamblea_id: asambleaId,
          unidad_otorgante_id: u.id,
          unidad_receptor_id: receptorPropio?.id ?? null,
          email_otorgante: correosDe(u)[0] ?? identificador,
          nombre_otorgante: otorgante.nombre,
          email_receptor: apoderado.contacto,
          nombre_receptor: apoderado.nombre,
          estado: 'pendiente_verificacion',
          origen: 'firma_digital',
          firma,
        }))
      )
      .select('id')
    if (error) throw error

    // Aviso a la dirección registrada: si alguien firmó por el propietario, se entera.
    if (correo) {
      const aviso = `Se firmó un poder de ${elegidas.map(etiqueta).join(', ')} a favor de ${apoderado.nombre} para «${acceso.nombre}». Está pendiente de aprobación. Si no fuiste tú, avisa de inmediato a la administración de ${acceso.nombre_conjunto}.`
      await sendDashboardEmail({
        to: correo,
        subject: 'Recibimos tu poder para la asamblea',
        text: aviso,
        html: `<p>${aviso.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`,
      }).catch(() => undefined)
    }
    return NextResponse.json({ ok: true, ids: creados?.map((p) => p.id) ?? [] })
  } catch (e) {
    logRouteError('api/poder-digital', e, {})
    return fallo('No se pudo completar la solicitud. Intenta de nuevo.', 500)
  }
}
