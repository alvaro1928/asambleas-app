import { cn } from '@/lib/utils'

export interface BarChartData {
  name: string
  fullName: string
  porcentaje: number
  /** Unidades que votaron esta opción (una fila de voto por unidad). */
  votosCantidad: number
  /** Suma del coeficiente de esas unidades (% del conjunto). */
  coeficienteSum?: number
  color: string
  aprueba: boolean
}

interface VotacionBarChartProps {
  data: BarChartData[]
  umbral: number
  tipoVotacion: string
  variant: 'panel' | 'proyector'
}

const formatoPorcentaje = (valor: number) =>
  `${valor.toLocaleString('es-CO', { maximumFractionDigits: 2 })}%`

/** Barras de resultados en HTML: se leen igual en cualquier navegador, celular o proyector. */
export default function VotacionBarChart({
  data,
  umbral,
  tipoVotacion,
  variant,
}: VotacionBarChartProps) {
  const proyector = variant === 'proyector'
  const base = tipoVotacion === 'nominal' ? 'unidades del conjunto' : 'coeficiente total del conjunto'
  const posicionUmbral = Math.min(100, Math.max(0, umbral))

  return (
    <div className={cn('w-full', proyector ? 'space-y-6' : 'space-y-4')}>
      <ul className={proyector ? 'space-y-6' : 'space-y-4'}>
        {data.map((opcion, i) => (
          <li key={opcion.name + i}>
            <div
              className={cn(
                'mb-1.5 flex items-baseline justify-between gap-3',
                proyector ? 'text-xl sm:text-3xl' : 'text-sm'
              )}
            >
              <span
                className={cn(
                  'min-w-0 wrap-break-word font-medium',
                  proyector ? 'text-slate-100' : 'text-gray-800 dark:text-slate-200'
                )}
              >
                {opcion.fullName}
              </span>
              <span
                className={cn(
                  'shrink-0 font-bold tabular-nums',
                  proyector ? 'text-white' : 'text-gray-900 dark:text-white'
                )}
              >
                {formatoPorcentaje(opcion.porcentaje)}
              </span>
            </div>
            <div
              className={cn(
                'relative w-full overflow-hidden rounded-full',
                proyector ? 'h-8 bg-white/10 sm:h-10' : 'h-4 bg-slate-200 dark:bg-white/10'
              )}
              aria-hidden
            >
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none"
                style={{
                  width: `${Math.min(100, Math.max(0, opcion.porcentaje))}%`,
                  backgroundColor: opcion.aprueba ? '#059669' : opcion.color,
                }}
              />
              <div
                className={cn(
                  'absolute inset-y-0 w-0.5',
                  proyector ? 'bg-amber-300' : 'bg-amber-600 dark:bg-amber-300'
                )}
                style={{ left: `${posicionUmbral}%` }}
              />
            </div>
            <p
              className={cn(
                'mt-1',
                proyector ? 'text-base text-slate-300 sm:text-lg' : 'text-xs text-gray-600 dark:text-slate-400'
              )}
            >
              {opcion.votosCantidad} {opcion.votosCantidad === 1 ? 'unidad' : 'unidades'}
              {opcion.aprueba && (
                <strong
                  className={proyector ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-400'}
                >
                  {' · '}Mayoría alcanzada
                </strong>
              )}
            </p>
          </li>
        ))}
      </ul>
      <p
        className={cn(
          'flex items-center gap-2',
          proyector ? 'text-base text-slate-300 sm:text-lg' : 'text-xs text-gray-600 dark:text-slate-400'
        )}
      >
        <span
          className={cn('h-4 w-0.5 shrink-0', proyector ? 'bg-amber-300' : 'bg-amber-600 dark:bg-amber-300')}
          aria-hidden
        />
        Mayoría necesaria: {formatoPorcentaje(umbral)} · porcentajes sobre {base}
      </p>
    </div>
  )
}
