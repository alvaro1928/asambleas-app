'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { Shield, Save, Loader2, ArrowLeft, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/providers/ToastProvider'
import { PRECIO_PLAN_ANUAL_COP, pesos } from '@/lib/plan-anual'

export default function SuperAdminAjustesPage() {
  const router = useRouter()
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [tituloLanding, setTituloLanding] = useState('')
  const [subtituloLanding, setSubtituloLanding] = useState('')
  const [colorPrincipalHex, setColorPrincipalHex] = useState('#4f46e5')
  const [whatsappNumber, setWhatsappNumber] = useState('')
  const [precioPorTokenCop, setPrecioPorTokenCop] = useState<number | ''>(10000)
  const [bonoBienvenidaTokens, setBonoBienvenidaTokens] = useState<number | ''>(50)
  const [ctaWhatsappText, setCtaWhatsappText] = useState('Contactanos')
  const [actaBlockchainOtsEnabled, setActaBlockchainOtsEnabled] = useState(false)
  const [ventanaGraciaActivacionDias, setVentanaGraciaActivacionDias] = useState(5)
  const [cobroPlanAnual, setCobroPlanAnual] = useState(false)
  const [precioPlanAnual, setPrecioPlanAnual] = useState<number | ''>(PRECIO_PLAN_ANUAL_COP)
  const [savingPlan, setSavingPlan] = useState(false)
  const [savingBlockchain, setSavingBlockchain] = useState(false)
  const [savingSmtp, setSavingSmtp] = useState(false)
  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState<number | ''>(465)
  const [smtpSecure, setSmtpSecure] = useState(true)
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpPass, setSmtpPass] = useState('')
  const [smtpFromAddress, setSmtpFromAddress] = useState('')

  useEffect(() => {
    const load = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!session?.user?.email) {
        router.replace('/login?redirect=/super-admin/ajustes')
        return
      }
      const res = await fetch('/api/super-admin/configuracion-landing', { credentials: 'include' })
      if (!res.ok) {
        toast.error('Error al cargar configuración')
        setLoading(false)
        return
      }
      const data = await res.json()
      setTituloLanding(data.titulo ?? '')
      setSubtituloLanding(data.subtitulo ?? '')
      setColorPrincipalHex(
        data.color_principal_hex && /^#[0-9A-Fa-f]{6}$/.test(data.color_principal_hex)
          ? data.color_principal_hex
          : '#4f46e5'
      )
      setWhatsappNumber(data.whatsapp_number ?? '')
      if (data.precio_por_token_cop != null) setPrecioPorTokenCop(data.precio_por_token_cop)
      if (data.bono_bienvenida_tokens != null) setBonoBienvenidaTokens(data.bono_bienvenida_tokens)
      setCtaWhatsappText(data.cta_whatsapp_text?.trim() || 'Contactanos')
      setActaBlockchainOtsEnabled(data.acta_blockchain_ots_enabled === true)
      if (data.ventana_gracia_activacion_dias != null) {
        const d = Number(data.ventana_gracia_activacion_dias)
        if (Number.isFinite(d) && d >= 1 && d <= 90) setVentanaGraciaActivacionDias(Math.floor(d))
      }
      setCobroPlanAnual(data.cobro_plan_anual === true)
      setPrecioPlanAnual(data.precio_plan_anual_cop ?? PRECIO_PLAN_ANUAL_COP)
      const smtpRes = await fetch('/api/super-admin/configuracion-smtp', { credentials: 'include' })
      if (smtpRes.ok) {
        const smtpData = await smtpRes.json()
        setSmtpHost(smtpData.host ?? '')
        setSmtpPort(smtpData.port != null ? smtpData.port : 465)
        setSmtpSecure(smtpData.secure !== false)
        setSmtpUser(smtpData.user ?? '')
        setSmtpPass(smtpData.pass ?? '')
        setSmtpFromAddress(smtpData.from_address ?? '')
      }
      setLoading(false)
    }
    load()
  }, [router, toast])

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/super-admin/configuracion-landing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          titulo: tituloLanding.trim(),
          subtitulo: subtituloLanding.trim(),
          color_principal_hex: /^#[0-9A-Fa-f]{6}$/.test(colorPrincipalHex) ? colorPrincipalHex : '#4f46e5',
          whatsapp_number: whatsappNumber.trim() || null,
          precio_por_token_cop:
            typeof precioPorTokenCop === 'number'
              ? precioPorTokenCop
              : typeof precioPorTokenCop === 'string' && precioPorTokenCop !== ''
                ? parseInt(precioPorTokenCop, 10)
                : null,
          bono_bienvenida_tokens:
            typeof bonoBienvenidaTokens === 'number'
              ? bonoBienvenidaTokens
              : typeof bonoBienvenidaTokens === 'string' && bonoBienvenidaTokens !== ''
                ? parseInt(bonoBienvenidaTokens, 10)
                : null,
          cta_whatsapp_text: ctaWhatsappText.trim() || 'Contactanos',
          acta_blockchain_ots_enabled: actaBlockchainOtsEnabled,
          ventana_gracia_activacion_dias:
            typeof ventanaGraciaActivacionDias === 'number' &&
            ventanaGraciaActivacionDias >= 1 &&
            ventanaGraciaActivacionDias <= 90
              ? ventanaGraciaActivacionDias
              : 5,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        toast.error(err.error || 'Error al guardar')
        return
      }
      toast.success(
        'Ajustes guardados. La landing mostrará el nuevo precio y el color principal al recargar la página.'
      )
    } catch (e) {
      console.error(e)
      toast.error('Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  const guardarPlan = async (cambios: { cobro_plan_anual?: boolean; precio_plan_anual_cop?: number }) => {
    setSavingPlan(true)
    try {
      const res = await fetch('/api/super-admin/configuracion-landing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(cambios),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'Error al guardar')
        return
      }
      setCobroPlanAnual(data.cobro_plan_anual === true)
      setPrecioPlanAnual(Number(data.precio_plan_anual_cop))
      toast.success(
        cambios.cobro_plan_anual === undefined
          ? 'Precio del plan guardado.'
          : cambios.cobro_plan_anual
            ? 'Plan anual activado.'
            : 'Plan anual apagado. El cobro vuelve a ser por tokens.'
      )
    } catch {
      toast.error('Error al guardar')
    } finally {
      setSavingPlan(false)
    }
  }

  const handleTogglePlan = () => {
    const mensaje = cobroPlanAnual
      ? '¿Volver al cobro por tokens?\n\nLos planes ya pagados se conservan.'
      : `¿Activar el plan anual a ${pesos(Number(precioPlanAnual) || PRECIO_PLAN_ANUAL_COP)}?\n\n• Los conjuntos sin plan no podrán activar asambleas nuevas.\n• Las que están en curso terminan normalmente.\n• Se deja de descontar tokens por votante.\n\nPuedes volver atrás cuando quieras.`
    if (window.confirm(mensaje))
      guardarPlan({
        cobro_plan_anual: !cobroPlanAnual,
        precio_plan_anual_cop: Number(precioPlanAnual) || PRECIO_PLAN_ANUAL_COP,
      })
  }

  /** Guarda solo la certificación blockchain (al activar/desactivar el switch). */
  const handleToggleBlockchain = async () => {
    const newValue = !actaBlockchainOtsEnabled
    setActaBlockchainOtsEnabled(newValue)
    setSavingBlockchain(true)
    try {
      const res = await fetch('/api/super-admin/configuracion-landing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ acta_blockchain_ots_enabled: newValue }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        toast.error(err.error || 'Error al guardar')
        setActaBlockchainOtsEnabled(!newValue)
        return
      }
      toast.success(newValue ? 'Certificación blockchain activada.' : 'Certificación blockchain desactivada.')
    } catch (e) {
      console.error(e)
      toast.error('Error al guardar')
      setActaBlockchainOtsEnabled(!newValue)
    } finally {
      setSavingBlockchain(false)
    }
  }

  const handleSaveSmtp = async () => {
    setSavingSmtp(true)
    try {
      const res = await fetch('/api/super-admin/configuracion-smtp', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          host: smtpHost.trim() || null,
          port:
            typeof smtpPort === 'number' ? smtpPort : smtpPort !== '' ? parseInt(String(smtpPort), 10) : 465,
          secure: smtpSecure,
          user: smtpUser.trim() || null,
          pass: smtpPass.trim() || null,
          from_address: smtpFromAddress.trim() || null,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        toast.error(err.error || 'Error al guardar SMTP')
        return
      }
      toast.success('Configuración SMTP guardada. El envío de enlace de votación usará estos datos.')
    } catch (e) {
      console.error(e)
      toast.error('Error al guardar SMTP')
    } finally {
      setSavingSmtp(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-indigo-600 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400">Cargando ajustes...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/super-admin"
              className="-m-2 p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="w-6 h-6" />
            </Link>
            <Shield className="w-8 h-8 text-amber-500" />
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">Ajustes globales</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Landing, color principal y configuración de negocio
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="p-6 space-y-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Título landing (hero)
              </label>
              <input
                type="text"
                value={tituloLanding}
                onChange={(e) => setTituloLanding(e.target.value)}
                placeholder="Ej. Asambleas digitales para propiedad horizontal"
                className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Subtítulo landing (hero)
              </label>
              <textarea
                value={subtituloLanding}
                onChange={(e) => setSubtituloLanding(e.target.value)}
                placeholder="Ej. Votaciones en tiempo real, actas y auditoría..."
                rows={3}
                className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Color principal (hex)
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={colorPrincipalHex}
                  onChange={(e) => setColorPrincipalHex(e.target.value)}
                  className="w-12 h-12 rounded-3xl border border-gray-300 dark:border-gray-600 cursor-pointer"
                />
                <input
                  type="text"
                  value={colorPrincipalHex}
                  onChange={(e) => setColorPrincipalHex(e.target.value)}
                  placeholder="#4f46e5"
                  className="w-32 rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 font-mono text-gray-900 dark:text-white"
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Se aplica como variable CSS --color-primary en la app (landing, botones, acentos).
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                WhatsApp de contacto (opcional)
              </label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="Ej. 573001234567"
                className="w-full max-w-xs rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Los créditos se venden en la app; este botón es para contacto general.
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Texto del botón WhatsApp/Contacto
              </label>
              <input
                type="text"
                value={ctaWhatsappText}
                onChange={(e) => setCtaWhatsappText(e.target.value)}
                placeholder="Contactanos"
                className="w-full max-w-xs rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Ej. Contactanos. Vacío = &quot;Contactanos&quot;
              </p>
            </div>
            <hr className="border-gray-200 dark:border-gray-700" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Configuración de Negocio</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Precio por token (crédito) y bono de bienvenida. La landing y el dashboard muestran estos
              valores.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Precio por token (crédito) (COP)
                </label>
                <input
                  type="number"
                  min={0}
                  value={precioPorTokenCop}
                  onChange={(e) =>
                    setPrecioPorTokenCop(e.target.value === '' ? '' : parseInt(e.target.value, 10) || 0)
                  }
                  placeholder="10000"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Precio mostrado al comprar créditos (tokens/créditos).
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Bono de bienvenida (tokens/créditos)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bonoBienvenidaTokens}
                  onChange={(e) =>
                    setBonoBienvenidaTokens(e.target.value === '' ? '' : parseInt(e.target.value, 10) || 0)
                  }
                  placeholder="50"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Tokens (créditos) gratuitos que recibe cada nuevo gestor.
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Días de ventana de gracia (tras activar asamblea)
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={ventanaGraciaActivacionDias}
                  onChange={(e) =>
                    setVentanaGraciaActivacionDias(
                      e.target.value === '' ? 5 : Math.min(90, Math.max(1, parseInt(e.target.value, 10) || 5))
                    )
                  }
                  className="w-full max-w-xs rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Por defecto 5 días. Mientras dure, el gestor puede editar preguntas y unidades; al vencer el
                  plazo la estructura se congela o al pulsar &quot;Finalizar Asamblea&quot;. Valor entre 1 y
                  90.
                </p>
              </div>
            </div>
            <Button onClick={handleSave} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar ajustes
            </Button>

            <hr className="border-gray-200 dark:border-gray-700" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Plan anual por conjunto</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Un pago al año en lugar de tokens por votante. Los envíos masivos de WhatsApp siguen usando
              tokens. Puedes dar años de cortesía en Conjuntos.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div>
                <label
                  htmlFor="precio-plan"
                  className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Precio anual (COP)
                </label>
                <input
                  id="precio-plan"
                  type="number"
                  inputMode="numeric"
                  min={1000}
                  step={1000}
                  value={precioPlanAnual}
                  onChange={(e) => setPrecioPlanAnual(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
              </div>
              <Button
                variant="outline"
                disabled={savingPlan || precioPlanAnual === ''}
                onClick={() => guardarPlan({ precio_plan_anual_cop: Number(precioPlanAnual) })}
              >
                Guardar precio
              </Button>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-gray-200 dark:border-gray-600 p-4 bg-gray-50 dark:bg-gray-800/50">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">Cobrar con plan anual</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {cobroPlanAnual
                    ? 'Encendido: activar una asamblea exige plan vigente.'
                    : 'Apagado: el cobro es por tokens, como siempre.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={cobroPlanAnual}
                aria-label="Cobrar con plan anual"
                disabled={savingPlan}
                onClick={handleTogglePlan}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${cobroPlanAnual ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-gray-600'}`}
              >
                <span
                  className={`pointer-events-none block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition-transform ${cobroPlanAnual ? 'translate-x-6' : 'translate-x-1'}`}
                />
              </button>
            </div>

            <hr className="border-gray-200 dark:border-gray-700" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Shield className="w-5 h-5 text-emerald-600" />
              Certificación blockchain del acta
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Si está activado, cada vez que se <strong>cierre una asamblea</strong> (botón &quot;Finalizar
              Asamblea&quot; o cierre automático al vencer la ventana de gracia configurada arriba), el acta
              se sellará automáticamente en la blockchain de Bitcoin mediante OpenTimestamps. La prueba .ots
              se guarda en la asamblea; los gestores pueden descargarla desde la página del acta y verificar
              en opentimestamps.org. Es gratuito y tecnología abierta.
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Los usuarios no ven esta opción: solo deben cerrar la asamblea para que el acta quede definitiva
              y certificada (si está activada aquí).
            </p>
            <div className="flex items-center justify-between rounded-2xl border border-gray-200 dark:border-gray-600 p-4 bg-gray-50 dark:bg-gray-800/50 mt-3">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  Certificación blockchain (OpenTimestamps)
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {actaBlockchainOtsEnabled
                    ? 'Activa: al finalizar una asamblea se generará el certificado .ots.'
                    : 'Desactivada: no se generará el certificado .ots al finalizar.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={actaBlockchainOtsEnabled}
                disabled={savingBlockchain}
                onClick={handleToggleBlockchain}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-hidden focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${actaBlockchainOtsEnabled ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-gray-600'}`}
              >
                <span
                  className={`pointer-events-none block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition-transform ${actaBlockchainOtsEnabled ? 'translate-x-6' : 'translate-x-1'}`}
                />
              </button>
            </div>
            {savingBlockchain && (
              <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" />
                Guardando…
              </p>
            )}

            <hr className="border-gray-200 dark:border-gray-700" />
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Mail className="w-5 h-5 text-indigo-600" />
              Correo (SMTP)
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Para que el botón &quot;Enviar enlace por correo&quot; funcione desde el servidor. Si lo
              configuras aquí tiene prioridad sobre las variables de entorno (Resend o SMTP en .env).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Servidor (host)
                </label>
                <input
                  type="text"
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtp.hostinger.com"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Puerto
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={smtpPort}
                  onChange={(e) =>
                    setSmtpPort(e.target.value === '' ? '' : parseInt(e.target.value, 10) || 465)
                  }
                  placeholder="465"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">465 (SSL) o 587 (TLS)</p>
              </div>
              <div className="flex items-center gap-2 pt-8">
                <input
                  type="checkbox"
                  id="smtpSecure"
                  checked={smtpSecure}
                  onChange={(e) => setSmtpSecure(e.target.checked)}
                  className="rounded-sm border-gray-300 dark:border-gray-600"
                />
                <label htmlFor="smtpSecure" className="text-sm text-gray-700 dark:text-gray-300">
                  Conexión segura (SSL)
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Usuario / correo
                </label>
                <input
                  type="text"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="contactanos@epbco.cloud"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Contraseña
                </label>
                <input
                  type="password"
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder="Contraseña del correo"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                  autoComplete="off"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  La misma que usas en el cliente de correo (ej. Hostinger).
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Remitente (From)
                </label>
                <input
                  type="text"
                  value={smtpFromAddress}
                  onChange={(e) => setSmtpFromAddress(e.target.value)}
                  placeholder="Votaciones &lt;contactanos@epbco.cloud&gt;"
                  className="w-full rounded-3xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-white"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Nombre y correo que verá el destinatario. Opcional; si está vacío se usa el usuario.
                </p>
              </div>
            </div>
            <Button onClick={handleSaveSmtp} disabled={savingSmtp} variant="outline" className="gap-2">
              {savingSmtp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Guardar configuración SMTP
            </Button>
          </div>
        </div>
      </main>
    </div>
  )
}
