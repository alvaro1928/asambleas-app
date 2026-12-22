'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Printer, ShieldAlert, ShieldCheck } from 'lucide-react'
import { ALTO_FIRMA, ANCHO_FIRMA } from '@/components/poderes/FirmaCanvas'
import { Button } from '@/components/ui/button'
import type { FirmaPoder } from '@/lib/poder-digital'
import { supabase } from '@/lib/supabase'

/** Poder firmado en el celular, listo para imprimir o guardar como PDF. */
export default function PoderFirmadoPage() {
  const params = useParams<{ id: string; poderId: string }>()
  const [firma, setFirma] = useState<FirmaPoder | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    let vigente = true
    void supabase
      .from('poderes')
      .select('firma')
      .eq('id', params.poderId)
      .eq('asamblea_id', params.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!vigente) return
        setFirma((data?.firma as FirmaPoder | null) ?? null)
        setCargando(false)
      })
    return () => {
      vigente = false
    }
  }, [params.id, params.poderId])

  const parrafos = firma?.texto.split('\n\n') ?? []
  const evidencia = firma
    ? [
        ['Firmado el', new Date(firma.firmado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota' })],
        ['Dato con el que ingresó', firma.identificador],
        [
          'Identidad',
          firma.identidad_verificada
            ? `Confirmada con un código enviado a ${firma.correo_verificado}`
            : 'Sin código de confirmación: verifícala con el propietario',
        ],
        ['Dirección IP', firma.ip ?? 'No disponible'],
        ['Navegador', firma.navegador ?? 'No disponible'],
        ['Huella SHA-256', firma.sha256],
      ]
    : []

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-gray-900 print:bg-white">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 print:hidden">
        <Link
          href={`/dashboard/asambleas/${params.id}/poderes`}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden /> Poderes
        </Link>
        {firma && (
          <Button onClick={() => window.print()}>
            <Printer className="mr-2 h-4 w-4" aria-hidden /> Imprimir o guardar PDF
          </Button>
        )}
      </div>
      <main className="mx-auto max-w-3xl px-4 pb-10 print:p-0">
        {cargando ? (
          <p className="py-20 text-center text-gray-600 dark:text-gray-300">Cargando…</p>
        ) : !firma ? (
          <p className="py-20 text-center text-gray-600 dark:text-gray-300">
            Este poder no tiene firma digital.
          </p>
        ) : (
          <article className="rounded-2xl bg-white p-6 text-gray-900 shadow-sm sm:p-10 print:rounded-none print:shadow-none">
            <h1 className="mb-6 text-center text-lg font-bold">{parrafos[0]}</h1>
            {parrafos.slice(1).map((p) => (
              <p key={p} className="mb-4 leading-relaxed">
                {p}
              </p>
            ))}
            <figure className="mt-8 max-w-xs">
              <svg
                viewBox={`0 0 ${ANCHO_FIRMA} ${ALTO_FIRMA}`}
                className="w-full"
                role="img"
                aria-label="Firma del otorgante"
              >
                <path
                  d={firma.trazo}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <figcaption className="border-t border-gray-500 pt-1 text-sm">
                Firma de quien otorga el poder
              </figcaption>
            </figure>
            <section className="mt-8 break-inside-avoid rounded-xl border border-gray-300 p-4 text-sm">
              <h2 className="mb-2 flex items-center gap-2 font-bold">
                {firma.identidad_verificada ? (
                  <ShieldCheck className="h-5 w-5 text-emerald-700" aria-hidden />
                ) : (
                  <ShieldAlert className="h-5 w-5 text-amber-700" aria-hidden />
                )}
                Evidencia de la firma
              </h2>
              <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[11rem_1fr]">
                {evidencia.map(([nombre, valor]) => (
                  <div key={nombre} className="contents">
                    <dt className="text-gray-600">{nombre}</dt>
                    <dd className="mb-2 wrap-anywhere sm:mb-0">{valor}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </article>
        )}
      </main>
    </div>
  )
}
