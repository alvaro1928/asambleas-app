import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Pase del votante: cookie firmada que prueba que confirmó el código enviado a su correo.
 * Vale para una asamblea y un identificador; en un equipo compartido cada votante tiene el suyo.
 */

const DURACION_MS = 12 * 60 * 60_000
export const CODIGO_REQUERIDO = 'CODIGO_REQUERIDO'

const normalizar = (identificador: string) => identificador.trim().toLowerCase()

export const nombrePase = (asambleaId: string, identificador: string) =>
  'pase_voto_' +
  createHash('sha256')
    .update(`${asambleaId}:${normalizar(identificador)}`)
    .digest('hex')
    .slice(0, 16)

const firmar = (asambleaId: string, identificador: string, vence: number, clave: string) =>
  createHmac('sha256', clave)
    .update(`pase-voto:${asambleaId}:${normalizar(identificador)}:${vence}`)
    .digest('hex')

export function crearPase(asambleaId: string, identificador: string, clave: string, ahora = Date.now()) {
  const vence = ahora + DURACION_MS
  return `${vence}.${firmar(asambleaId, identificador, vence, clave)}`
}

export function paseValido(
  pase: string | undefined,
  asambleaId: string,
  identificador: string,
  clave: string,
  ahora = Date.now()
): boolean {
  const [venceTexto, firma = ''] = (pase ?? '').split('.')
  const vence = Number(venceTexto)
  if (!Number.isSafeInteger(vence) || vence <= ahora) return false
  const a = Buffer.from(firma)
  const b = Buffer.from(firmar(asambleaId, identificador, vence, clave))
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Cookie de sesión, invisible para el código de la página. `valor` vacío la borra. */
export function ponerPase(res: NextResponse, asambleaId: string, identificador: string, valor: string) {
  res.cookies.set(nombrePase(asambleaId, identificador), valor, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && !!process.env.VERCEL,
    path: '/',
    ...(valor === '' && { maxAge: 0 }),
  })
}

/**
 * Devuelve la respuesta 401 que hay que enviar si la asamblea exige código y este votante no lo ha confirmado;
 * null si puede seguir. Si la base falla, lanza: ante la duda no deja pasar.
 */
export async function exigirPase(
  request: NextRequest,
  admin: SupabaseClient,
  asambleaId: string,
  identificador: string
): Promise<NextResponse | null> {
  const { data, error } = await admin
    .from('asambleas')
    .select('requiere_codigo_voto')
    .eq('id', asambleaId)
    .maybeSingle()
  if (error) throw error
  if (data?.requiere_codigo_voto !== true) return null
  const pase = request.cookies.get(nombrePase(asambleaId, identificador))?.value
  if (paseValido(pase, asambleaId, identificador, process.env.SUPABASE_SERVICE_ROLE_KEY!)) return null
  return NextResponse.json(
    { error: 'Confirma tu identidad con el código que enviamos a tu correo.', code: CODIGO_REQUERIDO },
    { status: 401, headers: { 'Cache-Control': 'no-store' } }
  )
}
