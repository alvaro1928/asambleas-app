'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ActaDatos } from '@/lib/acta-datos'
import { supabase } from '@/lib/supabase'

interface PuntoOrdenDia {
  id: string
  orden: number
  titulo: string
  descripcion?: string | null
}

interface Unidad {
  id: string
  torre: string | null
  numero: string
  coeficiente: number
  nombre_propietario: string | null
}

interface Asistente extends Unidad {
  calidad: 'Propietario' | 'Apoderado'
  asiste: string
}

interface Props {
  asambleaId: string
  organizationId: string
  usaUnidadesDemo: boolean
  datos: ActaDatos
  puntos: PuntoOrdenDia[]
}

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const fechaLarga = (s: string) =>
  new Date(`${s}T12:00:00`).toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' })

/** Supabase devuelve máximo 1000 filas por consulta: se piden por páginas para no dejar asistentes por fuera. */
async function todas<T>(
  pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown }>
): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data } = await pagina(desde, desde + 999)
    const lote = (data ?? []) as T[]
    filas.push(...lote)
    if (lote.length < 1000) return filas
  }
}

/** Secciones que pide el artículo 47: tipo de reunión, convocatoria, orden del día y asistentes con su coeficiente. */
export function ActaReunion({ asambleaId, organizationId, usaUnidadesDemo, datos, puntos }: Props) {
  const [asistentes, setAsistentes] = useState<Asistente[]>([])

  useEffect(() => {
    let vigente = true
    const cargar = async () => {
      const [unidades, presentes, votos, poderes] = await Promise.all([
        todas<Unidad>((a, b) =>
          supabase
            .from('unidades')
            .select('id, torre, numero, coeficiente, nombre_propietario')
            .eq('organization_id', organizationId)
            .eq('is_demo', usaUnidadesDemo)
            .order('id')
            .range(a, b)
        ),
        todas<{ unidad_id: string }>((a, b) =>
          supabase
            .from('quorum_asamblea')
            .select('unidad_id')
            .eq('asamblea_id', asambleaId)
            .eq('verifico_asistencia', true)
            .order('id')
            .range(a, b)
        ),
        todas<{ unidad_id: string; es_poder: boolean }>((a, b) =>
          supabase
            .from('votos')
            .select('unidad_id, es_poder, preguntas!inner(asamblea_id)')
            .eq('preguntas.asamblea_id', asambleaId)
            .order('id')
            .range(a, b)
        ),
        todas<{ unidad_otorgante_id: string; nombre_receptor: string | null }>((a, b) =>
          supabase
            .from('poderes')
            .select('unidad_otorgante_id, nombre_receptor')
            .eq('asamblea_id', asambleaId)
            .in('estado', ['activo', 'usado'])
            .order('created_at')
            .range(a, b)
        ),
      ])
      if (!vigente) return
      const apoderado = new Map(poderes.map((p) => [p.unidad_otorgante_id, p.nombre_receptor]))
      const votoComoPropietario = new Set(votos.filter((v) => !v.es_poder).map((v) => v.unidad_id))
      const asistio = new Set([...presentes, ...votos].map((x) => x.unidad_id))
      setAsistentes(
        unidades
          .filter((u) => asistio.has(u.id))
          .map((u) => {
            const porPoder = apoderado.has(u.id) && !votoComoPropietario.has(u.id)
            return {
              ...u,
              coeficiente: Number(u.coeficiente) || 0,
              calidad: porPoder ? ('Apoderado' as const) : ('Propietario' as const),
              asiste: (porPoder ? apoderado.get(u.id) : u.nombre_propietario) || 'Sin nombre registrado',
            }
          })
          .sort((a, b) =>
            `${a.torre ?? ''} ${a.numero}`.localeCompare(`${b.torre ?? ''} ${b.numero}`, 'es', {
              numeric: true,
            })
          )
      )
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [asambleaId, organizationId, usaUnidadesDemo])

  const totalCoeficiente = useMemo(() => asistentes.reduce((s, a) => s + a.coeficiente, 0), [asistentes])

  const reunion = [
    [
      'Tipo de reunión',
      datos.tipo &&
        `${mayuscula(datos.tipo)}${datos.segunda_convocatoria ? ', en segunda convocatoria' : ''}`,
    ],
    ['Modalidad', datos.modalidad && mayuscula(datos.modalidad)],
    [
      'Convocatoria',
      [
        datos.convocatoria_forma,
        datos.convocatoria_fecha && `enviada el ${fechaLarga(datos.convocatoria_fecha)}`,
        datos.convocada_por && `por ${datos.convocada_por}`,
      ]
        .filter(Boolean)
        .join(', '),
    ],
    ['Lugar', datos.lugar],
    [
      'Horario',
      [datos.hora_inicio && `de ${datos.hora_inicio}`, datos.hora_fin && `a ${datos.hora_fin}`]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Presidente',
      [datos.presidente_nombre, datos.presidente_documento].filter(Boolean).join(', documento '),
    ],
    [
      'Secretario',
      [datos.secretario_nombre, datos.secretario_documento].filter(Boolean).join(', documento '),
    ],
    ['Comisión verificadora', datos.verificadores],
  ].filter((fila): fila is [string, string] => !!fila[1])

  const titulo =
    'text-sm font-bold uppercase tracking-widest text-gray-500 mb-2 pb-1 border-b border-gray-200'

  return (
    <>
      {reunion.length > 0 && (
        <section className="acta-section break-inside-avoid">
          <h2 className={titulo}>La reunión</h2>
          <table className="text-sm">
            <tbody>
              {reunion.map(([nombre, valor]) => (
                <tr key={nombre}>
                  <th scope="row" className="w-2/5 text-left font-semibold text-gray-700">
                    {nombre}
                  </th>
                  <td className="text-gray-900">{valor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {puntos.length > 0 && (
        <section className="acta-section break-inside-avoid">
          <h2 className={titulo}>Orden del día</h2>
          <ol className="list-decimal space-y-1 pl-6 text-sm text-gray-900">
            {puntos.map((p) => (
              <li key={p.id}>{p.titulo}</li>
            ))}
          </ol>
        </section>
      )}

      {asistentes.length > 0 && (
        <section className="acta-section">
          <h2 className={titulo}>Asistentes</h2>
          <p className="mb-2 text-sm text-gray-800">
            {asistentes.length} unidades presentes o representadas, con {totalCoeficiente.toFixed(2)}% de
            coeficiente. Se incluyen las que verificaron asistencia o votaron.{' '}
            {totalCoeficiente > 50
              ? 'Hubo quórum: se superó la mitad de los coeficientes.'
              : datos.segunda_convocatoria
                ? 'La reunión sesionó en segunda convocatoria, con el número plural de asistentes.'
                : 'No se superó la mitad de los coeficientes.'}
          </p>
          <table className="text-xs">
            <thead>
              <tr>
                <th className="text-left">Unidad</th>
                <th className="text-left">Asistente</th>
                <th className="text-left">Calidad</th>
                <th className="text-right">Coeficiente</th>
              </tr>
            </thead>
            <tbody>
              {asistentes.map((a) => (
                <tr key={a.id} className="break-inside-avoid">
                  <td className="whitespace-nowrap">{[a.torre, a.numero].filter(Boolean).join('-')}</td>
                  <td>{a.asiste}</td>
                  <td>{a.calidad}</td>
                  <td className="text-right tabular-nums">{a.coeficiente.toFixed(4)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {datos.desarrollo?.trim() && (
        <section className="acta-section">
          <h2 className={titulo}>Desarrollo de la reunión</h2>
          <p className="text-sm leading-relaxed whitespace-pre-line text-gray-900">
            {datos.desarrollo.trim()}
          </p>
        </section>
      )}
    </>
  )
}
