'use client'

import { Play, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface PreguntaBarra {
  id: string
  texto_pregunta: string
  estado: 'pendiente' | 'abierta' | 'cerrada'
}

interface BarraPreguntaProps {
  /** En el orden en que se votan. */
  preguntas: PreguntaBarra[]
  quorumPct: number | null
  onAbrir: (id: string) => void
  onCerrar: (id: string) => void
}

/** Celular: lo que se usa en plena asamblea (quórum y abrir o cerrar la pregunta) siempre a la mano. */
export function BarraPregunta({ preguntas, quorumPct, onAbrir, onCerrar }: BarraPreguntaProps) {
  const abierta = preguntas.find((p) => p.estado === 'abierta')
  const siguiente = preguntas.find((p) => p.estado === 'pendiente')
  const actual = abierta ?? siguiente
  if (!actual) return null
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm dark:border-gray-700 dark:bg-gray-900/95 lg:hidden">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
            {abierta ? 'Votando ahora' : 'Siguiente pregunta'}
            {quorumPct !== null && ` · Quórum ${quorumPct.toFixed(1)}%`}
          </p>
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
            {actual.texto_pregunta}
          </p>
        </div>
        {abierta ? (
          <Button
            type="button"
            onClick={() => onCerrar(abierta.id)}
            className="min-h-11 shrink-0 bg-blue-600 text-white hover:bg-blue-700"
          >
            <X className="mr-1 h-4 w-4" aria-hidden />
            Cerrar
          </Button>
        ) : (
          <Button
            type="button"
            onClick={() => onAbrir(actual.id)}
            className="min-h-11 shrink-0 bg-green-600 text-white hover:bg-green-700"
          >
            <Play className="mr-1 h-4 w-4" aria-hidden />
            Abrir
          </Button>
        )}
      </div>
    </div>
  )
}
