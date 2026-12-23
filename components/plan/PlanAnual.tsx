'use client'

import { useState } from 'react'
import { CalendarCheck, Check, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/providers/ToastProvider'
import {
  DIAS_AVISO_VENCIMIENTO,
  diasRestantes,
  fechaPlan,
  pagarPlanAnual,
  pesos,
  type EstadoPlanAnual,
} from '@/lib/plan-anual'
import { cn } from '@/lib/utils'

/** Estado del plan en una línea. Reemplaza al saldo de tokens cuando el cobro es anual. */
export function PlanBadge({ plan, className }: { plan: EstadoPlanAnual; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold',
        plan.activo
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
        className
      )}
    >
      <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden />
      {plan.activo && plan.vence ? `Plan activo hasta el ${fechaPlan(plan.vence)}` : 'Sin plan activo'}
    </span>
  )
}

const INCLUYE = [
  'Asambleas y preguntas sin límite durante 12 meses',
  'Todas las unidades del conjunto, sin costo por votante',
  'Poderes digitales, quórum en vivo y acta',
]

interface PlanAnualCardProps {
  plan: EstadoPlanAnual
  userId: string | undefined
  conjuntoId: string
}

/** Invita a pagar o renovar. No se muestra mientras falte más de un mes para el vencimiento. */
export function PlanAnualCard({ plan, userId, conjuntoId }: PlanAnualCardProps) {
  const toast = useToast()
  const [pagando, setPagando] = useState(false)
  const dias = diasRestantes(plan)
  if (dias !== null && dias > DIAS_AVISO_VENCIMIENTO) return null

  const titulo =
    dias !== null
      ? `Tu plan vence en ${dias} ${dias === 1 ? 'día' : 'días'}`
      : plan.vence
        ? `Tu plan venció el ${fechaPlan(plan.vence)}`
        : 'Activa el plan anual de tu conjunto'
  const detalle =
    dias !== null
      ? 'Si renuevas hoy no pierdes días: el año nuevo empieza cuando termina el actual.'
      : 'Lo necesitas para activar asambleas. Sin plan puedes prepararlas con sus preguntas, usar las de prueba y consultar tus actas.'

  const pagar = async () => {
    if (!userId) return
    setPagando(true)
    try {
      await pagarPlanAnual(userId, conjuntoId)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo generar el enlace de pago')
      setPagando(false)
    }
  }

  return (
    <section className="rounded-3xl border border-indigo-200 bg-white p-6 shadow-lg dark:border-indigo-800 dark:bg-slate-900/60 sm:p-8">
      <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{titulo}</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{detalle}</p>
          <ul className="mt-4 space-y-2 text-sm text-slate-700 dark:text-slate-200">
            {INCLUYE.map((t) => (
              <li key={t} className="flex gap-2">
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="shrink-0 md:text-right">
          <p className="text-3xl font-bold text-slate-900 dark:text-white">{pesos(plan.precio_cop)}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">por conjunto, un pago al año</p>
          <Button
            type="button"
            onClick={pagar}
            disabled={pagando || !userId}
            className="mt-4 min-h-11 w-full bg-indigo-600 px-6 text-white hover:bg-indigo-700"
          >
            {pagando && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {dias !== null || plan.vence ? 'Renovar plan' : 'Pagar plan anual'}
          </Button>
        </div>
      </div>
    </section>
  )
}
