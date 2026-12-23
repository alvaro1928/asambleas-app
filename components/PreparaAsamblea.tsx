'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronRight } from 'lucide-react'
import { sumaCoeficientesValida } from '@/lib/coeficientes'
import { supabase } from '@/lib/supabase'

interface PreparaAsambleaProps {
  conjuntoId: string | null
  unidades: number
  sumaCoeficientes: number
}

interface Proxima {
  id: string
  nombre: string
  estado: string
  acceso_publico: boolean | null
  preguntas: { count: number }[]
}

/** Lista de pasos para llegar a votar; resalta el que sigue. Desaparece cuando la votación ya está abierta. */
export function PreparaAsamblea({ conjuntoId, unidades, sumaCoeficientes }: PreparaAsambleaProps) {
  const [proxima, setProxima] = useState<Proxima | null>(null)
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    let vigente = true
    const cargar = async () => {
      if (!conjuntoId) {
        setProxima(null)
        setCargando(false)
        return
      }
      setCargando(true)
      const { data } = await supabase
        .from('asambleas')
        .select('id, nombre, estado, acceso_publico, preguntas(count)')
        .eq('organization_id', conjuntoId)
        .in('estado', ['borrador', 'activa'])
        .not('is_demo', 'is', true)
        .not('is_archived', 'is', true)
        .order('fecha', { ascending: false })
        .limit(1)
      if (!vigente) return
      setProxima((data?.[0] as Proxima | undefined) ?? null)
      setCargando(false)
    }
    void cargar()
    return () => {
      vigente = false
    }
  }, [conjuntoId])

  if (cargando || proxima?.acceso_publico) return null

  const ruta = proxima ? `/dashboard/asambleas/${proxima.id}` : '/dashboard/asambleas/nueva'
  const pasos = [
    {
      texto: 'Registra tu conjunto',
      listo: !!conjuntoId,
      href: '/dashboard/nuevo-conjunto',
      boton: 'Registrar',
    },
    {
      texto: 'Carga las unidades con sus coeficientes',
      detalle:
        unidades > 0 && !sumaCoeficientesValida(sumaCoeficientes)
          ? `Los coeficientes suman ${sumaCoeficientes.toFixed(2)}% y deben sumar 100%.`
          : undefined,
      listo: unidades > 0 && sumaCoeficientesValida(sumaCoeficientes),
      href: unidades > 0 ? '/dashboard/unidades' : '/dashboard/unidades/importar',
      boton: unidades > 0 ? 'Corregir' : 'Cargar',
    },
    {
      texto: proxima ? `Crea la asamblea: ${proxima.nombre}` : 'Crea la asamblea',
      listo: !!proxima,
      href: '/dashboard/asambleas/nueva',
      boton: 'Crear',
    },
    {
      texto: 'Escribe las preguntas que se van a votar',
      listo: (proxima?.preguntas?.[0]?.count ?? 0) > 0,
      href: ruta,
      boton: 'Agregar',
    },
    { texto: 'Activa la asamblea', listo: proxima?.estado === 'activa', href: ruta, boton: 'Activar' },
    { texto: 'Abre la votación y envía el enlace', listo: false, href: ruta, boton: 'Abrir' },
  ]
  const siguiente = pasos.findIndex((p) => !p.listo)

  return (
    <section
      aria-labelledby="prepara-asamblea"
      className="rounded-3xl border border-slate-200 bg-white p-5 shadow-lg dark:border-white/10 dark:bg-slate-900/60 sm:p-8"
    >
      <h2 id="prepara-asamblea" className="text-xl font-bold text-slate-900 dark:text-white">
        Prepara tu asamblea
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {pasos.filter((p) => p.listo).length} de {pasos.length} pasos listos
      </p>
      <ol className="mt-4 space-y-2">
        {pasos.map((paso, i) => (
          <li
            key={paso.boton + i}
            aria-current={i === siguiente ? 'step' : undefined}
            className={`flex min-h-12 items-center gap-3 rounded-2xl px-3 py-2 ${i === siguiente ? 'bg-indigo-50 dark:bg-indigo-950/50' : ''}`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                paso.listo
                  ? 'bg-green-700 text-white'
                  : i === siguiente
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300'
              }`}
            >
              {paso.listo ? <Check className="h-4 w-4" aria-label="Listo" /> : i + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-sm wrap-break-word ${i === siguiente ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}
              >
                {paso.texto}
              </span>
              {paso.detalle && (
                <span className="block text-xs text-amber-800 dark:text-amber-300">{paso.detalle}</span>
              )}
            </span>
            {i === siguiente && (
              <Link
                href={paso.href}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-2xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                {paso.boton}
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
