'use client'

import { useEffect, useRef, useState } from 'react'
import { Eraser } from 'lucide-react'

export const ANCHO_FIRMA = 600
export const ALTO_FIRMA = 220

interface FirmaCanvasProps {
  /** Recibe el trazo como ruta SVG en un lienzo de 600 × 220, o vacío al borrar. */
  onCambio: (trazo: string) => void
}

/** Recuadro para firmar con el dedo, un lápiz o el mouse. */
export function FirmaCanvas({ onCambio }: FirmaCanvasProps) {
  const lienzoRef = useRef<SVGSVGElement>(null)
  const dibujandoRef = useRef(false)
  const trazoRef = useRef('')
  const [trazo, setTrazo] = useState('')

  // Safari en iPhone desplaza la página al firmar si no se cancela touchmove con passive: false.
  useEffect(() => {
    const lienzo = lienzoRef.current
    if (!lienzo) return
    const frenar = (e: TouchEvent) => e.preventDefault()
    lienzo.addEventListener('touchmove', frenar, { passive: false })
    return () => lienzo.removeEventListener('touchmove', frenar)
  }, [])

  const punto = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const limitar = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)))
    const x = limitar(((e.clientX - r.left) / r.width) * ANCHO_FIRMA, ANCHO_FIRMA)
    const y = limitar(((e.clientY - r.top) / r.height) * ALTO_FIRMA, ALTO_FIRMA)
    return `${x} ${y}`
  }

  const agregar = (segmento: string) => {
    trazoRef.current += segmento
    setTrazo(trazoRef.current)
  }

  const terminar = () => {
    if (!dibujandoRef.current) return
    dibujandoRef.current = false
    onCambio(trazoRef.current)
  }

  const borrar = () => {
    trazoRef.current = ''
    setTrazo('')
    onCambio('')
  }

  return (
    <div>
      <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-slate-400 bg-white">
        <svg
          ref={lienzoRef}
          viewBox={`0 0 ${ANCHO_FIRMA} ${ALTO_FIRMA}`}
          className="block w-full cursor-crosshair touch-none select-none"
          role="img"
          aria-label="Recuadro para firmar"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            dibujandoRef.current = true
            agregar(`M${punto(e)}`)
          }}
          onPointerMove={(e) => {
            if (dibujandoRef.current) agregar(`L${punto(e)}`)
          }}
          onPointerUp={terminar}
          onPointerCancel={terminar}
        >
          <line x1="40" y1="175" x2="560" y2="175" stroke="#cbd5e1" strokeWidth="2" />
          <path
            d={trazo}
            fill="none"
            stroke="#0f172a"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {!trazo && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-500">
            Firma aquí con el dedo
          </p>
        )}
      </div>
      {trazo && (
        <button
          type="button"
          onClick={borrar}
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-indigo-700 dark:text-indigo-300"
        >
          <Eraser className="h-4 w-4" aria-hidden />
          Borrar y firmar de nuevo
        </button>
      )}
    </div>
  )
}
