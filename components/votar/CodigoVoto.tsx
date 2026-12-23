'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Loader2, MailCheck } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const ESPERA_REENVIO = 45

interface CodigoVotoProps {
  codigo: string
  identificador: string
  /** El pase ya quedó en el navegador: la página puede continuar donde iba. */
  onConfirmado: () => Promise<void> | void
  onCambiarDato: () => void
}

/** Pide el código que llega al correo registrado. Solo aparece en asambleas que lo exigen. */
export function CodigoVoto({ codigo, identificador, onConfirmado, onCambiarDato }: CodigoVotoProps) {
  const [destino, setDestino] = useState('')
  const [numero, setNumero] = useState('')
  const [error, setError] = useState('')
  const [sinCorreo, setSinCorreo] = useState(false)
  const [ocupado, setOcupado] = useState<'enviando' | 'confirmando' | null>('enviando')
  const [espera, setEspera] = useState(0)
  const enviadoRef = useRef(false)

  const llamar = useCallback(
    async (datos: object) => {
      const res = await fetch('/api/votar/codigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo, identificador, ...datos }),
      })
      return { ok: res.ok, data: await res.json().catch(() => ({})) }
    },
    [codigo, identificador]
  )

  const enviar = useCallback(async () => {
    setOcupado('enviando')
    setError('')
    try {
      const { ok, data } = await llamar({ accion: 'enviar' })
      if (data.destino) setDestino(data.destino)
      setSinCorreo(data.code === 'SIN_CORREO')
      if (ok) setEspera(ESPERA_REENVIO)
      else setError(data.error ?? 'No pudimos enviar el código')
    } catch {
      setError('Sin conexión. Revisa tu internet e intenta de nuevo.')
    } finally {
      setOcupado(null)
    }
  }, [llamar])

  useEffect(() => {
    if (enviadoRef.current) return
    enviadoRef.current = true
    void enviar()
  }, [enviar])

  useEffect(() => {
    if (espera <= 0) return
    const t = setTimeout(() => setEspera((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [espera])

  const confirmar = async () => {
    setOcupado('confirmando')
    setError('')
    try {
      const { ok, data } = await llamar({ accion: 'confirmar', numero })
      if (ok) await onConfirmado()
      else {
        setNumero('')
        setError(data.error ?? 'No pudimos confirmar el código')
      }
    } catch {
      setError('Sin conexión. Revisa tu internet e intenta de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="text-center">
        <MailCheck className="mx-auto h-12 w-12 text-primary dark:text-indigo-400" aria-hidden />
        <h1 className="mt-3 text-2xl font-bold text-gray-900 dark:text-white">Confirma que eres tú</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300" aria-live="polite">
          {destino ? (
            <>
              Escribe el código de 6 dígitos que enviamos a <strong className="break-all">{destino}</strong>.
              Si no lo ves, revisa el correo no deseado.
            </>
          ) : ocupado === 'enviando' ? (
            'Enviando un código a tu correo registrado…'
          ) : (
            'Esta asamblea pide un código para proteger tu voto.'
          )}
        </p>
      </div>

      {error && (
        <Alert className="border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20">
          <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
          <AlertDescription className="text-red-800 dark:text-red-200">{error}</AlertDescription>
        </Alert>
      )}

      {destino && (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (numero.length === 6 && !ocupado) void confirmar()
          }}
        >
          <div>
            <label
              htmlFor="codigo-voto"
              className="mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-300"
            >
              Código
            </label>
            <Input
              id="codigo-voto"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={numero}
              onChange={(e) => setNumero(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="h-14 w-full text-center font-mono text-2xl tracking-[0.4em]"
            />
          </div>
          <Button
            type="submit"
            disabled={numero.length !== 6 || ocupado !== null}
            className="min-h-12 w-full bg-indigo-600 text-white hover:bg-indigo-700"
          >
            {ocupado === 'confirmando' && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            Confirmar y entrar
          </Button>
        </form>
      )}

      <div className="flex flex-col gap-2">
        {!sinCorreo && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full"
            disabled={ocupado !== null || espera > 0}
            onClick={() => void enviar()}
          >
            {espera > 0 ? `Enviar otro código en ${espera} s` : 'Enviar otro código'}
          </Button>
        )}
        <Button type="button" variant="ghost" className="min-h-11 w-full" onClick={onCambiarDato}>
          Entrar con otro dato
        </Button>
      </div>
    </div>
  )
}
