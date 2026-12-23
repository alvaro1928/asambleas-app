import { createHmac, randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendDashboardEmail } from '@/lib/dashboard-email'
import { resolverVotante } from '@/lib/votante-server'

/** Códigos de un solo uso enviados al correo registrado. Los usan el poder digital y el ingreso a votar. */

export const RE_CORREO = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/
const MAX_CODIGOS = 4
const VENTANA_MS = 15 * 60_000

export interface UnidadPropia {
  id: string
  torre: string | null
  numero: string
  nombre_propietario: string | null
  email: string | null
  email_propietario: string | null
}

export type PropositoCodigo = 'poder' | 'voto'

/** El propósito va dentro del hash: un código pedido para votar no sirve para firmar un poder, ni al revés. */
export const hashCodigo = (proposito: PropositoCodigo, codigo: string, clave: string) =>
  createHmac('sha256', clave).update(`${proposito}:${codigo}`).digest('hex')

export const correosDe = (u: UnidadPropia) =>
  (u.email?.trim() || u.email_propietario || '')
    .split(/[;,\s]+/)
    .map((c) => c.trim().toLowerCase())
    .filter((c) => RE_CORREO.test(c))

export async function unidadesPropias(
  admin: SupabaseClient,
  asambleaId: string,
  identificador: string
): Promise<UnidadPropia[]> {
  const ids = (await resolverVotante(admin, asambleaId, identificador))
    .filter((u) => !u.es_poder)
    .map((u) => u.unidad_id)
  if (ids.length === 0) return []
  const { data, error } = await admin
    .from('unidades')
    .select('id, torre, numero, nombre_propietario, email, email_propietario')
    .in('id', ids)
  if (error) throw error
  return (data ?? []) as UnidadPropia[]
}

/** El código va al correo que la administración tiene registrado, nunca a uno que escriba el usuario. */
export const correoRegistrado = (identificador: string, propias: UnidadPropia[]): string | undefined =>
  identificador.includes('@') ? identificador : propias.flatMap(correosDe)[0]

interface EnvioCodigo {
  asambleaId: string
  identificador: string
  correo: string
  proposito: PropositoCodigo
  /** Completa la frase «Tu código para …». */
  motivo: string
  conjunto: string
  clave: string
}

export async function enviarCodigo(
  admin: SupabaseClient,
  e: EnvioCodigo
): Promise<{ estado: 'enviado'; id: string } | { estado: 'limite' } | { estado: 'fallo' }> {
  const { count, error: conteoError } = await admin
    .from('codigos_verificacion')
    .select('id', { count: 'exact', head: true })
    .eq('asamblea_id', e.asambleaId)
    .eq('identificador', e.identificador)
    .gt('created_at', new Date(Date.now() - VENTANA_MS).toISOString())
  if (conteoError) throw conteoError
  if ((count ?? 0) >= MAX_CODIGOS) return { estado: 'limite' }

  const numero = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const { data, error } = await admin
    .from('codigos_verificacion')
    .insert({
      asamblea_id: e.asambleaId,
      identificador: e.identificador,
      codigo_hash: hashCodigo(e.proposito, numero, e.clave),
    })
    .select('id')
    .single()
  if (error) throw error

  const cuidado = 'Vence en 10 minutos. Si no lo pediste, no lo compartas y avisa a la administración.'
  const envio = await sendDashboardEmail({
    to: e.correo,
    subject: `${numero} es tu código para ${e.motivo}`,
    text: `Tu código para ${e.motivo} de ${e.conjunto} es ${numero}. ${cuidado}`,
    html: `<p>Tu código para ${e.motivo} es:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${numero}</p><p>${cuidado}</p>`,
  })
  return envio.ok ? { estado: 'enviado', id: data.id } : { estado: 'fallo' }
}
