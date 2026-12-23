'use client'

import { revisarApoderado } from '@/lib/apoderado'
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Clock, Loader2, Share2 } from 'lucide-react'
import { FirmaCanvas } from '@/components/poderes/FirmaCanvas'
import { useToast } from '@/components/providers/ToastProvider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MAX_INSTRUCCIONES, redactarPoder, trazoValido } from '@/lib/poder-digital'

interface Props {
  codigo: string
  identificador: string
  asamblea: { nombre: string; fecha: string; nombre_conjunto: string }
}

interface PoderOtorgado {
  id: string
  unidad_otorgante_id: string
  nombre_receptor: string | null
  estado: 'activo' | 'pendiente_verificacion'
  origen: string
}

const VACIO = {
  otorgante_nombre: '',
  otorgante_documento: '',
  apoderado_nombre: '',
  apoderado_documento: '',
  apoderado_contacto: '',
  instrucciones: '',
}

const claseEtiqueta = 'mb-1 block text-sm font-medium text-gray-800 dark:text-gray-200'
const claseTarjeta =
  'rounded-2xl border border-gray-200 bg-white p-4 shadow-xs sm:p-5 dark:border-gray-700 dark:bg-gray-800'

/** El propietario otorga su poder y lo firma en pantalla, sin imprimir ni escanear. */
export function PoderDigitalForm({ codigo, identificador, asamblea }: Props) {
  const toast = useToast()
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState('')
  const [unidades, setUnidades] = useState<Array<{ id: string; etiqueta: string }>>([])
  const [poderes, setPoderes] = useState<PoderOtorgado[]>([])
  const [elegidas, setElegidas] = useState<string[]>([])
  const [datos, setDatos] = useState(VACIO)
  const [paso, setPaso] = useState<'datos' | 'firma' | 'listo'>('datos')
  const [trazo, setTrazo] = useState('')
  const [codigoCorreo, setCodigoCorreo] = useState('')
  const [envio, setEnvio] = useState<{ codigo_id: string; destino: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const pedir = useCallback(
    async (accion: string, extra: Record<string, unknown> = {}) => {
      const res = await fetch('/api/poder-digital', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion, codigo, identificador, ...extra }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'No se pudo completar la solicitud')
      return json
    },
    [codigo, identificador]
  )

  const cargar = useCallback(async () => {
    try {
      const json = await pedir('listar')
      const conPoder = new Set((json.poderes as PoderOtorgado[]).map((p) => p.unidad_otorgante_id))
      setUnidades(json.unidades)
      setPoderes(json.poderes)
      setElegidas(json.unidades.map((u: { id: string }) => u.id).filter((id: string) => !conPoder.has(id)))
      setDatos((d) => ({ ...d, otorgante_nombre: d.otorgante_nombre || json.nombre }))
    } catch (e) {
      setErrorCarga(e instanceof Error ? e.message : 'No se pudieron cargar tus unidades')
    } finally {
      setCargando(false)
    }
  }, [pedir])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const cambiar =
    (campo: keyof typeof VACIO) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setDatos((d) => ({ ...d, [campo]: e.target.value }))

  const etiquetaDe = (id: string) => unidades.find((u) => u.id === id)?.etiqueta ?? ''
  const conPoder = new Set(poderes.map((p) => p.unidad_otorgante_id))
  const disponibles = unidades.filter((u) => !conPoder.has(u.id))

  const continuar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (elegidas.length === 0) return toast.error('Elige al menos una unidad.')
    const problema = revisarApoderado(datos.apoderado_contacto, identificador)
    if (problema) return toast.error(problema)
    setOcupado(true)
    try {
      const json = await pedir('enviar_codigo')
      setEnvio(json.enviado ? json : null)
      setCodigoCorreo('')
      setPaso('firma')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Intenta de nuevo')
    } finally {
      setOcupado(false)
    }
  }

  const firmar = async () => {
    setOcupado(true)
    try {
      await pedir('firmar', {
        ...datos,
        unidad_ids: elegidas,
        trazo,
        codigo_id: envio?.codigo_id,
        codigo_correo: codigoCorreo,
      })
      setPaso('listo')
      await cargar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo registrar el poder')
    } finally {
      setOcupado(false)
    }
  }

  const retirar = async (poder: PoderOtorgado) => {
    if (!window.confirm(`¿Retirar el poder de ${etiquetaDe(poder.unidad_otorgante_id)}?`)) return
    try {
      await pedir('retirar', { poder_id: poder.id })
      toast.success('Poder retirado')
      setPaso('datos')
      await cargar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo retirar')
    }
  }

  if (cargando) {
    return (
      <p className="flex items-center justify-center gap-2 py-10 text-sm text-gray-600 dark:text-gray-300">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando tus unidades…
      </p>
    )
  }
  if (errorCarga) return <p className={claseTarjeta}>{errorCarga}</p>

  const enlaceVotar = typeof window === 'undefined' ? '' : `${window.location.origin}/votar/${codigo}`
  const mensajeApoderado = `Hola, te di mi poder para la asamblea «${asamblea.nombre}» de ${asamblea.nombre_conjunto}. Cuando la administración lo apruebe, entra a ${enlaceVotar} con ${datos.apoderado_contacto} para votar por mí.`

  return (
    <div className="space-y-4">
      {paso === 'listo' && (
        <section className={`${claseTarjeta} text-center`} role="status">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" aria-hidden />
          <h2 className="mt-2 text-lg font-bold text-gray-900 dark:text-white">Poder firmado</h2>
          <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
            La administración lo revisará. {datos.apoderado_nombre} podrá votar por ti cuando lo apruebe.
          </p>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(mensajeApoderado)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            <Share2 className="h-4 w-4" aria-hidden />
            Avisarle por WhatsApp
          </a>
        </section>
      )}

      {poderes.length > 0 && (
        <section className={claseTarjeta}>
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">Poderes que ya diste</h2>
          <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">
            {poderes.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium wrap-break-word text-gray-900 dark:text-white">
                    {etiquetaDe(p.unidad_otorgante_id)} → {p.nombre_receptor || 'Apoderado'}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-400">
                    {p.estado === 'activo' ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> Aprobado
                      </>
                    ) : (
                      <>
                        <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden /> Por aprobar
                      </>
                    )}
                  </p>
                </div>
                {p.estado === 'pendiente_verificacion' && p.origen === 'firma_digital' && (
                  <Button type="button" variant="outline" size="sm" onClick={() => void retirar(p)}>
                    Retirar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {paso === 'datos' && disponibles.length > 0 && (
        <form onSubmit={continuar} className={`${claseTarjeta} space-y-4`}>
          <div>
            <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">Paso 1 de 2</p>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">¿Quién te representará?</h2>
          </div>

          {disponibles.length > 1 ? (
            <fieldset>
              <legend className={claseEtiqueta}>Unidades por las que das poder</legend>
              {disponibles.map((u) => (
                <label
                  key={u.id}
                  className="flex min-h-11 items-center gap-3 text-sm text-gray-900 dark:text-white"
                >
                  <input
                    type="checkbox"
                    className="h-5 w-5 rounded-sm"
                    checked={elegidas.includes(u.id)}
                    onChange={() =>
                      setElegidas((x) => (x.includes(u.id) ? x.filter((id) => id !== u.id) : [...x, u.id]))
                    }
                  />
                  {u.etiqueta}
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="text-sm text-gray-700 dark:text-gray-300">
              Unidad: <strong>{disponibles[0].etiqueta}</strong>
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pd-apoderado" className={claseEtiqueta}>
                Nombre completo del apoderado
              </label>
              <Input
                id="pd-apoderado"
                required
                minLength={5}
                autoComplete="off"
                value={datos.apoderado_nombre}
                onChange={cambiar('apoderado_nombre')}
              />
            </div>
            <div>
              <label htmlFor="pd-apoderado-doc" className={claseEtiqueta}>
                Su cédula
              </label>
              <Input
                id="pd-apoderado-doc"
                required
                minLength={5}
                inputMode="numeric"
                autoComplete="off"
                value={datos.apoderado_documento}
                onChange={cambiar('apoderado_documento')}
              />
            </div>
          </div>
          <div>
            <label htmlFor="pd-contacto" className={claseEtiqueta}>
              Su celular o correo
            </label>
            <Input
              id="pd-contacto"
              required
              autoComplete="off"
              autoCapitalize="off"
              value={datos.apoderado_contacto}
              onChange={cambiar('apoderado_contacto')}
              aria-describedby="pd-contacto-ayuda"
            />
            <p id="pd-contacto-ayuda" className="mt-1 text-xs text-gray-600 dark:text-gray-400">
              Con este dato entrará a votar por ti.
            </p>
          </div>

          <div className="grid gap-4 border-t border-gray-200 pt-4 sm:grid-cols-2 dark:border-gray-700">
            <div>
              <label htmlFor="pd-otorgante" className={claseEtiqueta}>
                Tu nombre completo
              </label>
              <Input
                id="pd-otorgante"
                required
                minLength={5}
                autoComplete="name"
                value={datos.otorgante_nombre}
                onChange={cambiar('otorgante_nombre')}
              />
            </div>
            <div>
              <label htmlFor="pd-otorgante-doc" className={claseEtiqueta}>
                Tu cédula
              </label>
              <Input
                id="pd-otorgante-doc"
                required
                minLength={5}
                inputMode="numeric"
                autoComplete="off"
                value={datos.otorgante_documento}
                onChange={cambiar('otorgante_documento')}
              />
            </div>
          </div>
          <div>
            <label htmlFor="pd-instrucciones" className={claseEtiqueta}>
              Instrucciones para votar (opcional)
            </label>
            <textarea
              id="pd-instrucciones"
              rows={2}
              maxLength={MAX_INSTRUCCIONES}
              value={datos.instrucciones}
              onChange={cambiar('instrucciones')}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            />
          </div>
          <Button type="submit" className="w-full" disabled={ocupado}>
            {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Continuar a la firma
          </Button>
        </form>
      )}

      {paso === 'firma' && (
        <section className={`${claseTarjeta} space-y-4`}>
          <div>
            <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">Paso 2 de 2</p>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">Lee y firma</h2>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm leading-relaxed whitespace-pre-line text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100">
            {redactarPoder({
              conjunto: asamblea.nombre_conjunto,
              asamblea: asamblea.nombre,
              fecha: asamblea.fecha,
              unidades: elegidas.map(etiquetaDe),
              otorgante: { nombre: datos.otorgante_nombre, documento: datos.otorgante_documento },
              apoderado: { nombre: datos.apoderado_nombre, documento: datos.apoderado_documento },
              instrucciones: datos.instrucciones,
            })}
          </div>
          <FirmaCanvas onCambio={setTrazo} />
          {envio ? (
            <div>
              <label htmlFor="pd-codigo" className={claseEtiqueta}>
                Código que enviamos a {envio.destino}
              </label>
              <Input
                id="pd-codigo"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={codigoCorreo}
                onChange={(e) => setCodigoCorreo(e.target.value.replace(/\D/g, ''))}
                className="text-center font-mono text-lg tracking-[0.4em]"
              />
            </div>
          ) : (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
              No pudimos enviarte un código de confirmación. Puedes firmar; la administración te contactará
              para confirmar que fuiste tú.
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => setPaso('datos')} disabled={ocupado}>
              Corregir datos
            </Button>
            <Button
              type="button"
              className="sm:flex-1"
              onClick={() => void firmar()}
              disabled={ocupado || !trazoValido(trazo) || (!!envio && codigoCorreo.length !== 6)}
            >
              {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Firmar y enviar poder
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
