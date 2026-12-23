'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams, useParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  ArrowLeft,
  Plus,
  Edit,
  Trash2,
  Calendar,
  FileText,
  CheckCircle2,
  Clock,
  Play,
  Save,
  X,
  AlertTriangle,
  Users,
  Unlock,
  Lock,
  Copy,
  Share2,
  QrCode,
  Link as LinkIcon,
  UserPlus,
  Building2,
  HelpCircle,
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  Mail,
  UserCheck,
  ShieldCheck,
  ShieldAlert,
  Link2,
  Link2Off,
  RefreshCw,
  Vote,
  Search,
  Settings2,
  Info,
  ListOrdered,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { BarraPregunta } from '@/components/asamblea/BarraPregunta'
import { sumaCoeficientesValida } from '@/lib/coeficientes'
import { cierreAutomatico } from '@/lib/plazo-asamblea'
import { getEffectivePlanLimits, getLimitesPlanAnual } from '@/lib/plan-limits'
import { OpcionCodigoVoto } from '@/components/votar/OpcionCodigoVoto'
import { PlanAnualCard, PlanBadge } from '@/components/plan/PlanAnual'
import type { EstadoPlanAnual } from '@/lib/plan-anual'
import { useToast } from '@/components/providers/ToastProvider'
import { Breadcrumbs } from '@/components/ui/Breadcrumbs'
import { buildPublicAsistirUrl, buildPublicVotarUrl } from '@/lib/publicVotarUrl'
import { matchesUnidadBusquedaCompleta } from '@/lib/matchUnidadSearch'
import { evaluarAprobacion } from '@/lib/resultado-votacion'
import { shouldUseDemoUnits } from '@/lib/demo-sandbox'

/** URL canónica del sitio para enlaces de votación (WhatsApp, correo, copiar). Ver https://www.asamblea.online */
const SITE_URL =
  typeof process !== 'undefined' && process.env.NEXT_PUBLIC_SITE_URL
    ? process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '')
    : 'https://www.asamblea.online'
import { StickyBanner } from '@/components/StickyBanner'
import { GuiaTokensModal } from '@/components/GuiaTokensModal'
import { WhatsAppGlyph } from '@/components/icons/WhatsAppGlyph'
import { ModalRegistroAsistencia } from '@/components/ModalRegistroAsistencia'
import { AdminThemeToggle } from '@/components/AdminThemeToggle'

/** Confirmación al activar acceso público (cobro por sesión: lib/legal-docs, supabase/historico/SESION-Y-TOKENS-CONSENTIMIENTO.sql). */
function mensajeConfirmacionActivarVotacionPublica(
  isDemo: boolean,
  sessionSeq: number,
  cobroAnual: boolean
): string {
  const base = cobroAnual
    ? ''
    : isDemo
      ? 'En esta asamblea de demostración no se descuentan créditos por aceptación del tratamiento de datos.\n\n'
      : 'El saldo no se descuenta solo por activar el acceso. Los créditos se consumen cuando un copropietario acepta el tratamiento de datos al conectarse: las primeras 5 unidades distintas no generan cobro; a partir de la 6.ª unidad nueva en la sesión, 1 crédito por unidad. La misma unidad no paga dos veces en la misma sesión aunque use varios dispositivos.\n\n'
  const reapertura =
    sessionSeq > 1
      ? 'Tras haber cerrado el acceso antes, el número de sesión ya cambió: esta es una nueva ronda de privacidad y los votantes deberán aceptar el tratamiento de datos de nuevo al entrar.\n\n'
      : ''
  return (
    base +
    reapertura +
    'Se generará o mantendrá el código y el enlace para compartir. Los votantes podrán identificarse, aceptar privacidad y votar cuando haya preguntas abiertas.\n\n¿Activar la votación pública?'
  )
}

interface Asamblea {
  id: string
  nombre: string
  organization_id?: string
  descripcion?: string
  fecha: string
  estado: 'borrador' | 'activa' | 'finalizada'
  codigo_acceso?: string
  url_publica?: string
  acceso_publico?: boolean
  requiere_codigo_voto?: boolean
  /** Marca asamblea “habilitada” en flujos legacy; el cobro por unidades va por tratamiento de datos en sesión (ver RPC), no por activar acceso solo */
  pago_realizado?: boolean
  /** Asamblea de simulación: no consume créditos; reversible y reiniciable */
  is_demo?: boolean
  /** Solo sandbox: true = usar unidades reales del conjunto; false = usar 10 unidades demo */
  sandbox_usar_unidades_reales?: boolean
  /** Timestamp de activación; ventana de gracia (días) configurable en Super Admin */
  activated_at?: string | null
  /** Cuando true, aparece popup de verificación en la página de votación */
  verificacion_asistencia_activa?: boolean
  /** Cronómetro transversal de participación (indicador). */
  participacion_timer_enabled?: boolean | null
  /** Default del cronómetro (minutos) cuando está inactivo. */
  participacion_timer_default_minutes?: number | null
  /** Si hay pregunta abierta, verificación asociada a esa pregunta; si no, null (general) */
  verificacion_pregunta_id?: string | null
  /** Token para enlace de asistente delegado (generar/revocar en Acceso Público) */
  token_delegado?: string | null
  /** Modo de sesión en /votar: inactive | verification | voting */
  session_mode?: 'inactive' | 'verification' | 'voting'
  /** Secuencia de sesión (incrementa al cerrar sesión o desactivar acceso público) */
  session_seq?: number
  /** Punto del orden del día en curso (mesa / UI pública) */
  punto_orden_dia_actual_id?: string | null
}

interface PuntoOrdenDia {
  id: string
  asamblea_id: string
  orden: number
  titulo: string
  descripcion: string | null
}

interface Pregunta {
  id: string
  orden: number
  texto_pregunta: string
  descripcion?: string
  tipo_votacion: 'coeficiente' | 'nominal'
  estado: 'pendiente' | 'abierta' | 'cerrada'
  umbral_aprobacion?: number | null
  is_archived?: boolean
  punto_orden_dia_id?: string | null
}

interface OpcionPregunta {
  id?: string
  texto_opcion: string
  orden: number
  color: string
}

interface EstadisticaOpcion {
  opcion_id: string
  texto_opcion: string
  color: string
  votos_count: number
  votos_coeficiente: number
  porcentaje_nominal: number
  porcentaje_coeficiente: number
}

/** Totales de la pregunta (RPC `calcular_estadisticas_pregunta`, primera fila). */
interface EstadisticasPreguntaMeta {
  total_votos: number
  total_coeficiente: number
  coeficiente_total_conjunto: number
  porcentaje_participacion: number
}

interface QuorumData {
  total_unidades: number
  unidades_votantes: number
  unidades_pendientes: number
  coeficiente_total: number
  coeficiente_votante: number
  coeficiente_pendiente: number
  porcentaje_participacion_nominal: number
  porcentaje_participacion_coeficiente: number
  quorum_alcanzado: boolean
}

interface QuorumPresenceData {
  totalUnidades: number
  totalParticipantes: number
  participantesActivos: number
  participantesDelegadosActivos: number
  activeCoefficientTotal: string
  delegatedCoefficientTotal: string
  totalRepresentedCoefficient: string
  totalAssemblyCoefficient: string
  quorumPercentage: string
  quorumMet: boolean
}

export default function AsambleaDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const searchParams = useSearchParams()
  const toast = useToast()
  const [asamblea, setAsamblea] = useState<Asamblea | null>(null)
  const [preguntas, setPreguntas] = useState<Pregunta[]>([])
  /** Evita closure obsoleto en el polling de 5s cuando cambia el estado de una pregunta sin cambiar la cantidad. */
  const preguntasRef = useRef<Pregunta[]>([])
  preguntasRef.current = preguntas
  const [loading, setLoading] = useState(true)
  const [successMessage, setSuccessMessage] = useState('')

  // Dialog de nueva pregunta
  const [showNewPregunta, setShowNewPregunta] = useState(false)
  const [savingPregunta, setSavingPregunta] = useState(false)
  const [newPregunta, setNewPregunta] = useState({
    texto_pregunta: '',
    descripcion: '',
    tipo_votacion: 'coeficiente' as 'coeficiente' | 'nominal',
    umbral_aprobacion: null as number | null,
    punto_orden_dia_id: null as string | null,
  })
  const [opciones, setOpciones] = useState<OpcionPregunta[]>([
    { texto_opcion: 'A favor', orden: 1, color: '#10b981' },
    { texto_opcion: 'En contra', orden: 2, color: '#ef4444' },
    { texto_opcion: 'Me abstengo', orden: 3, color: '#6b7280' },
  ])
  const [opcionesPreguntas, setOpcionesPreguntas] = useState<{ [key: string]: OpcionPregunta[] }>({})
  const [puntosOrdenDia, setPuntosOrdenDia] = useState<PuntoOrdenDia[]>([])
  const [nuevoPuntoTitulo, setNuevoPuntoTitulo] = useState('')
  const [nuevoPuntoDesc, setNuevoPuntoDesc] = useState('')
  const [savingPuntoOrden, setSavingPuntoOrden] = useState(false)
  const [puntoEditando, setPuntoEditando] = useState<PuntoOrdenDia | null>(null)
  const [editPuntoTitulo, setEditPuntoTitulo] = useState('')
  const [editPuntoDesc, setEditPuntoDesc] = useState('')
  const [savingEditPunto, setSavingEditPunto] = useState(false)
  const [puntoActualizando, setPuntoActualizando] = useState(false)
  const [estadisticas, setEstadisticas] = useState<{ [key: string]: EstadisticaOpcion[] }>({})
  /** Por pregunta: totales globales (votos emitidos en la pregunta), desde el RPC. */
  const [estadisticasMeta, setEstadisticasMeta] = useState<{ [key: string]: EstadisticasPreguntaMeta }>({})
  const [quorum, setQuorum] = useState<QuorumData | null>(null)
  const [quorumPresencia, setQuorumPresencia] = useState<QuorumPresenceData | null>(null)
  const [loadingStats, setLoadingStats] = useState(false)
  interface VerifStats {
    total_verificados: number
    coeficiente_verificado: number
    porcentaje_verificado: number
    quorum_alcanzado: boolean
  }
  const [statsVerificacion, setStatsVerificacion] = useState<VerifStats | null>(null)
  const [togglingVerif, setTogglingVerif] = useState(false)
  /** Sesiones cerradas de verificación con pregunta_id null (asamblea en general), para historial y persistencia de asistencia */
  interface SesionQuorumGeneral {
    id: string
    cierre_at: string
    total_verificados: number
    coeficiente_verificado: number
    porcentaje_verificado: number
    quorum_alcanzado: boolean
  }
  const [sesionesQuorumGeneral, setSesionesQuorumGeneral] = useState<SesionQuorumGeneral[]>([])
  const [openHistorialQuorumGeneral, setOpenHistorialQuorumGeneral] = useState(false)
  // Abrir historial de quórum general cuando hay sesiones cerradas (p. ej. al reabrir la asamblea) para que sea visible
  useEffect(() => {
    if (sesionesQuorumGeneral.length > 0) setOpenHistorialQuorumGeneral(true)
  }, [sesionesQuorumGeneral.length])
  const [refrescandoAvance, setRefrescandoAvance] = useState(false)
  const [eliminandoSesionQuorumId, setEliminandoSesionQuorumId] = useState<string | null>(null)

  // Acceso Público: secciones colapsables
  const [openEnlaceAcceso, setOpenEnlaceAcceso] = useState(true)
  const [openDelegadoAcceso, setOpenDelegadoAcceso] = useState(false)
  const [openDesactivarAcceso, setOpenDesactivarAcceso] = useState(false)
  const [openTimerConfig, setOpenTimerConfig] = useState(false)
  const [timerDefaultDraftMinutes, setTimerDefaultDraftMinutes] = useState<number>(5)
  const [timerSavingDefault, setTimerSavingDefault] = useState(false)
  const [timerTogglingEnabled, setTimerTogglingEnabled] = useState(false)
  const [showModalAsistencia, setShowModalAsistencia] = useState(false)
  /** CRUD de puntos del orden del día (modal lateral, no en la columna de preguntas) */
  const [modalOrdenDiaOpen, setModalOrdenDiaOpen] = useState(false)
  // Delegado (token enlace asistente)
  const [generandoToken, setGenerandoToken] = useState(false)
  const [copiadoToken, setCopiadoToken] = useState(false)
  const urlDelegado =
    asamblea?.token_delegado && asamblea?.codigo_acceso
      ? buildPublicAsistirUrl(asamblea.codigo_acceso, asamblea.token_delegado)
      : ''

  /** Misma URL que el QR (origen + prefijo real del sitio), no solo NEXT_PUBLIC_SITE_URL */
  const [votarUrlPublica, setVotarUrlPublica] = useState('')
  const asambleaUrlPublicaLegacy = (asamblea as { url_publica?: string } | null)?.url_publica ?? ''
  useLayoutEffect(() => {
    if (!asamblea?.codigo_acceso) {
      setVotarUrlPublica(asambleaUrlPublicaLegacy)
      return
    }
    setVotarUrlPublica(buildPublicVotarUrl(asamblea.codigo_acceso))
  }, [asamblea?.codigo_acceso, asambleaUrlPublicaLegacy])

  // Dialog de eliminar pregunta
  const [deletingPregunta, setDeletingPregunta] = useState<Pregunta | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Dialog de editar pregunta
  const [editingPregunta, setEditingPregunta] = useState<Pregunta | null>(null)
  const [editForm, setEditForm] = useState({
    texto_pregunta: '',
    descripcion: '',
    tipo_votacion: 'coeficiente' as 'coeficiente' | 'nominal',
    umbral_aprobacion: null as number | null,
    punto_orden_dia_id: null as string | null,
  })
  const [editOpciones, setEditOpciones] = useState<OpcionPregunta[]>([])
  const [savingEdit, setSavingEdit] = useState(false)
  const [eliminandoOpcionId, setEliminandoOpcionId] = useState<string | null>(null)

  // Billetera de tokens por gestor: puede_operar = tokens >= unidades del conjunto
  const [puedeOperar, setPuedeOperar] = useState(false)
  const [tokensDisponibles, setTokensDisponibles] = useState(0)
  /** null = el cobro es por tokens */
  const [plan, setPlan] = useState<EstadoPlanAnual | null>(null)
  /** Se intentó activar sin plan anual vigente. */
  const [showModalPlan, setShowModalPlan] = useState(false)
  const [costoOperacion, setCostoOperacion] = useState(0)
  const [planLimits, setPlanLimits] = useState({
    max_preguntas_por_asamblea: 2,
    incluye_acta_detallada: false,
  })
  const [precioProCop, setPrecioProCop] = useState<number | null>(null)
  const [whatsappNumber, setWhatsappNumber] = useState<string | null>(null)
  const [sinTokensModalOpen, setSinTokensModalOpen] = useState(false)
  const [cantidadCompraSinTokens, setCantidadCompraSinTokens] = useState(20)
  const [guiaModalOpen, setGuiaModalOpen] = useState(false)
  const [checkoutLoadingSinTokens, setCheckoutLoadingSinTokens] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [canUseSandboxReales, setCanUseSandboxReales] = useState(false)
  /** Días de edición tras activar; valor desde configuracion_global (default 5) */
  const [ventanaGraciaDias, setVentanaGraciaDias] = useState(5)

  const MIN_TOKENS_COMPRA = 20

  // Al abrir el modal de sin tokens, prellenar cantidad sugerida (necesaria para esta asamblea o 20)
  useEffect(() => {
    if (sinTokensModalOpen) setCantidadCompraSinTokens(Math.max(MIN_TOKENS_COMPRA, costoOperacion))
  }, [sinTokensModalOpen, costoOperacion])

  // Preguntas archivadas: sección colapsable
  const [showPreguntasArchivadas, setShowPreguntasArchivadas] = useState(false)
  const [archivingPreguntaId, setArchivingPreguntaId] = useState<string | null>(null)
  // Modales ciclo de vida
  const [showModalAsambleaActivada, setShowModalAsambleaActivada] = useState(false)
  const [showModalConfirmarFinalizar, setShowModalConfirmarFinalizar] = useState(false)
  const [showModalConfirmarReiniciarDemo, setShowModalConfirmarReiniciarDemo] = useState(false)
  const [showModalConfirmarReabrir, setShowModalConfirmarReabrir] = useState(false)
  /** Modal aviso al reabrir quórum (activar verificación): qué pasa y qué queda en el acta */
  const [showModalAvisoReabrirQuorum, setShowModalAvisoReabrirQuorum] = useState(false)
  const [noVolverMostrarAvisoQuorum, setNoVolverMostrarAvisoQuorum] = useState(false)
  const [finalizando, setFinalizando] = useState(false)
  const [reiniciandoDemo, setReiniciandoDemo] = useState(false)
  const [reabriendo, setReabriendo] = useState(false)
  const [sandboxToggleLoading, setSandboxToggleLoading] = useState(false)
  const [accesoVotantesRealesExpandido, setAccesoVotantesRealesExpandido] = useState(false)

  // Registrar voto a nombre de un residente (admin)
  const [showRegistroVotoAdmin, setShowRegistroVotoAdmin] = useState(false)
  const [unidadesParaVoto, setUnidadesParaVoto] = useState<
    Array<{
      id: string
      torre: string
      numero: string
      coeficiente?: number
      email?: string | null
      email_propietario?: string | null
      nombre_propietario?: string | null
    }>
  >([])
  const [unidadesRegistroSeleccionadas, setUnidadesRegistroSeleccionadas] = useState<string[]>([])
  const [searchUnidadesRegistro, setSearchUnidadesRegistro] = useState('')
  const [votanteNombreRegistro, setVotanteNombreRegistro] = useState('')
  const [votosRegistradosAdmin, setVotosRegistradosAdmin] = useState<
    Array<{ unidad_id: string; pregunta_id: string; es_poder?: boolean }>
  >([])
  const [registroAdminPreguntaId, setRegistroAdminPreguntaId] = useState('')
  const [registroAdminOpcionId, setRegistroAdminOpcionId] = useState('')
  const [loadingRegistroVotoModal, setLoadingRegistroVotoModal] = useState(false)
  const [savingRegistroVoto, setSavingRegistroVoto] = useState(false)

  // Enviar enlace a cada unidad (WhatsApp o correo por separado)
  const [showModalEnviarEnlace, setShowModalEnviarEnlace] = useState(false)
  const [unidadesParaEnvio, setUnidadesParaEnvio] = useState<
    Array<{
      id: string
      torre: string
      numero: string
      email_propietario?: string | null
      telefono_propietario?: string | null
      email?: string | null
      telefono?: string | null
    }>
  >([])
  const [loadingUnidadesEnvio, setLoadingUnidadesEnvio] = useState(false)
  const [enviandoCorreoTodos, setEnviandoCorreoTodos] = useState(false)
  const [enviandoCorreoEmail, setEnviandoCorreoEmail] = useState<string | null>(null)
  /** WhatsApp adicional (ej. grupo de la copropiedad no inscrito a ninguna unidad) */
  const [whatsappAdicionalEnvio, setWhatsappAdicionalEnvio] = useState('')
  /** Correo adicional (email no registrado en ninguna unidad) */
  const [emailAdicionalEnvio, setEmailAdicionalEnvio] = useState('')
  const [enviandoCorreoAdicional, setEnviandoCorreoAdicional] = useState(false)
  /** Último resultado de envío por API (éxitos / fallos por destinatario) */
  const [resultadoEnvioCorreo, setResultadoEnvioCorreo] = useState<{
    enviados: number
    total: number
    errores?: string[]
  } | null>(null)
  const [plantillaMensajeInvitacion, setPlantillaMensajeInvitacion] = useState('')

  const [billeteraColapsada, setBilleteraColapsada] = useState(true)
  const [openQuorumPanel, setOpenQuorumPanel] = useState(true)

  // Preferencias de asamblea (Configuración → Asamblea); por defecto todo visible y cronómetro 5 min
  interface PrefsAsamblea {
    mostrar_quorum: boolean
    mostrar_quorum_tarjetas: boolean
    mostrar_quorum_historico: boolean
    mostrar_delegado: boolean
    mostrar_cronometro: boolean
    mostrar_poderes: boolean
    participacion_timer_default_minutes: number
  }
  const [prefsAsamblea, setPrefsAsamblea] = useState<PrefsAsamblea>({
    mostrar_quorum: true,
    mostrar_quorum_tarjetas: true,
    mostrar_quorum_historico: true,
    mostrar_delegado: true,
    mostrar_cronometro: true,
    mostrar_poderes: true,
    participacion_timer_default_minutes: 5,
  })

  // Edición de fecha y hora (solo borrador o activa; doble confirmación)
  const [showEditFechaModal, setShowEditFechaModal] = useState(false)
  const [editFechaValue, setEditFechaValue] = useState('')
  const [editHoraValue, setEditHoraValue] = useState('10:00')
  const [showConfirmFechaModal, setShowConfirmFechaModal] = useState(false)
  const [savingFecha, setSavingFecha] = useState(false)
  const puedeEditarFecha = asamblea && (asamblea.estado === 'borrador' || asamblea.estado === 'activa')

  // Guía de paneles (Quórum, Preguntas, Poderes)
  const [showGuiaAsambleaModal, setShowGuiaAsambleaModal] = useState(false)

  // Cargar datos iniciales
  useEffect(() => {
    loadData()

    // Mostrar mensaje de éxito si viene de crear
    if (searchParams.get('success') === 'created') {
      setSuccessMessage('Asamblea creada exitosamente')
      setTimeout(() => setSuccessMessage(''), 5000)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load when id changes
  }, [params.id])

  // Sincroniza el default del cronómetro para que el input siempre refleje DB (solo si no usamos prefs; ahora el default viene de Config).
  useEffect(() => {
    const dm =
      Number(
        asamblea?.participacion_timer_default_minutes ??
          prefsAsamblea.participacion_timer_default_minutes ??
          5
      ) || 5
    setTimerDefaultDraftMinutes(dm)
  }, [asamblea?.participacion_timer_default_minutes, prefsAsamblea.participacion_timer_default_minutes])

  // Cargar preferencias de asamblea (Configuración → Asamblea) para este usuario y conjunto
  useEffect(() => {
    if (!userId || !asamblea?.organization_id) return
    supabase
      .from('configuracion_asamblea')
      .select(
        'mostrar_quorum, mostrar_quorum_tarjetas, mostrar_quorum_historico, mostrar_delegado, mostrar_cronometro, mostrar_poderes, participacion_timer_default_minutes'
      )
      .eq('user_id', userId)
      .eq('organization_id', asamblea.organization_id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          const m = Number(data.participacion_timer_default_minutes)
          setPrefsAsamblea({
            mostrar_quorum: !!data.mostrar_quorum,
            mostrar_quorum_tarjetas: data.mostrar_quorum_tarjetas !== false,
            mostrar_quorum_historico: data.mostrar_quorum_historico !== false,
            mostrar_delegado: !!data.mostrar_delegado,
            mostrar_cronometro: !!data.mostrar_cronometro,
            mostrar_poderes: !!data.mostrar_poderes,
            participacion_timer_default_minutes: Number.isFinite(m) && m >= 1 && m <= 180 ? m : 5,
          })
        }
      })
  }, [userId, asamblea?.organization_id])

  // Al volver a la pestaña o al dar foco a la ventana, refrescar (quórum y validaciones hechas en Acceso)
  useEffect(() => {
    if (typeof document === 'undefined' || !params.id) return
    const refresh = () => {
      loadData()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', refresh)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montar por params.id
  }, [params.id])

  // Polling: estadísticas + estado de verificación desde servidor y sesiones (para que al desactivar en Acceso la pregunta quede en 3.2%)
  useEffect(() => {
    if (preguntas.length === 0 || !asamblea?.id) return

    const tick = async () => {
      const lista = preguntasRef.current
      if (!lista.some((p) => p.estado === 'abierta')) return
      await loadEstadisticas(lista)
      const { data: verifData } = await supabase
        .from('asambleas')
        .select('verificacion_asistencia_activa, verificacion_pregunta_id')
        .eq('id', params.id)
        .single()
      if (verifData) {
        setAsamblea((prev) => (prev ? { ...prev, ...verifData } : prev))
        await loadQuorum(undefined, {
          verificacion_asistencia_activa: !!verifData.verificacion_asistencia_activa,
        })
      } else {
        await loadQuorum()
      }
    }

    const interval = setInterval(tick, 5000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- polling when preguntas/asamblea
  }, [params.id, preguntas.length, asamblea?.id])

  // Cuando no hay preguntas o ninguna abierta y verificación activa: actualizar stats de asistencia cada 5s
  const noHayPreguntasAbiertas = preguntas.length === 0 || preguntas.every((p) => p.estado !== 'abierta')
  const soloVerificacionActiva = !!(asamblea?.verificacion_asistencia_activa && noHayPreguntasAbiertas)
  useEffect(() => {
    if (!soloVerificacionActiva || !asamblea?.id) return
    cargarStatsVerificacion()
    const interval = setInterval(cargarStatsVerificacion, 5000)
    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asamblea.id and soloVerificacionActiva
  }, [asamblea?.id, asamblea?.verificacion_asistencia_activa, preguntas.length, noHayPreguntasAbiertas])

  const loadData = async () => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        router.push('/login')
        return
      }
      setUserId(user.id)
      try {
        const superRes = await fetch('/api/dashboard/sandbox-unidades-reales', {
          method: 'GET',
          credentials: 'include',
        })
        const superJson = await superRes.json().catch(() => ({}) as { can_use_real_units_in_demo?: boolean })
        setCanUseSandboxReales(superJson.can_use_real_units_in_demo === true)
      } catch {
        setCanUseSandboxReales(false)
      }

      let diasGraciaConfig = 5
      try {
        const cfgRes = await fetch('/api/config/public')
        if (cfgRes.ok) {
          const cfg = await cfgRes.json()
          const d = Number(cfg?.ventana_gracia_activacion_dias)
          if (Number.isFinite(d) && d >= 1 && d <= 90) diasGraciaConfig = Math.floor(d)
        }
      } catch {
        /* default 5 */
      }
      setVentanaGraciaDias(diasGraciaConfig)

      const selectedConjuntoId = localStorage.getItem('selectedConjuntoId')
      if (!selectedConjuntoId) {
        router.push('/dashboard')
        return
      }

      // Cargar asamblea
      const { data: asambleaData, error: asambleaError } = await supabase
        .from('asambleas')
        .select('*')
        .eq('id', params.id)
        .eq('organization_id', selectedConjuntoId)
        .single()

      if (asambleaError || !asambleaData) {
        console.error('Error loading asamblea:', asambleaError)
        router.push('/dashboard/asambleas')
        return
      }

      // Si está activa y pasó el plazo después de la reunión, se cierra sola (solo no-demo)
      const activadaEn = (asambleaData as { activated_at?: string | null }).activated_at
      const esDemo = (asambleaData as { is_demo?: boolean }).is_demo === true
      const cierre = cierreAutomatico(activadaEn, asambleaData.fecha, diasGraciaConfig)
      if (
        (asambleaData as { estado?: string }).estado === 'activa' &&
        !esDemo &&
        cierre !== null &&
        Date.now() >= cierre
      ) {
        await supabase
          .from('preguntas')
          .update({ estado: 'cerrada' })
          .eq('asamblea_id', params.id)
          .eq('estado', 'abierta')
        if (asambleaData.acceso_publico)
          await supabase.rpc('desactivar_votacion_publica', { p_asamblea_id: params.id })
        const cerrada = { estado: 'finalizada', verificacion_asistencia_activa: false, token_delegado: null }
        const { error: updateErr } = await supabase.from('asambleas').update(cerrada).eq('id', params.id)
        if (!updateErr) {
          setAsamblea({ ...asambleaData, ...cerrada, acceso_publico: false } as typeof asambleaData)
          setSuccessMessage(
            `La asamblea se cerró sola ${diasGraciaConfig} día${diasGraciaConfig !== 1 ? 's' : ''} después de la reunión. El acta definitiva está disponible y puedes reabrirla si lo necesitas.`
          )
          setTimeout(() => setSuccessMessage(''), 7000)
          // Certificar acta en blockchain (en segundo plano; el usuario puede ver el resultado en la página del acta)
          fetch('/api/dashboard/acta-certificar-blockchain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ asamblea_id: params.id }),
          })
            .then(async (certRes) => {
              const certData = await certRes.json().catch(() => ({}))
              if (!certRes.ok) console.warn('Certificación blockchain (cierre automático):', certData?.error)
              else if (certData.skipped) console.info('Certificación blockchain desactivada en Ajustes.')
            })
            .catch(() => {})
        } else {
          setAsamblea(asambleaData)
        }
      } else {
        setAsamblea(asambleaData)
      }

      // Billetera por gestor: organization-status devuelve tokens, unidades y puede_operar
      const orgId = asambleaData.organization_id
      const statusRes = await fetch(
        `/api/dashboard/organization-status?organization_id=${encodeURIComponent(orgId ?? '')}`
      )
      const statusData = statusRes.ok ? await statusRes.json() : null
      const tokens = Math.max(0, Number(statusData?.tokens_disponibles ?? 0))
      const unidades = Math.max(0, Number(statusData?.unidades_conjunto ?? 0))
      const costo = Math.max(0, Number(statusData?.costo_operacion ?? 0))
      const puede = !!statusData?.puede_operar
      setTokensDisponibles(tokens)
      setCostoOperacion(costo)
      setPuedeOperar(puede)
      const planActual: EstadoPlanAnual | null = statusData?.plan ?? null
      setPlan(planActual)
      const limits = planActual
        ? getLimitesPlanAnual(planActual.activo, asambleaData.estado === 'activa')
        : getEffectivePlanLimits(tokens, unidades)
      setPlanLimits(limits)
      const configRes = await fetch('/api/configuracion-global', { cache: 'no-store' })
      const configData = configRes.ok ? await configRes.json() : null
      if (configData?.precio_por_token_cop != null) setPrecioProCop(Number(configData.precio_por_token_cop))
      if (configData?.whatsapp_number != null && typeof configData.whatsapp_number === 'string')
        setWhatsappNumber(configData.whatsapp_number)
      const { data: configPoderes } = await supabase
        .from('configuracion_poderes')
        .select('plantilla_mensaje_invitacion')
        .eq('organization_id', orgId)
        .maybeSingle()
      setPlantillaMensajeInvitacion(
        (
          configPoderes as { plantilla_mensaje_invitacion?: string | null } | null
        )?.plantilla_mensaje_invitacion?.trim() || ''
      )

      // Cargar preguntas
      const { data: preguntasData, error: preguntasError } = await supabase
        .from('preguntas')
        .select('*')
        .eq('asamblea_id', params.id)
        .order('orden', { ascending: true })

      if (preguntasError) {
        console.error('Error loading preguntas:', preguntasError)
      } else {
        setPreguntas(preguntasData || [])

        // Cargar opciones para cada pregunta
        if (preguntasData && preguntasData.length > 0) {
          const opcionesMap: { [key: string]: OpcionPregunta[] } = {}

          for (const pregunta of preguntasData) {
            const { data: opcionesData } = await supabase
              .from('opciones_pregunta')
              .select('*')
              .eq('pregunta_id', pregunta.id)
              .order('orden', { ascending: true })

            if (opcionesData) {
              opcionesMap[pregunta.id] = opcionesData
            }
          }

          setOpcionesPreguntas(opcionesMap)
        }
      }

      const { data: puntosOrdData, error: puntosOrdErr } = await supabase
        .from('puntos_orden_dia')
        .select('*')
        .eq('asamblea_id', params.id)
        .order('orden', { ascending: true })
      if (puntosOrdErr) {
        console.error('Error loading puntos orden día:', puntosOrdErr)
        setPuntosOrdenDia([])
      } else {
        setPuntosOrdenDia((puntosOrdData as PuntoOrdenDia[]) || [])
      }

      // Cargar estadísticas y quórum (pasamos preguntas recién cargadas: setState es async y loadEstadisticas usa preguntas)
      await loadEstadisticas(preguntasData || [])
      const a = asambleaData as { verificacion_asistencia_activa?: boolean }
      await loadQuorum(
        asambleaData,
        { verificacion_asistencia_activa: !!a.verificacion_asistencia_activa },
        (preguntasData || []) as Pregunta[]
      )
    } catch (error) {
      console.error('Error:', error)
    } finally {
      setLoading(false)
    }
  }

  const loadEstadisticas = async (preguntasOverride?: typeof preguntas) => {
    const list = preguntasOverride ?? preguntas
    if (list.length === 0) return

    try {
      const statsMap: { [key: string]: EstadisticaOpcion[] } = {}
      const metaMap: { [key: string]: EstadisticasPreguntaMeta } = {}

      for (const pregunta of list) {
        const { data, error } = await supabase.rpc('calcular_estadisticas_pregunta', {
          p_pregunta_id: pregunta.id,
        })

        if (!error && data && data.length > 0) {
          const statsData = data[0] as any
          let resultados: any[] = []
          if (typeof statsData.resultados === 'string') {
            try {
              resultados = JSON.parse(statsData.resultados)
            } catch (e) {
              console.error('Error parsing resultados:', e)
              resultados = []
            }
          } else if (Array.isArray(statsData.resultados)) {
            resultados = statsData.resultados
          } else if (statsData.resultados != null) {
            resultados = statsData.resultados || []
          } else if (
            data.length >= 1 &&
            (data as any[]).every(
              (row: any) => row.opcion_id != null && row.texto_opcion != null && row.resultados == null
            )
          ) {
            // Formato antiguo del RPC: una fila por opción con votos_count en cada fila
            resultados = (data as any[]).map((row: any) => ({
              opcion_id: row.opcion_id,
              texto_opcion: row.texto_opcion,
              color: row.color,
              votos_cantidad: row.votos_count,
              votos_coeficiente: row.votos_coeficiente,
              porcentaje_votos_emitidos: row.porcentaje_nominal,
              porcentaje_coeficiente_total: row.porcentaje_coeficiente,
            }))
          }

          // Guardar ambos porcentajes (nominal y coeficiente) para elegir según tipo_votacion al mostrar
          const estadisticasFormateadas: EstadisticaOpcion[] = resultados.map((r: any) => ({
            opcion_id: r.opcion_id,
            texto_opcion: r.opcion_texto,
            color: r.color,
            votos_count: Math.max(0, Number(r.votos_cantidad ?? r.votos_count ?? 0)),
            votos_coeficiente: parseFloat(r.votos_coeficiente) || 0,
            porcentaje_nominal: parseFloat(r.porcentaje_nominal_total ?? r.porcentaje_votos_emitidos ?? 0),
            porcentaje_coeficiente: parseFloat(
              r.porcentaje_coeficiente_total ||
                r.porcentaje_coeficiente_emitido ||
                r.porcentaje_coeficiente ||
                0
            ),
          }))

          const sumUnidades = estadisticasFormateadas.reduce((s, o) => s + o.votos_count, 0)
          const sumCoefOpciones = estadisticasFormateadas.reduce((s, o) => s + o.votos_coeficiente, 0)
          const tv = Number(statsData.total_votos)
          const tc = Number(statsData.total_coeficiente)
          const cconj = Number(statsData.coeficiente_total_conjunto)
          const pp = Number(statsData.porcentaje_participacion)
          metaMap[pregunta.id] = {
            total_votos: Number.isFinite(tv) ? Math.max(0, Math.round(tv)) : sumUnidades,
            total_coeficiente: Number.isFinite(tc) ? tc : sumCoefOpciones,
            coeficiente_total_conjunto: Number.isFinite(cconj) && cconj > 0 ? cconj : 100,
            porcentaje_participacion: Number.isFinite(pp)
              ? pp
              : Number.isFinite(cconj) && cconj > 0
                ? (sumCoefOpciones / cconj) * 100
                : 0,
          }

          statsMap[pregunta.id] = estadisticasFormateadas
        }
      }

      setEstadisticas(statsMap)
      setEstadisticasMeta(metaMap)
    } catch (error) {
      console.error('Error loading estadisticas:', error)
    }
  }

  const loadQuorum = async (
    asambleaOverride?: { is_demo?: boolean; sandbox_usar_unidades_reales?: boolean } | null,
    verificacionOverride?: { verificacion_asistencia_activa?: boolean },
    preguntasOverride?: Pregunta[]
  ) => {
    const verifActiva =
      verificacionOverride?.verificacion_asistencia_activa ?? !!asamblea?.verificacion_asistencia_activa
    try {
      const selectedConjuntoId = localStorage.getItem('selectedConjuntoId')
      if (!selectedConjuntoId) return

      const preguntasFuente = preguntasOverride ?? preguntasRef.current
      const ultimaPreguntaAbierta = [...preguntasFuente]
        .filter((p) => p.estado === 'abierta')
        .sort((a, b) => a.orden - b.orden)
        .at(-1)
      const usarPreguntaAbierta = !!ultimaPreguntaAbierta

      // Tarjeta "Asistencia verificada" (arriba): solo verificaciones GENERALES (pregunta_id null). Si la sesión actual está vacía (p. ej. al reabrir), mostrar última sesión cerrada para no perder el dato.
      const cargarUltimaGeneralCerrada = async (): Promise<VerifStats | null> => {
        const { data: ultimaGeneral } = await supabase
          .from('verificacion_asamblea_sesiones')
          .select('total_verificados, coeficiente_verificado, porcentaje_verificado, quorum_alcanzado')
          .eq('asamblea_id', params.id)
          .is('pregunta_id', null)
          .not('cierre_at', 'is', null)
          .order('cierre_at', { ascending: false })
          .limit(1)
        if (ultimaGeneral?.length) {
          const u = ultimaGeneral[0] as VerifStats
          return {
            total_verificados: Number(u.total_verificados) ?? 0,
            coeficiente_verificado: Number(u.coeficiente_verificado) ?? 0,
            porcentaje_verificado: Number(u.porcentaje_verificado) ?? 0,
            quorum_alcanzado: !!u.quorum_alcanzado,
          }
        }
        return null
      }
      // Solo verificación general (nunca por pregunta)
      if (verifActiva) {
        const { data: verData } = await supabase.rpc('calcular_verificacion_quorum', {
          p_asamblea_id: params.id,
          p_pregunta_id: null,
          p_solo_sesion_actual: true,
        })
        const totalActual = verData?.length ? Number((verData[0] as VerifStats).total_verificados) || 0 : 0
        if (verData?.length && totalActual > 0) {
          const v = verData[0] as VerifStats
          setStatsVerificacion({
            total_verificados: Number(v.total_verificados) || 0,
            coeficiente_verificado: Number(v.coeficiente_verificado) || 0,
            porcentaje_verificado: Number(v.porcentaje_verificado) || 0,
            quorum_alcanzado: !!v.quorum_alcanzado,
          })
        } else {
          const ultima = await cargarUltimaGeneralCerrada()
          if (ultima) {
            setStatsVerificacion(ultima)
          } else {
            setStatsVerificacion({
              total_verificados: 0,
              coeficiente_verificado: 0,
              porcentaje_verificado: 0,
              quorum_alcanzado: false,
            })
          }
        }
      }

      // Quórum para tarjetas:
      // - Con pregunta abierta: usar siempre la última pregunta abierta.
      // - Sin pregunta abierta: mostrar tarjetas en cero (base = total de unidades).
      {
        const isDemoAsam = asambleaOverride?.is_demo ?? asamblea?.is_demo
        const usarReales =
          asambleaOverride?.sandbox_usar_unidades_reales ?? asamblea?.sandbox_usar_unidades_reales
        const soloUnidadesDemoFallback = isDemoAsam === true && !(usarReales === true)

        // Obtener total de unidades del conjunto (solo reales o solo demo, según la asamblea)
        const { data: unidadesData } = await supabase
          .from('unidades')
          .select('id, coeficiente')
          .eq('organization_id', selectedConjuntoId)
          .eq('is_demo', soloUnidadesDemoFallback)

        const totalUnidades = unidadesData?.length || 0
        const coeficienteTotal = unidadesData?.reduce((sum, u) => sum + u.coeficiente, 0) || 0
        if (!usarPreguntaAbierta) {
          setQuorum({
            total_unidades: totalUnidades,
            unidades_votantes: 0,
            unidades_pendientes: 0,
            coeficiente_total: coeficienteTotal,
            coeficiente_votante: 0,
            coeficiente_pendiente: 0,
            porcentaje_participacion_nominal: 0,
            porcentaje_participacion_coeficiente: 0,
            quorum_alcanzado: false,
          })
        } else {
          const idsUnidadesValidas = new Set(unidadesData?.map((u) => u.id) || [])

          const preguntaIds = usarPreguntaAbierta
            ? [ultimaPreguntaAbierta!.id]
            : preguntasFuente.map((p) => p.id)
          // Obtener unidades que han votado (solo contar votos de unidades del mismo tipo: reales o demo)
          const { data: votosData } = await supabase
            .from('votos')
            .select('unidad_id')
            .in('pregunta_id', preguntaIds)

          const votosFiltrados = (votosData || []).filter((v: any) => idsUnidadesValidas.has(v.unidad_id))
          const unidadesVotantesSet = new Set(votosFiltrados.map((v: { unidad_id: string }) => v.unidad_id))
          const unidadesVotantes = unidadesVotantesSet.size

          const mapaCoef = new Map((unidadesData || []).map((u) => [u.id, u.coeficiente]))
          const coeficienteVotante = Array.from(unidadesVotantesSet).reduce(
            (sum, uid) => sum + (mapaCoef.get(uid) ?? 0),
            0
          )

          const porcentajeNominal = totalUnidades > 0 ? (unidadesVotantes / totalUnidades) * 100 : 0
          const porcentajeCoeficiente =
            coeficienteTotal > 0 ? (coeficienteVotante / coeficienteTotal) * 100 : 0

          setQuorum({
            total_unidades: totalUnidades,
            unidades_votantes: unidadesVotantes,
            unidades_pendientes: totalUnidades - unidadesVotantes,
            coeficiente_total: coeficienteTotal,
            coeficiente_votante: coeficienteVotante,
            coeficiente_pendiente: coeficienteTotal - coeficienteVotante,
            porcentaje_participacion_nominal: porcentajeNominal,
            porcentaje_participacion_coeficiente: porcentajeCoeficiente,
            quorum_alcanzado: porcentajeCoeficiente > 50,
          })
        }
      }

      try {
        const resp = await fetch('/api/dashboard/quorum-presencia', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            asamblea_id: params.id,
            pregunta_id: usarPreguntaAbierta ? (ultimaPreguntaAbierta?.id ?? null) : null,
            force_recalculate: true,
          }),
        })
        const json = await resp.json().catch(() => ({}))
        if (resp.ok && json?.quorum) {
          setQuorumPresencia(json.quorum as QuorumPresenceData)
        }
      } catch {
        // El panel principal no debe romperse si falla la capa de presencia.
      }
    } catch (error) {
      console.error('Error loading quorum:', error)
    }

    try {
      const { data: todasSesiones } = await supabase
        .from('verificacion_asamblea_sesiones')
        .select(
          'id, pregunta_id, cierre_at, total_verificados, coeficiente_verificado, porcentaje_verificado, quorum_alcanzado'
        )
        .eq('asamblea_id', params.id)
        .not('cierre_at', 'is', null)
        .order('cierre_at', { ascending: false })
      const lista = (todasSesiones || []).map((s: any) => ({
        id: String(s.id),
        pregunta_id: s.pregunta_id as string | null,
        cierre_at: s.cierre_at,
        total_verificados: Number(s.total_verificados) ?? 0,
        coeficiente_verificado: Number(s.coeficiente_verificado) ?? 0,
        porcentaje_verificado: Number(s.porcentaje_verificado) ?? 0,
        quorum_alcanzado: !!s.quorum_alcanzado,
      }))
      const generales = lista
        .filter((s: { pregunta_id: string | null }) => s.pregunta_id == null)
        .map(
          (s: {
            id: string
            cierre_at: string
            total_verificados: number
            coeficiente_verificado: number
            porcentaje_verificado: number
            quorum_alcanzado: boolean
          }) => ({
            id: s.id,
            cierre_at: s.cierre_at,
            total_verificados: s.total_verificados,
            coeficiente_verificado: s.coeficiente_verificado,
            porcentaje_verificado: s.porcentaje_verificado,
            quorum_alcanzado: s.quorum_alcanzado,
          })
        )
      setSesionesQuorumGeneral(generales)
      // Rellenar tarjeta "Asistencia verificada": última sesión GENERAL cuando la verificación no está activa
      if (!verifActiva) {
        if (generales.length > 0) {
          const ultima = generales[0]
          setStatsVerificacion({
            total_verificados: ultima.total_verificados,
            coeficiente_verificado: ultima.coeficiente_verificado,
            porcentaje_verificado: ultima.porcentaje_verificado,
            quorum_alcanzado: ultima.quorum_alcanzado,
          })
        } else {
          // Sin sesión general: el recuadro es solo de asistencia general, debe mostrar 0% (no datos de una pregunta)
          setStatsVerificacion({
            total_verificados: 0,
            coeficiente_verificado: 0,
            porcentaje_verificado: 0,
            quorum_alcanzado: false,
          })
        }
      }
    } catch {
      setSesionesQuorumGeneral([])
    }
  }

  const handleActivarVotacion = async () => {
    if (!asamblea) return
    if (
      !window.confirm(
        mensajeConfirmacionActivarVotacionPublica(
          asamblea.is_demo === true,
          asamblea.session_seq ?? 1,
          !!plan
        )
      )
    ) {
      return
    }

    try {
      const { data, error } = await supabase.rpc('activar_votacion_publica', {
        p_asamblea_id: asamblea.id,
        p_base_url: SITE_URL,
      })

      if (error) throw error

      setSuccessMessage(
        plan
          ? 'Votación pública activada.'
          : 'Votación pública activada. El cobro de tokens aplica cuando los votantes aceptan el tratamiento de datos al conectarse, no solo por activar el acceso.'
      )
      loadData() // Recargar datos
    } catch (error: any) {
      console.error('Error al activar votación:', error)
      toast.error('Error al activar votación: ' + error.message)
    }
  }

  const handleDesactivarVotacion = async () => {
    if (!asamblea) return

    if (
      !confirm(
        '¿Cerrar el acceso público a la votación?\n\n' +
          '• Quienes estén en línea dejarán de acceder hasta que vuelvas a pulsar «Activar votación pública».\n' +
          '• La próxima vez que actives el acceso será una nueva ronda de privacidad: los votantes deberán aceptar otra vez' +
          (plan
            ? '.\n\n'
            : ' y el cobro de tokens volverá a aplicarse según las reglas cuando acepten.\n\n') +
          'Evita usar esto en plena votación salvo emergencia. ¿Continuar?'
      )
    ) {
      return
    }

    try {
      const { data, error } = await supabase.rpc('desactivar_votacion_publica', {
        p_asamblea_id: asamblea.id,
      })

      if (error) throw error

      setSuccessMessage(
        'Acceso público cerrado. La próxima vez que actives la votación pública será una nueva sesión de el tratamiento de datos; el cobro seguirá las reglas cuando los votantes se conecten.'
      )
      loadData() // Recargar datos
    } catch (error: any) {
      console.error('Error al desactivar votación:', error)
      toast.error('Error al desactivar votación: ' + error.message)
    }
  }

  const handleToggleCronometro = async () => {
    if (!asamblea) return
    const enabledActual = asamblea.participacion_timer_enabled ?? true
    const enabledNuevo = !enabledActual

    if (!enabledNuevo) {
      const ok = confirm(
        '¿Desactivar el cronómetro transversal de participación? Se ocultará en Acceso, Asistir y Votar.'
      )
      if (!ok) return
    }

    setTimerTogglingEnabled(true)
    try {
      // Al activar, sincronizar el default desde Config (Configuración → Asamblea) a la asamblea para uso en Acceso/Asistir/Votar
      if (enabledNuevo) {
        const defaultMin = Math.max(1, Math.min(180, prefsAsamblea.participacion_timer_default_minutes || 5))
        await fetch('/api/dashboard/participacion-timer/set-default', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ asamblea_id: asamblea.id, minutes: defaultMin }),
        })
        setAsamblea((prev) => (prev ? { ...prev, participacion_timer_default_minutes: defaultMin } : prev))
      }
      const res = await fetch('/api/dashboard/participacion-timer/set-enabled', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asamblea_id: asamblea.id, enabled: enabledNuevo }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Error al actualizar cronómetro')

      setAsamblea((prev) => (prev ? { ...prev, participacion_timer_enabled: enabledNuevo } : prev))
      toast.success(enabledNuevo ? 'Cronómetro activado' : 'Cronómetro desactivado')
    } catch (e: any) {
      console.error(e)
      toast.error(e?.message || 'Error al actualizar cronómetro')
    } finally {
      setTimerTogglingEnabled(false)
    }
  }

  const handleGuardarCronometroDefault = async () => {
    if (!asamblea) return
    const minutos = Math.floor(Number(timerDefaultDraftMinutes))
    if (!Number.isFinite(minutos) || minutos < 1) return

    setTimerSavingDefault(true)
    try {
      const res = await fetch('/api/dashboard/participacion-timer/set-default', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asamblea_id: asamblea.id, minutes: minutos }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Error al guardar default')

      if (typeof data?.participacion_timer_default_minutes === 'number') {
        setAsamblea((prev) =>
          prev
            ? { ...prev, participacion_timer_default_minutes: data.participacion_timer_default_minutes }
            : prev
        )
      }
      toast.success('Default del cronómetro guardado')
    } catch (e: any) {
      console.error(e)
      toast.error(e?.message || 'Error al guardar default del cronómetro')
    } finally {
      setTimerSavingDefault(false)
    }
  }

  const handleCopiarTexto = async (texto: string, tipo: string) => {
    try {
      await navigator.clipboard.writeText(texto)
      setSuccessMessage(`${tipo} copiado al portapapeles`)
      setTimeout(() => setSuccessMessage(''), 2000)
    } catch (error) {
      console.error('Error al copiar:', error)
      toast.error('Error al copiar al portapapeles')
    }
  }

  const preguntasAbiertas = preguntas.filter((p) => p.estado === 'abierta')

  const unidadesListaRegistroVoto = useMemo(() => {
    const pid = registroAdminPreguntaId
    if (!pid) return []
    return unidadesParaVoto.filter((u) => {
      if (votosRegistradosAdmin.some((v) => v.unidad_id === u.id && v.pregunta_id === pid)) return false
      const uBus = { ...u, email_propietario: u.email_propietario || u.email }
      return matchesUnidadBusquedaCompleta(uBus, searchUnidadesRegistro)
    })
  }, [unidadesParaVoto, votosRegistradosAdmin, registroAdminPreguntaId, searchUnidadesRegistro])

  const handleAbrirRegistroVotoAdmin = async () => {
    if (!asamblea?.organization_id) return
    setShowRegistroVotoAdmin(true)
    setUnidadesRegistroSeleccionadas([])
    setSearchUnidadesRegistro('')
    setVotanteNombreRegistro('')
    setRegistroAdminOpcionId('')
    setVotosRegistradosAdmin([])
    const abiertasIds = preguntas.filter((p) => p.estado === 'abierta').map((p) => p.id)
    setRegistroAdminPreguntaId(abiertasIds[0] ?? '')
    setLoadingRegistroVotoModal(true)
    try {
      let query = supabase
        .from('unidades')
        .select('id, torre, numero, coeficiente, email, email_propietario, nombre_propietario')
        .eq('organization_id', asamblea.organization_id)
      if (soloUnidadesDemo) {
        query = query.eq('is_demo', true)
      } else {
        query = query.or('is_demo.eq.false,is_demo.is.null')
      }
      const { data: unidadesData } = await query.order('torre').order('numero')
      setUnidadesParaVoto(unidadesData ?? [])

      if (abiertasIds.length > 0) {
        const { data: vRows } = await supabase
          .from('votos')
          .select('unidad_id, pregunta_id, es_poder')
          .in('pregunta_id', abiertasIds)
        setVotosRegistradosAdmin(
          (vRows || []).map((v: { unidad_id: string; pregunta_id: string; es_poder?: boolean | null }) => ({
            unidad_id: v.unidad_id,
            pregunta_id: v.pregunta_id,
            es_poder: !!v.es_poder,
          }))
        )
      } else {
        setVotosRegistradosAdmin([])
      }
    } catch (e) {
      console.error('Error cargando unidades:', e)
      setUnidadesParaVoto([])
      setVotosRegistradosAdmin([])
    } finally {
      setLoadingRegistroVotoModal(false)
    }
  }

  const toggleUnidadRegistro = (unidadId: string) => {
    setUnidadesRegistroSeleccionadas((prev) =>
      prev.includes(unidadId) ? prev.filter((x) => x !== unidadId) : [...prev, unidadId]
    )
  }

  const toggleSeleccionarTodasRegistro = () => {
    const visibles = unidadesListaRegistroVoto.map((u) => u.id)
    const todasVisiblesSeleccionadas =
      visibles.length > 0 && visibles.every((id) => unidadesRegistroSeleccionadas.includes(id))
    if (
      !todasVisiblesSeleccionadas &&
      visibles.length > 0 &&
      !window.confirm('¿Seleccionar todas las unidades mostradas?')
    )
      return
    setUnidadesRegistroSeleccionadas((prev) => {
      if (todasVisiblesSeleccionadas) return prev.filter((id) => !visibles.includes(id))
      return Array.from(new Set([...prev, ...visibles]))
    })
  }

  const handleRegistrarVotoAdmin = async () => {
    if (!asamblea || unidadesRegistroSeleccionadas.length === 0) {
      toast.error('Selecciona al menos una unidad.')
      return
    }
    if (!registroAdminPreguntaId || !registroAdminOpcionId) {
      toast.error('Selecciona la pregunta y la opción de voto.')
      return
    }
    const votosPayload = [{ pregunta_id: registroAdminPreguntaId, opcion_id: registroAdminOpcionId }]
    setSavingRegistroVoto(true)
    const controller = new AbortController()
    const timeoutMs = 180000
    const timeoutId =
      typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), timeoutMs) : undefined
    try {
      const res = await fetch('/api/admin/registrar-voto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          asamblea_id: asamblea.id,
          unidad_ids: unidadesRegistroSeleccionadas,
          votante_nombre: votanteNombreRegistro.trim() || undefined,
          votos: votosPayload,
        }),
      })
      const data = await res.json().catch(() => ({}) as Record<string, unknown>)
      if (!res.ok) {
        if (res.status === 402) {
          setShowRegistroVotoAdmin(false)
          setSinTokensModalOpen(true)
          toast.error(
            (data.error as string) ||
              `Saldo insuficiente: Necesitas ${costoOperacion} tokens (créditos) para procesar ${costoOperacion} unidades.`
          )
          return
        }
        const msg =
          res.status === 403
            ? 'No tienes permiso para registrar votos en esta asamblea. Verifica que pertenezcas al conjunto.'
            : (data.error as string) || 'Error al registrar votos'
        toast.error(msg)
        return
      }
      const results = Array.isArray(data.results)
        ? (data.results as { success?: boolean; unidad_id?: string; pregunta_id?: string; error?: string }[])
        : []
      const fallos = results.filter((r) => r && r.success === false)
      const ok = results.filter((r) => r.success && r.unidad_id)
      if (ok.length > 0) {
        setVotosRegistradosAdmin((prev) => [
          ...prev,
          ...ok.map((r) => ({
            unidad_id: r.unidad_id!,
            pregunta_id: r.pregunta_id || registroAdminPreguntaId,
          })),
        ])
      }
      setUnidadesRegistroSeleccionadas([])
      setRegistroAdminOpcionId('')
      if (fallos.length > 0) {
        const primeros = fallos
          .slice(0, 3)
          .map((r) => r.error || 'Error desconocido')
          .join(' · ')
        toast.error(
          `Algunos votos no se registraron (${fallos.length}/${results.length}). ${primeros}${fallos.length > 3 ? '…' : ''}`
        )
      } else {
        toast.success((data.message as string) || 'Votos registrados correctamente')
      }
      setSuccessMessage((data.message as string) || 'Votos registrados correctamente')
      try {
        loadEstadisticas()
        loadQuorum()
        loadData()
      } catch {
        // refrescos en background
      }
    } catch (e: unknown) {
      const name = e && typeof e === 'object' && 'name' in e ? (e as { name?: string }).name : ''
      if (name === 'AbortError') {
        toast.error(
          `La operación superó ${Math.round(timeoutMs / 1000)} s. Reintenta con menos unidades o revisa tu conexión.`
        )
      } else {
        console.error('Error registrando votos:', e)
        toast.error('Error al registrar votos')
      }
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      setSavingRegistroVoto(false)
    }
  }

  const handleCompartirWhatsApp = () => {
    if (!asamblea || (!asamblea.url_publica && !asamblea.codigo_acceso)) return
    const msg = getMensajeVotacion()
    if (!msg) return
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank')
  }

  const normalizarTelefonoWhatsApp = (tel: string): string => {
    const digits = tel.replace(/\D/g, '')
    if (digits.length === 10 && digits.startsWith('3')) return '57' + digits
    if (digits.length === 12 && digits.startsWith('57')) return digits
    return digits || ''
  }

  /** Separa un campo de correo por coma, punto y coma o espacios y devuelve direcciones válidas (para envío masivo). */
  const splitEmails = (raw: string | null | undefined): string[] => {
    if (!raw || typeof raw !== 'string') return []
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    return raw
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s && re.test(s))
  }

  const openModalEnviarEnlace = async () => {
    const tieneEnlace = asamblea?.codigo_acceso || asamblea?.url_publica
    if (!asamblea?.organization_id || !tieneEnlace) return
    setResultadoEnvioCorreo(null)
    setShowModalEnviarEnlace(true)
    setLoadingUnidadesEnvio(true)
    try {
      // En asambleas no sandbox solo unidades reales; en sandbox según sandbox_usar_unidades_reales (demo o reales)
      const soloUnidadesDemo = shouldUseDemoUnits(asamblea?.is_demo, asamblea?.sandbox_usar_unidades_reales)
      let query = supabase
        .from('unidades')
        .select('id, torre, numero, email_propietario, telefono_propietario, email, telefono')
        .eq('organization_id', asamblea.organization_id)
        .order('torre')
        .order('numero')
      query = soloUnidadesDemo ? query.eq('is_demo', true) : query.or('is_demo.eq.false,is_demo.is.null')
      const { data } = await query
      setUnidadesParaEnvio(data ?? [])
    } catch (e) {
      console.error('Error cargando unidades para envío:', e)
      setUnidadesParaEnvio([])
    } finally {
      setLoadingUnidadesEnvio(false)
    }
  }

  const abrirWhatsAppUnidad = (telefono: string) => {
    const num = normalizarTelefonoWhatsApp(telefono)
    if (!num) return
    const msg = getMensajeVotacion()
    if (!msg) return
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(msg)}`, '_blank')
  }

  const enviarCorreoPorApi = async (emailsDestino: string[]) => {
    const res = await fetch('/api/dashboard/enviar-enlace-votacion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        asamblea_id: params.id,
        ...(emailsDestino.length > 0 ? { emails: emailsDestino } : {}),
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(data?.error ?? 'Error al enviar')
    }
    return data as { enviados: number; total: number; errores?: string[] }
  }

  const aplicarResultadoEnvioCorreo = (data: { enviados: number; total: number; errores?: string[] }) => {
    setResultadoEnvioCorreo(data)
    const nErr = data.errores?.length ?? 0
    if (data.total <= 0) return
    if (data.enviados === data.total && nErr === 0) {
      toast.success(`Enviados ${data.enviados} de ${data.total} correo(s).`)
    } else if (data.enviados > 0) {
      toast.info(
        `Enviados ${data.enviados} de ${data.total}.${nErr > 0 ? ` Fallaron ${nErr}.` : ''} Revisa el resumen en este cuadro.`
      )
    } else {
      toast.error(`No se envió ningún correo de ${data.total} intento(s). Revisa el resumen en este cuadro.`)
    }
  }

  const abrirCorreoUnidad = async (emailRaw: string) => {
    const emails = splitEmails(emailRaw)
    if (emails.length === 0) return
    setEnviandoCorreoEmail(emailRaw.trim())
    try {
      const data = await enviarCorreoPorApi(emails)
      aplicarResultadoEnvioCorreo(data)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al enviar el correo')
    } finally {
      setEnviandoCorreoEmail(null)
    }
  }

  const enviarCorreoAdicional = async () => {
    const email = emailAdicionalEnvio.trim()
    if (!email) {
      toast.error('Ingresa un correo')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error('Correo no válido')
      return
    }
    setEnviandoCorreoAdicional(true)
    try {
      const res = await fetch('/api/dashboard/enviar-enlace-votacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asamblea_id: params.id,
          emails: [],
          emails_adicionales: [email],
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Error al enviar')
      const d = data as { enviados?: number; total?: number; errores?: string[] }
      aplicarResultadoEnvioCorreo({
        enviados: d.enviados ?? 0,
        total: d.total ?? 0,
        errores: d.errores,
      })
      if ((d.enviados ?? 0) >= 1 && !d.errores?.length) setEmailAdicionalEnvio('')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al enviar el correo')
    } finally {
      setEnviandoCorreoAdicional(false)
    }
  }

  const correosRegistrados = Array.from(
    new Set(unidadesParaEnvio.flatMap((u) => splitEmails(u.email_propietario || u.email)))
  )
  const abrirCorreoATodos = async () => {
    if (correosRegistrados.length === 0) {
      toast.error('No hay unidades con correo registrado')
      return
    }
    setEnviandoCorreoTodos(true)
    try {
      const data = await enviarCorreoPorApi([])
      aplicarResultadoEnvioCorreo(data)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al enviar los correos')
    } finally {
      setEnviandoCorreoTodos(false)
    }
  }

  const envioCorreoEnCurso = enviandoCorreoTodos || enviandoCorreoAdicional || enviandoCorreoEmail !== null

  const handleOpenChangeModalEnviarEnlace = (open: boolean) => {
    if (open) {
      setShowModalEnviarEnlace(true)
      return
    }
    if (envioCorreoEnCurso) {
      toast.info(
        'Espera a que termine el envío de correo. Si cierras ahora, no verás el resumen y podrías creer que el envío ya terminó.'
      )
      return
    }
    setShowModalEnviarEnlace(false)
  }

  const handleCreatePregunta = async () => {
    if (!newPregunta.texto_pregunta.trim()) {
      toast.error('El texto de la pregunta es obligatorio')
      return
    }

    // Validar que haya al menos 2 opciones
    const opcionesValidas = opciones.filter((o) => o.texto_opcion.trim())
    if (opcionesValidas.length < 2) {
      toast.error('Debes tener al menos 2 opciones de respuesta')
      return
    }

    setSavingPregunta(true)
    try {
      const nextOrden = preguntas.length > 0 ? Math.max(...preguntas.map((p) => p.orden)) + 1 : 1

      // Crear pregunta
      const { data: pregunta, error } = await supabase
        .from('preguntas')
        .insert({
          asamblea_id: params.id,
          orden: nextOrden,
          texto_pregunta: newPregunta.texto_pregunta.trim(),
          descripcion: newPregunta.descripcion.trim() || null,
          tipo_votacion: newPregunta.tipo_votacion,
          estado: 'pendiente',
          umbral_aprobacion: newPregunta.umbral_aprobacion ?? null,
          punto_orden_dia_id: newPregunta.punto_orden_dia_id || null,
        })
        .select()
        .single()

      if (error) throw error

      // Crear opciones de la pregunta
      const opcionesInsert = opcionesValidas.map((opcion, index) => ({
        pregunta_id: pregunta.id,
        texto_opcion: opcion.texto_opcion.trim(),
        orden: index + 1,
        color: opcion.color,
      }))

      const { data: opcionesCreadas, error: opcionesError } = await supabase
        .from('opciones_pregunta')
        .insert(opcionesInsert)
        .select()

      if (opcionesError) throw opcionesError

      setPreguntas([...preguntas, pregunta])
      setOpcionesPreguntas({
        ...opcionesPreguntas,
        [pregunta.id]: opcionesCreadas || [],
      })

      setShowNewPregunta(false)
      setNewPregunta({
        texto_pregunta: '',
        descripcion: '',
        tipo_votacion: 'coeficiente',
        umbral_aprobacion: null,
        punto_orden_dia_id: null,
      })
      setOpciones([
        { texto_opcion: 'A favor', orden: 1, color: '#10b981' },
        { texto_opcion: 'En contra', orden: 2, color: '#ef4444' },
        { texto_opcion: 'Me abstengo', orden: 3, color: '#6b7280' },
      ])

      setSuccessMessage('Pregunta agregada exitosamente')
      setTimeout(() => setSuccessMessage(''), 3000)
    } catch (error: any) {
      console.error('Error creating pregunta:', error)
      toast.error('Error al crear la pregunta: ' + error.message)
    } finally {
      setSavingPregunta(false)
    }
  }

  const handleDeletePregunta = async () => {
    if (!deletingPregunta) return

    setDeleting(true)
    try {
      const { error } = await supabase.from('preguntas').delete().eq('id', deletingPregunta.id)

      if (error) throw error

      setPreguntas(preguntas.filter((p) => p.id !== deletingPregunta.id))
      setDeletingPregunta(null)
      setSuccessMessage('Pregunta eliminada')
      setTimeout(() => setSuccessMessage(''), 3000)
    } catch (error: any) {
      console.error('Error deleting pregunta:', error)
      setDeletingPregunta(null)
      toast.error(
        error.code === 'P0001' ? error.message : 'No se pudo eliminar la pregunta. Intenta de nuevo.'
      )
    } finally {
      setDeleting(false)
    }
  }

  const handleChangeEstadoPregunta = async (
    preguntaId: string,
    nuevoEstado: 'pendiente' | 'abierta' | 'cerrada'
  ) => {
    try {
      // Compatibilidad: datos antiguos podían tener verificacion_pregunta_id; al cerrar esa pregunta se cierra la verificación.
      const cerramosVerificacion =
        nuevoEstado === 'cerrada' &&
        asamblea?.verificacion_asistencia_activa &&
        asamblea?.verificacion_pregunta_id === preguntaId
      if (cerramosVerificacion) {
        const { error: errVer } = await supabase
          .from('asambleas')
          .update({ verificacion_asistencia_activa: false, verificacion_pregunta_id: null })
          .eq('id', asamblea.id)
        if (errVer) {
          toast.error('No se pudo cerrar la verificación: ' + (errVer.message ?? 'Error'))
          return
        }
        setAsamblea({
          ...asamblea,
          verificacion_asistencia_activa: false,
          verificacion_pregunta_id: null,
        })
      }

      const { error } = await supabase.from('preguntas').update({ estado: nuevoEstado }).eq('id', preguntaId)

      if (error) throw error

      setPreguntas(preguntas.map((p) => (p.id === preguntaId ? { ...p, estado: nuevoEstado } : p)))

      if (nuevoEstado === 'abierta' || nuevoEstado === 'cerrada') {
        await fetch('/api/dashboard/quorum-presencia', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            asamblea_id: asamblea?.id,
            pregunta_id: preguntaId,
            snapshot_type: nuevoEstado === 'abierta' ? 'voting_opening' : 'voting_closing',
            force_recalculate: true,
          }),
        }).catch(() => {})
      }

      const mensajes = {
        pendiente: 'Pregunta cerrada',
        abierta: asamblea?.acceso_publico
          ? 'Votación abierta. Los propietarios ya pueden votar.'
          : 'Pregunta abierta, pero el acceso está cerrado. Toca «Activar Votación Pública» para que puedan votar.',
        cerrada: 'Votación cerrada',
      }

      setSuccessMessage(mensajes[nuevoEstado])
      setTimeout(
        () => setSuccessMessage(''),
        nuevoEstado === 'abierta' && !asamblea?.acceso_publico ? 9000 : 3000
      )

      // Recargar estadísticas y sesiones cerradas (con override si cerramos verificación para que el chip muestre los datos guardados)
      await loadEstadisticas()
      if (cerramosVerificacion) {
        await loadQuorum(undefined, { verificacion_asistencia_activa: false })
      } else {
        await loadQuorum()
      }
    } catch (error: any) {
      console.error('Error updating estado:', error)
      if (error?.code === 'PT402') setShowModalPlan(true)
      else toast.error('No se pudo cambiar el estado: ' + error.message)
    }
  }

  /** Abrir o reabrir pregunta: la verificación de asistencia es solo general (no se asocia a la pregunta). */
  const handleAbrirPreguntaClick = (preguntaId: string) => {
    handleChangeEstadoPregunta(preguntaId, 'abierta')
  }

  const handleArchivarPregunta = async (preguntaId: string) => {
    if (
      (estadisticasMeta[preguntaId]?.total_votos ?? 0) > 0 &&
      !window.confirm(
        'Esta pregunta ya tiene votos. Si la archivas, su resultado no saldrá en el acta. Puedes desarchivarla después. ¿Continuar?'
      )
    )
      return
    setArchivingPreguntaId(preguntaId)
    try {
      const { error } = await supabase.from('preguntas').update({ is_archived: true }).eq('id', preguntaId)
      if (error) throw error
      setPreguntas((prev) => prev.map((p) => (p.id === preguntaId ? { ...p, is_archived: true } : p)))
      toast.success('Pregunta archivada. No aparecerá en el acta final.')
      await loadEstadisticas()
      await loadQuorum()
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al archivar')
    } finally {
      setArchivingPreguntaId(null)
    }
  }

  const handleDesarchivarPregunta = async (preguntaId: string) => {
    setArchivingPreguntaId(preguntaId)
    try {
      const { error } = await supabase.from('preguntas').update({ is_archived: false }).eq('id', preguntaId)
      if (error) throw error
      setPreguntas((prev) => prev.map((p) => (p.id === preguntaId ? { ...p, is_archived: false } : p)))
      toast.success('Pregunta restaurada al orden del día.')
      await loadEstadisticas()
      await loadQuorum()
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al desarchivar')
    } finally {
      setArchivingPreguntaId(null)
    }
  }

  const puntosOrdenSorted = useMemo(
    () => [...puntosOrdenDia].sort((a, b) => a.orden - b.orden),
    [puntosOrdenDia]
  )

  const handleAgregarPuntoOrden = async () => {
    if (!nuevoPuntoTitulo.trim()) {
      toast.error('El título del punto es obligatorio')
      return
    }
    if (!params.id || !asamblea) return
    setSavingPuntoOrden(true)
    try {
      const nextOrden =
        puntosOrdenSorted.length > 0 ? Math.max(...puntosOrdenSorted.map((p) => p.orden)) + 1 : 1
      const { data, error } = await supabase
        .from('puntos_orden_dia')
        .insert({
          asamblea_id: params.id,
          orden: nextOrden,
          titulo: nuevoPuntoTitulo.trim(),
          descripcion: nuevoPuntoDesc.trim() || null,
        })
        .select()
        .single()
      if (error) throw error
      if (data) setPuntosOrdenDia((prev) => [...prev, data as PuntoOrdenDia])
      setNuevoPuntoTitulo('')
      setNuevoPuntoDesc('')
      toast.success('Punto agregado al orden del día')
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al crear el punto'
      toast.error(msg)
    } finally {
      setSavingPuntoOrden(false)
    }
  }

  const handleEliminarPuntoOrden = async (punto: PuntoOrdenDia) => {
    if (!window.confirm(`¿Eliminar el punto «${punto.titulo}»? Las preguntas asociadas quedarán sin punto.`))
      return
    try {
      const { error } = await supabase.from('puntos_orden_dia').delete().eq('id', punto.id)
      if (error) throw error
      setPuntosOrdenDia((prev) => prev.filter((p) => p.id !== punto.id))
      setPreguntas((prev) =>
        prev.map((p) => (p.punto_orden_dia_id === punto.id ? { ...p, punto_orden_dia_id: null } : p))
      )
      if (asamblea?.punto_orden_dia_actual_id === punto.id) {
        const { error: e2 } = await supabase
          .from('asambleas')
          .update({ punto_orden_dia_actual_id: null })
          .eq('id', params.id)
        if (!e2) setAsamblea((prev) => (prev ? { ...prev, punto_orden_dia_actual_id: null } : prev))
      }
      toast.success('Punto eliminado')
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al eliminar'
      toast.error(msg)
    }
  }

  const handleMoverPuntoOrden = async (puntoId: string, dir: 'up' | 'down') => {
    const sorted = [...puntosOrdenSorted]
    const i = sorted.findIndex((p) => p.id === puntoId)
    const j = dir === 'up' ? i - 1 : i + 1
    if (i < 0 || j < 0 || j >= sorted.length) return
    const a = sorted[i]
    const b = sorted[j]
    try {
      const { error: e1 } = await supabase.from('puntos_orden_dia').update({ orden: b.orden }).eq('id', a.id)
      if (e1) throw e1
      const { error: e2 } = await supabase.from('puntos_orden_dia').update({ orden: a.orden }).eq('id', b.id)
      if (e2) throw e2
      setPuntosOrdenDia((prev) =>
        prev.map((p) => {
          if (p.id === a.id) return { ...p, orden: b.orden }
          if (p.id === b.id) return { ...p, orden: a.orden }
          return p
        })
      )
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al reordenar'
      toast.error(msg)
    }
  }

  const handleSetPuntoSesionActual = async (puntoId: string | null) => {
    if (!asamblea || !params.id) return
    setPuntoActualizando(true)
    try {
      const { error } = await supabase
        .from('asambleas')
        .update({ punto_orden_dia_actual_id: puntoId })
        .eq('id', params.id)
      if (error) throw error
      setAsamblea({ ...asamblea, punto_orden_dia_actual_id: puntoId ?? null })
      toast.success(puntoId ? 'Punto actual de la sesión actualizado' : 'Sin punto marcado como actual')
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al actualizar'
      toast.error(msg)
    } finally {
      setPuntoActualizando(false)
    }
  }

  const handlePuntoSesionStep = (dir: 'prev' | 'next') => {
    const sorted = puntosOrdenSorted
    if (sorted.length === 0) return
    const curId = asamblea?.punto_orden_dia_actual_id ?? null
    const idx = curId ? sorted.findIndex((p) => p.id === curId) : -1
    const j = dir === 'next' ? (idx < 0 ? 0 : idx + 1) : idx <= 0 ? -1 : idx - 1
    if (j < 0 || j >= sorted.length) {
      void handleSetPuntoSesionActual(null)
      return
    }
    void handleSetPuntoSesionActual(sorted[j].id)
  }

  const handleGuardarEdicionPunto = async () => {
    if (!puntoEditando) return
    if (!editPuntoTitulo.trim()) {
      toast.error('El título es obligatorio')
      return
    }
    setSavingEditPunto(true)
    try {
      const { error } = await supabase
        .from('puntos_orden_dia')
        .update({
          titulo: editPuntoTitulo.trim(),
          descripcion: editPuntoDesc.trim() || null,
        })
        .eq('id', puntoEditando.id)
      if (error) throw error
      setPuntosOrdenDia((prev) =>
        prev.map((p) =>
          p.id === puntoEditando.id
            ? { ...p, titulo: editPuntoTitulo.trim(), descripcion: editPuntoDesc.trim() || null }
            : p
        )
      )
      setPuntoEditando(null)
      toast.success('Punto actualizado')
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al guardar'
      toast.error(msg)
    } finally {
      setSavingEditPunto(false)
    }
  }

  const addOpcion = () => {
    setOpciones([...opciones, { texto_opcion: '', orden: opciones.length + 1, color: '#6366f1' }])
  }

  const removeOpcion = (index: number) => {
    if (opciones.length <= 2) {
      toast.error('Debes tener al menos 2 opciones')
      return
    }
    setOpciones(opciones.filter((_, i) => i !== index))
  }

  const updateOpcion = (index: number, field: keyof OpcionPregunta, value: string | number) => {
    const newOpciones = [...opciones]
    newOpciones[index] = { ...newOpciones[index], [field]: value }
    setOpciones(newOpciones)
  }

  const updateEditOpcion = (index: number, field: keyof OpcionPregunta, value: string | number) => {
    const newOpciones = [...editOpciones]
    newOpciones[index] = { ...newOpciones[index], [field]: value }
    setEditOpciones(newOpciones)
  }

  const addEditOpcion = () => {
    const maxOrden = editOpciones.length > 0 ? Math.max(...editOpciones.map((o) => o.orden)) : 0
    setEditOpciones([...editOpciones, { texto_opcion: '', orden: maxOrden + 1, color: '#6366f1' }])
  }

  const removeEditOpcion = async (index: number) => {
    const op = editOpciones[index]
    if (!editingPregunta) return

    if (editOpciones.length <= 2) {
      toast.error('Debes tener al menos 2 opciones')
      return
    }

    if ((editingPregunta.estado === 'abierta' || editingPregunta.estado === 'cerrada') && op.id) {
      if (
        !window.confirm(
          '¿Eliminar esta opción de respuesta?\n\nSe borrarán también todos los votos registrados para esa opción. Esta acción no se puede deshacer.'
        )
      ) {
        return
      }
      setEliminandoOpcionId(op.id)
      try {
        const res = await fetch('/api/dashboard/eliminar-opcion-pregunta', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ pregunta_id: editingPregunta.id, opcion_id: op.id }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          toast.error(typeof data?.error === 'string' ? data.error : 'No se pudo eliminar la opción')
          return
        }
        setEditOpciones((prev) => prev.filter((_, i) => i !== index))
        setOpcionesPreguntas((prev) => {
          const lista = prev[editingPregunta.id] || []
          return {
            ...prev,
            [editingPregunta.id]: lista.filter((o) => o.id !== op.id),
          }
        })
        toast.success('Opción eliminada. Los votos asociados a esa opción se eliminaron.')
        await loadEstadisticas(preguntas)
      } catch (e) {
        console.error(e)
        toast.error('Error de red al eliminar la opción')
      } finally {
        setEliminandoOpcionId(null)
      }
      return
    }

    setEditOpciones(editOpciones.filter((_, i) => i !== index))
  }

  const handleEditClick = async (pregunta: Pregunta) => {
    setEditingPregunta(pregunta)
    setEditForm({
      texto_pregunta: pregunta.texto_pregunta,
      descripcion: pregunta.descripcion || '',
      tipo_votacion: pregunta.tipo_votacion,
      umbral_aprobacion:
        (pregunta as Pregunta & { umbral_aprobacion?: number | null }).umbral_aprobacion ?? null,
      punto_orden_dia_id: pregunta.punto_orden_dia_id ?? null,
    })

    // Cargar opciones actuales (pendiente: todas editables; abierta/cerrada: existentes solo lectura, se pueden añadir nuevas)
    const opcionesActuales = opcionesPreguntas[pregunta.id] || []
    setEditOpciones(
      opcionesActuales.map((op) => ({
        id: op.id,
        texto_opcion: op.texto_opcion,
        orden: op.orden,
        color: op.color,
      }))
    )
  }

  const handleSaveEdit = async () => {
    if (!editingPregunta) return

    if (!editForm.texto_pregunta.trim()) {
      toast.error('El texto de la pregunta es obligatorio')
      return
    }

    const estadoP = editingPregunta.estado
    const esPendiente = estadoP === 'pendiente'
    const esAbiertaOCerrada = estadoP === 'abierta' || estadoP === 'cerrada'
    const opcionesValidas = editOpciones.filter((o) => o.texto_opcion.trim())
    const nuevasSinId = opcionesValidas.filter((o) => !o.id)

    if (esPendiente && opcionesValidas.length < 2) {
      toast.error('Debes tener al menos 2 opciones de respuesta')
      return
    }

    setSavingEdit(true)
    try {
      const { error: updateError } = await supabase
        .from('preguntas')
        .update({
          texto_pregunta: editForm.texto_pregunta.trim(),
          descripcion: editForm.descripcion.trim() || null,
          tipo_votacion: editForm.tipo_votacion,
          umbral_aprobacion: editForm.umbral_aprobacion ?? null,
          punto_orden_dia_id: editForm.punto_orden_dia_id || null,
        })
        .eq('id', editingPregunta.id)

      if (updateError) throw updateError

      const actualizadasMeta = preguntas.map((p) =>
        p.id === editingPregunta.id
          ? {
              ...p,
              texto_pregunta: editForm.texto_pregunta.trim(),
              descripcion: editForm.descripcion.trim() || '',
              tipo_votacion: editForm.tipo_votacion,
              umbral_aprobacion: editForm.umbral_aprobacion ?? null,
              punto_orden_dia_id: editForm.punto_orden_dia_id || null,
            }
          : p
      )
      setPreguntas(actualizadasMeta)

      if (esPendiente) {
        const { error: deleteError } = await supabase
          .from('opciones_pregunta')
          .delete()
          .eq('pregunta_id', editingPregunta.id)

        if (deleteError) throw deleteError

        const opcionesInsert = opcionesValidas.map((opcion, index) => ({
          pregunta_id: editingPregunta.id,
          texto_opcion: opcion.texto_opcion.trim(),
          orden: index + 1,
          color: opcion.color,
        }))

        const { data: opcionesCreadas, error: opcionesError } = await supabase
          .from('opciones_pregunta')
          .insert(opcionesInsert)
          .select()

        if (opcionesError) throw opcionesError

        setOpcionesPreguntas({
          ...opcionesPreguntas,
          [editingPregunta.id]: opcionesCreadas || [],
        })

        setEditingPregunta(null)
        setSuccessMessage('Pregunta actualizada exitosamente')
        setTimeout(() => setSuccessMessage(''), 3000)
        toast.success('Pregunta y opciones guardadas.')
        await loadEstadisticas(actualizadasMeta)
        return
      }

      if (esAbiertaOCerrada && nuevasSinId.length > 0) {
        const conId = editOpciones.filter((o) => o.id)
        const maxOrden = conId.length > 0 ? Math.max(...conId.map((o) => o.orden)) : 0
        const inserts = nuevasSinId.map((o, i) => ({
          pregunta_id: editingPregunta.id,
          texto_opcion: o.texto_opcion.trim(),
          orden: maxOrden + i + 1,
          color: o.color || '#6366f1',
        }))

        const { data: creadas, error: insErr } = await supabase
          .from('opciones_pregunta')
          .insert(inserts)
          .select()

        if (insErr) throw insErr

        const prevList = opcionesPreguntas[editingPregunta.id] || []
        setOpcionesPreguntas({
          ...opcionesPreguntas,
          [editingPregunta.id]: [...prevList, ...(creadas || [])] as OpcionPregunta[],
        })
        toast.success(
          creadas?.length === 1
            ? 'Se añadió 1 nueva opción de respuesta.'
            : `Se añadieron ${creadas?.length ?? 0} nuevas opciones de respuesta.`
        )
      } else if (esAbiertaOCerrada) {
        toast.success('Pregunta actualizada. La gráfica reflejará el nuevo tipo de votación.')
      }

      setEditingPregunta(null)
      await loadEstadisticas(actualizadasMeta)
    } catch (error: any) {
      console.error('Error updating pregunta:', error)
      toast.error('Error al actualizar la pregunta: ' + error.message)
    } finally {
      setSavingEdit(false)
    }
  }

  const getEstadoPreguntaBadge = (estado: string) => {
    const badges = {
      pendiente: {
        icon: Clock,
        text: 'Pendiente',
        className: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
      },
      abierta: {
        icon: Play,
        text: 'Abierta',
        className: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
      },
      cerrada: {
        icon: CheckCircle2,
        text: 'Cerrada',
        className: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
      },
    }
    const badge = badges[estado as keyof typeof badges]
    const Icon = badge.icon
    return (
      <span
        className={`inline-flex items-center px-2 py-1 rounded-sm text-xs font-medium ${badge.className}`}
      >
        <Icon className="w-3 h-3 mr-1" />
        {badge.text}
      </span>
    )
  }

  const handleChangeEstadoAsamblea = async (nuevoEstado: 'borrador' | 'activa' | 'finalizada') => {
    if (!asamblea) return
    if (nuevoEstado === 'activa' && !asamblea.is_demo) {
      const total = quorum?.total_unidades ?? 0
      const suma = quorum?.coeficiente_total ?? 0
      if (total === 0) {
        toast.error('Primero carga las unidades del conjunto: sin ellas nadie podrá votar.')
        return
      }
      const aviso = sumaCoeficientesValida(suma)
        ? ''
        : `Los coeficientes suman ${suma.toFixed(2)}% y deberían sumar 100%: el quórum y los resultados saldrán mal.\n\n`
      if (
        !window.confirm(
          `${aviso}¿Activar la asamblea? Se crea el código para votar. Podrás hacer cambios hasta ${ventanaGraciaDias} días después de la reunión; luego se cierra sola.`
        )
      )
        return
    }

    try {
      const payload: { estado: string; activated_at?: string; pago_realizado?: boolean } = {
        estado: nuevoEstado,
      }
      if (nuevoEstado === 'activa') {
        payload.activated_at = new Date().toISOString()
        payload.pago_realizado = true
      }
      const { error } = await supabase.from('asambleas').update(payload).eq('id', asamblea.id)

      if (error) throw error

      const updated = {
        ...asamblea,
        estado: nuevoEstado,
        activated_at: payload.activated_at ?? asamblea.activated_at,
        pago_realizado: nuevoEstado === 'activa' ? true : asamblea.pago_realizado,
      }
      setAsamblea(updated)
      if (nuevoEstado === 'activa') {
        await fetch('/api/dashboard/quorum-presencia', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            asamblea_id: asamblea.id,
            snapshot_type: 'assembly_opening',
            force_recalculate: true,
          }),
        }).catch(() => {})
      }
      setSuccessMessage(`Asamblea ${nuevoEstado === 'activa' ? 'activada' : 'actualizada'}`)
      setTimeout(() => setSuccessMessage(''), 3000)
      if (nuevoEstado === 'activa') setShowModalAsambleaActivada(true)
    } catch (error: any) {
      console.error('Error updating estado:', error)
      if (error?.code === 'PT402') setShowModalPlan(true)
      else toast.error('No se pudo cambiar el estado: ' + error.message)
    }
  }

  const cierraEn = cierreAutomatico(asamblea?.activated_at, asamblea?.fecha, ventanaGraciaDias)
  const horasGracia = ventanaGraciaDias * 24
  const withinGracePeriod =
    asamblea?.estado === 'activa'
      ? // Para sandbox: si por algún motivo `activated_at` viene vacío,
        // no bloquear edición; asumimos que está dentro de la gracia.
        asamblea.is_demo === true && !asamblea.activated_at
        ? true
        : cierraEn !== null && Date.now() < cierraEn
      : false
  // Solo lectura cuando está finalizada (o en demo según reglas). Mientras esté activa se puede editar; al vencer la ventana se cierra automáticamente.
  const isReadOnlyStructure = asamblea
    ? asamblea.estado === 'finalizada' ||
      (asamblea.is_demo && asamblea.estado === 'activa' && !withinGracePeriod)
    : false
  // Acta disponible: si está activa (y se pagó o es demo) o si está finalizada (siempre se puede descargar el acta final)
  const actaDisponible =
    asamblea &&
    (asamblea.estado === 'finalizada' ||
      (asamblea.estado === 'activa' && (asamblea.pago_realizado === true || asamblea.is_demo === true)))

  const handleFinalizarAsamblea = async () => {
    if (!asamblea || asamblea.is_demo) return
    setFinalizando(true)
    try {
      await supabase
        .rpc('cerrar_sesiones_verificacion_abiertas', { p_asamblea_id: asamblea.id })
        .then(() => {})
      await supabase
        .from('preguntas')
        .update({ estado: 'cerrada' })
        .eq('asamblea_id', asamblea.id)
        .eq('estado', 'abierta')
      if (asamblea.acceso_publico) {
        await supabase.rpc('desactivar_votacion_publica', { p_asamblea_id: asamblea.id }).then(() => {})
      }
      const { error } = await supabase
        .from('asambleas')
        .update({
          estado: 'finalizada',
          verificacion_asistencia_activa: false,
          verificacion_pregunta_id: null,
          token_delegado: null,
        })
        .eq('id', asamblea.id)
      if (error) throw error
      setAsamblea({
        ...asamblea,
        estado: 'finalizada',
        acceso_publico: false,
        verificacion_asistencia_activa: false,
        verificacion_pregunta_id: null,
        token_delegado: null,
      })
      setPreguntas((prev) => prev.map((p) => (p.estado === 'abierta' ? { ...p, estado: 'cerrada' } : p)))
      await fetch('/api/dashboard/quorum-presencia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asamblea_id: asamblea.id,
          snapshot_type: 'assembly_closing',
          force_recalculate: true,
        }),
      }).catch(() => {})
      setShowModalConfirmarFinalizar(false)
      setSuccessMessage('Asamblea finalizada. El acta definitiva queda disponible para descarga.')
      setTimeout(() => setSuccessMessage(''), 7000)
      // Certificar acta en blockchain y dar feedback al usuario
      try {
        const certRes = await fetch('/api/dashboard/acta-certificar-blockchain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ asamblea_id: asamblea.id }),
        })
        const certData = await certRes.json().catch(() => ({}))
        if (!certRes.ok) {
          toast.error(certData?.error ?? 'Error al certificar el acta en blockchain.')
        } else if (!certData.skipped) {
          toast.success('Certificado .ots generado. Descárgalo desde la página del acta.')
        }
      } catch (_) {
        toast.error(
          'No se pudo conectar con el servidor de certificación. Intenta descargar el certificado más tarde desde la página del acta.'
        )
      }
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al finalizar')
    } finally {
      setFinalizando(false)
    }
  }

  const handleReabrirAsamblea = async () => {
    if (!asamblea || asamblea.estado !== 'finalizada' || asamblea.is_demo) return
    setReabriendo(true)
    try {
      const res = await fetch('/api/dashboard/reabrir-asamblea', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ asamblea_id: asamblea.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error ?? 'Error al reabrir')
        return
      }
      setShowModalConfirmarReabrir(false)
      if (data.tokens_restantes != null) setTokensDisponibles(Math.max(0, Number(data.tokens_restantes)))
      setAsamblea((prev) =>
        prev
          ? {
              ...prev,
              estado: 'activa',
              activated_at: data.activated_at ?? new Date().toISOString(),
              pago_realizado: true,
            }
          : null
      )
      setSuccessMessage(
        plan
          ? 'Asamblea reabierta.'
          : 'Asamblea reabierta. No se cobró tokens al reabrir; el consumo por unidad vuelve al aceptar privacidad en la sesión pública.'
      )
      setTimeout(() => setSuccessMessage(''), 6000)
      loadData()
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al reabrir la asamblea')
    } finally {
      setReabriendo(false)
    }
  }

  const handleSandboxUnidadesChange = async (usarReales: boolean) => {
    if (!asamblea?.is_demo || sandboxToggleLoading) return
    if (asamblea.sandbox_usar_unidades_reales === usarReales) return
    setSandboxToggleLoading(true)
    try {
      const res = await fetch('/api/dashboard/sandbox-unidades-reales', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ asamblea_id: asamblea.id, sandbox_usar_unidades_reales: usarReales }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data?.error || 'Error al cambiar modo')
        return
      }
      setAsamblea({ ...asamblea, sandbox_usar_unidades_reales: usarReales })
      await loadQuorum({ ...asamblea, sandbox_usar_unidades_reales: usarReales })
      await loadEstadisticas()
      toast.success(
        usarReales
          ? 'Ahora la simulación usa las unidades reales del conjunto.'
          : 'Ahora la simulación usa las 10 unidades de demostración.'
      )
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al actualizar')
    } finally {
      setSandboxToggleLoading(false)
    }
  }

  const cargarStatsVerificacion = async (override?: { verificacion_asistencia_activa: boolean }) => {
    if (!asamblea?.id) return
    const verifActiva = override
      ? !!override.verificacion_asistencia_activa
      : !!asamblea.verificacion_asistencia_activa
    if (verifActiva) {
      const { data } = await supabase.rpc('calcular_verificacion_quorum', {
        p_asamblea_id: asamblea.id,
        p_pregunta_id: null,
        p_solo_sesion_actual: true,
      })
      if (data?.length) {
        const v = data[0]
        setStatsVerificacion({
          total_verificados: Number(v.total_verificados) || 0,
          coeficiente_verificado: Number(v.coeficiente_verificado) || 0,
          porcentaje_verificado: Number(v.porcentaje_verificado) || 0,
          quorum_alcanzado: !!v.quorum_alcanzado,
        })
      } else {
        // Verificación activa = sesión nueva en curso; si no hay datos aún, debe iniciar en 0
        // (evita parpadeo mostrando temporalmente la última sesión cerrada).
        setStatsVerificacion({
          total_verificados: 0,
          coeficiente_verificado: 0,
          porcentaje_verificado: 0,
          quorum_alcanzado: false,
        })
      }
    } else {
      const { data: sesionesData } = await supabase
        .from('verificacion_asamblea_sesiones')
        .select('total_verificados, coeficiente_verificado, porcentaje_verificado, quorum_alcanzado')
        .eq('asamblea_id', asamblea.id)
        .is('pregunta_id', null)
        .not('cierre_at', 'is', null)
        .order('cierre_at', { ascending: false })
        .limit(1)
      if (sesionesData?.length) {
        const s = sesionesData[0] as {
          total_verificados?: number
          coeficiente_verificado?: number
          porcentaje_verificado?: number
          quorum_alcanzado?: boolean
        }
        setStatsVerificacion({
          total_verificados: Number(s.total_verificados) ?? 0,
          coeficiente_verificado: Number(s.coeficiente_verificado) ?? 0,
          porcentaje_verificado: Number(s.porcentaje_verificado) ?? 0,
          quorum_alcanzado: !!s.quorum_alcanzado,
        })
      } else {
        setStatsVerificacion({
          total_verificados: 0,
          coeficiente_verificado: 0,
          porcentaje_verificado: 0,
          quorum_alcanzado: false,
        })
      }
    }
  }

  const refrescarAvance = async () => {
    if (!asamblea?.id || refrescandoAvance) return
    setRefrescandoAvance(true)
    try {
      await loadQuorum()
      await loadEstadisticas(preguntas)
      await cargarStatsVerificacion()
    } catch (e) {
      console.error('Error al refrescar avance:', e)
    } finally {
      setRefrescandoAvance(false)
    }
  }

  const eliminarEntradaHistorialQuorum = async (sesionId: string) => {
    if (!asamblea?.id || asamblea.estado !== 'activa') return
    if (
      !window.confirm(
        '¿Eliminar este registro de quórum? Hazlo solo si se tomó por error: no se puede deshacer y ya no saldrá en el acta.'
      )
    ) {
      return
    }
    setEliminandoSesionQuorumId(sesionId)
    try {
      const res = await fetch('/api/dashboard/eliminar-sesion-quorum-historial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ asamblea_id: asamblea.id, sesion_id: sesionId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(typeof data?.error === 'string' ? data.error : 'No se pudo eliminar la entrada')
        return
      }
      toast.success('Entrada eliminada del historial')
      await loadQuorum()
      await cargarStatsVerificacion()
    } catch (e) {
      console.error(e)
      toast.error('Error de red al eliminar')
    } finally {
      setEliminandoSesionQuorumId(null)
    }
  }

  const AVISO_REABRIR_QUORUM_OMITIR_KEY = 'asambleas_quorum_reabrir_aviso_omitir'

  const handleToggleVerificacion = async () => {
    if (!asamblea || togglingVerif) return
    setTogglingVerif(true)
    try {
      const nuevoValor = !asamblea.verificacion_asistencia_activa
      const res = await fetch('/api/dashboard/toggle-verificacion-asistencia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ asamblea_id: asamblea.id, activar: nuevoValor }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error('No se pudo actualizar la verificación: ' + (data?.error || 'Error en el servidor'))
        return
      }
      const updatedRow = data as {
        verificacion_asistencia_activa?: boolean
        verificacion_pregunta_id?: string | null
      }
      if (updatedRow) {
        setAsamblea({
          ...asamblea,
          verificacion_asistencia_activa: !!updatedRow.verificacion_asistencia_activa,
          verificacion_pregunta_id: updatedRow.verificacion_pregunta_id ?? null,
        })
      } else {
        setAsamblea({
          ...asamblea,
          verificacion_asistencia_activa: nuevoValor,
          verificacion_pregunta_id: null,
        })
      }
      const verifOverride = { verificacion_asistencia_activa: !!updatedRow?.verificacion_asistencia_activa }
      await cargarStatsVerificacion(verifOverride)
      // Al cerrar verificación: forzar override para que loadQuorum use sesiones cerradas (estado React puede ir retrasado)
      await loadQuorum(undefined, verifOverride)
    } finally {
      setTogglingVerif(false)
    }
  }

  const onActivarVerificacionClick = () => {
    if (asamblea?.verificacion_asistencia_activa) {
      handleToggleVerificacion()
      return
    }
    if (
      typeof window !== 'undefined' &&
      window.localStorage.getItem(AVISO_REABRIR_QUORUM_OMITIR_KEY) === '1'
    ) {
      handleToggleVerificacion()
      return
    }
    setNoVolverMostrarAvisoQuorum(false)
    setShowModalAvisoReabrirQuorum(true)
  }

  const confirmarAvisoReabrirQuorum = () => {
    if (noVolverMostrarAvisoQuorum && typeof window !== 'undefined') {
      window.localStorage.setItem(AVISO_REABRIR_QUORUM_OMITIR_KEY, '1')
    }
    setShowModalAvisoReabrirQuorum(false)
    handleToggleVerificacion()
  }

  const generarTokenDelegado = async () => {
    if (generandoToken || !asamblea) return
    setGenerandoToken(true)
    try {
      const res = await fetch('/api/delegado/configurar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asamblea_id: asamblea.id }),
      })
      const data = await res.json()
      if (data?.ok && data?.token) setAsamblea({ ...asamblea, token_delegado: data.token })
    } finally {
      setGenerandoToken(false)
    }
  }

  const revocarTokenDelegado = async () => {
    if (generandoToken || !asamblea) return
    setGenerandoToken(true)
    try {
      const res = await fetch('/api/delegado/configurar', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asamblea_id: asamblea.id }),
      })
      const data = await res.json()
      if (data?.ok) setAsamblea({ ...asamblea, token_delegado: null })
    } finally {
      setGenerandoToken(false)
    }
  }

  const copiarEnlaceDelegado = async () => {
    if (!urlDelegado) return
    try {
      await navigator.clipboard.writeText(urlDelegado)
      setCopiadoToken(true)
      setTimeout(() => setCopiadoToken(false), 2000)
    } catch {
      /* ignore */
    }
  }

  const handleReiniciarSimulacion = async () => {
    if (!asamblea?.is_demo) return
    setReiniciandoDemo(true)
    try {
      const preguntaIds = preguntas.map((p) => p.id)
      if (preguntaIds.length > 0) {
        const { error: votosError } = await supabase.from('votos').delete().in('pregunta_id', preguntaIds)
        if (votosError) throw votosError
      }
      const { error: quorumError } = await supabase
        .from('quorum_asamblea')
        .delete()
        .eq('asamblea_id', asamblea.id)
      if (quorumError) console.warn('quorum_asamblea delete:', quorumError)
      setShowModalConfirmarReiniciarDemo(false)
      toast.success('Simulación reiniciada. Los votos se han borrado; puedes votar de nuevo.')
      await loadQuorum()
      await loadEstadisticas()
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al reiniciar simulación')
    } finally {
      setReiniciandoDemo(false)
    }
  }

  const openEditFechaModal = () => {
    if (!asamblea?.fecha) return
    const d = new Date(asamblea.fecha)
    const dosCifras = (n: number) => String(n).padStart(2, '0')
    setEditFechaValue(`${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`)
    const h = d.getHours()
    const m = d.getMinutes()
    setEditHoraValue(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`)
    setShowEditFechaModal(true)
  }

  const handleConfirmarCambioFecha = async () => {
    if (!asamblea || !editFechaValue.trim()) return
    setSavingFecha(true)
    try {
      // Construir fecha/hora en hora local del usuario y guardar como UTC para que se muestre correctamente
      const hora = (editHoraValue.trim() || '10:00').slice(0, 5) // HH:mm
      const localDate = new Date(editFechaValue + 'T' + hora + ':00')
      const fechaHora = localDate.toISOString()
      const { error } = await supabase.from('asambleas').update({ fecha: fechaHora }).eq('id', asamblea.id)
      if (error) throw error
      setAsamblea({ ...asamblea, fecha: fechaHora })
      setShowConfirmFechaModal(false)
      setShowEditFechaModal(false)
      toast.success('Fecha actualizada')
    } catch (e: any) {
      toast.error(e?.message ?? 'Error al actualizar la fecha')
    } finally {
      setSavingFecha(false)
    }
  }

  const formatFecha = (fecha: string) => {
    return new Date(fecha).toLocaleDateString('es-CO', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const getMensajeVotacion = (): string => {
    if (!asamblea) return ''
    const url = asamblea.codigo_acceso
      ? buildPublicVotarUrl(asamblea.codigo_acceso)
      : asamblea.url_publica || ''
    if (!url) return ''
    const defaultTemplate = `🗳️ VOTACIÓN VIRTUAL ACTIVA

Asamblea: {asamblea}
Conjunto: {conjunto}
Fecha: {fecha}

👉 Vota aquí:
{url}

⚠️ Necesitas tu email registrado en el conjunto.

Tu participación es importante. 🏠`
    const t = plantillaMensajeInvitacion || defaultTemplate
    return t
      .replace(/\{asamblea\}/gi, asamblea.nombre || 'Asamblea')
      .replace(/\{fecha\}/gi, formatFecha(asamblea.fecha))
      .replace(/\{url\}/gi, url)
      .replace(/\{conjunto\}/gi, 'Conjunto')
  }

  const getEstadoBadge = (estado: string) => {
    const badges = {
      borrador: {
        icon: Edit,
        text: 'Borrador',
        className: 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300',
      },
      activa: {
        icon: CheckCircle2,
        text: 'Activa',
        className: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      },
      finalizada: {
        icon: Clock,
        text: 'Finalizada',
        className: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
      },
    }
    const badge = badges[estado as keyof typeof badges]
    const Icon = badge.icon
    return (
      <span
        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${badge.className}`}
      >
        <Icon className="w-3 h-3 mr-1" />
        {badge.text}
      </span>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Cargando asamblea...</p>
        </div>
      </div>
    )
  }

  if (!asamblea) return null

  const isDemo = asamblea.is_demo === true
  const sandboxMaxPreguntas = 3
  const maxPreguntasParaUI = isDemo ? sandboxMaxPreguntas : planLimits.max_preguntas_por_asamblea
  // Sandbox: por defecto unidades demo; si sandbox_usar_unidades_reales entonces unidades reales del conjunto
  const soloUnidadesDemo = shouldUseDemoUnits(isDemo, asamblea.sandbox_usar_unidades_reales)
  const timerEnabled = asamblea.participacion_timer_enabled ?? true

  return (
    <div className="min-h-screen bg-linear-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
      {isDemo && <StickyBanner />}
      {/* Header */}
      <header className="bg-white dark:bg-gray-800 shadow-xs border-b border-gray-200 dark:border-gray-700 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 min-w-0">
          <Breadcrumbs
            items={[
              { label: 'Dashboard', href: '/dashboard' },
              { label: 'Asambleas', href: '/dashboard/asambleas' },
              { label: asamblea.nombre },
            ]}
            className="mb-2"
          />
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between min-w-0">
            <div className="flex items-center space-x-4 min-w-0 shrink-0">
              <Link
                href="/dashboard/asambleas"
                className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors shrink-0"
              >
                <ArrowLeft className="w-6 h-6" />
                <span className="sr-only">Volver</span>
              </Link>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white truncate">
                  {asamblea.nombre}
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {preguntas.length} pregunta{preguntas.length !== 1 ? 's' : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto min-w-0">
              <AdminThemeToggle />
              {/* 1. Configuración: acceso a unidades */}
              {asamblea.organization_id && (
                <Link
                  href={
                    isReadOnlyStructure
                      ? '#'
                      : `/dashboard/unidades?volver_asamblea=${params.id}&conjunto_id=${asamblea.organization_id}`
                  }
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-sm font-medium transition-colors shrink-0 ${isReadOnlyStructure ? 'pointer-events-none opacity-60 text-gray-500 dark:text-gray-500' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                  title={
                    isReadOnlyStructure
                      ? 'Estructura congelada (solo lectura)'
                      : 'Ir a configurar unidades (propietarios, contacto) y volver a esta asamblea'
                  }
                >
                  <Building2 className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Configurar unidades</span>
                  <span className="sm:hidden">Unidades</span>
                </Link>
              )}
              <Link
                href={`/dashboard/configuracion?volver_asamblea=${params.id}#asamblea`}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-sm font-medium transition-colors shrink-0 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                title="Ir a Configuración y volver rápido a esta asamblea"
              >
                <Settings2 className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Configuración</span>
                <span className="sm:hidden">Config</span>
              </Link>

              {/* 2. Estados: billetera y badges */}
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {plan ? (
                  <PlanBadge plan={plan} />
                ) : (
                  <div className="flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-700/50 px-3 py-2 border border-slate-200 dark:border-slate-600">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Billetera:</span>
                    <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                      {tokensDisponibles} tokens (créditos)
                    </span>
                    {costoOperacion > 0 && (
                      <span
                        className="text-xs text-slate-500 dark:text-slate-400"
                        title="Unidades del conjunto (referencia de consumo)"
                      >
                        ({costoOperacion} u.)
                      </span>
                    )}
                  </div>
                )}
                {asamblea.pago_realizado && !plan && (
                  <span
                    className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 shrink-0"
                    title="Asamblea Pagada / Acceso Total"
                  >
                    <CheckCircle2 className="w-3 h-3 mr-1 shrink-0" />
                    <span className="hidden sm:inline">Asamblea Pagada / Acceso Total</span>
                    <span className="sm:hidden">Pagada</span>
                  </span>
                )}
                {getEstadoBadge(asamblea.estado)}
                {asamblea.estado === 'finalizada' && actaDisponible && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 shrink-0"
                    title="Acta lista para descarga"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Acta Lista para Descarga</span>
                    <span className="sm:hidden">Acta lista</span>
                  </span>
                )}
              </div>

              {/* 3. Ayuda: guías */}
              <div className="flex items-center gap-2 shrink-0">
                {!plan && (
                  <button
                    type="button"
                    onClick={() => setGuiaModalOpen(true)}
                    className="inline-flex items-center gap-2.5 pl-2 pr-4 py-2 rounded-full border border-slate-300/90 dark:border-slate-600 bg-slate-50/90 dark:bg-slate-900/80 text-gray-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-sm font-medium shadow-xs"
                    title="Guía: acceso público, tokens (créditos) y cobro"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-inner">
                      <HelpCircle className="w-4 h-4" aria-hidden />
                    </span>
                    <span className="hidden sm:inline">Guía: acceso y tokens</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGuiaAsambleaModal(true)}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors text-sm"
                  title="Qué hace cada panel: Quórum, Preguntas, Poderes"
                >
                  <Users className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span className="hidden sm:inline">Guía paneles</span>
                </button>
              </div>

              {/* 4. Acciones principales según estado */}
              {asamblea.estado === 'borrador' && (
                <div className="flex flex-col gap-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
                    Activa la asamblea para generar el acta y el código de acceso.{' '}
                    {!plan
                      ? 'Los tokens se consumen cuando los votantes aceptan privacidad en la sesión (las primeras 5 unidades distintas en la sesión no generan cobro).'
                      : plan.activo
                        ? ''
                        : 'Necesitas el plan anual vigente: actívalo en el panel principal.'}
                  </p>
                  <Button
                    onClick={() => handleChangeEstadoAsamblea('activa')}
                    className="bg-green-600 hover:bg-green-700 shrink-0"
                  >
                    <Play className="w-4 h-4 sm:mr-2 shrink-0" />
                    <span className="hidden sm:inline">Activar asamblea</span>
                    <span className="sm:hidden">Activar</span>
                  </Button>
                </div>
              )}
              {asamblea.estado === 'finalizada' && actaDisponible ? (
                <Link href={`/dashboard/asambleas/${params.id}/acta`} className="shrink-0">
                  <Button
                    variant="outline"
                    className="border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 w-full sm:w-auto"
                  >
                    <FileText className="w-4 h-4 sm:mr-2 shrink-0" />
                    <span className="hidden sm:inline">Descargar acta de la votación</span>
                    <span className="sm:hidden">Acta</span>
                  </Button>
                </Link>
              ) : (
                asamblea.estado === 'borrador' && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Activa la asamblea para habilitar la generación del acta y el código de votación.
                  </p>
                )
              )}
              {asamblea.estado === 'activa' && !isDemo && (
                <Button
                  variant="outline"
                  onClick={() => setShowModalConfirmarFinalizar(true)}
                  className="border-amber-300 dark:border-amber-600 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 shrink-0"
                  title="Cerrar la asamblea de forma permanente (solo lectura)"
                >
                  <Clock className="w-4 h-4 sm:mr-2 shrink-0" />
                  <span className="hidden sm:inline">Finalizar Asamblea</span>
                  <span className="sm:hidden">Finalizar</span>
                </Button>
              )}
              {asamblea.estado === 'finalizada' && !isDemo && (
                <Button
                  variant="outline"
                  onClick={() => setShowModalConfirmarReabrir(true)}
                  className="border-green-300 dark:border-green-600 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 shrink-0"
                  title="Reabrir la asamblea para permitir votaciones de nuevo"
                >
                  <Play className="w-4 h-4 sm:mr-2 shrink-0" />
                  <span className="hidden sm:inline">Reabrir asamblea</span>
                  <span className="sm:hidden">Reabrir</span>
                </Button>
              )}
              {(asamblea.estado === 'activa' || asamblea.estado === 'finalizada') && isDemo && (
                <Button
                  variant="outline"
                  onClick={() => setShowModalConfirmarReiniciarDemo(true)}
                  className="border-amber-300 dark:border-amber-600 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 shrink-0"
                  title="Borrar votos y repetir la simulación"
                >
                  <Play className="w-4 h-4 sm:mr-2 shrink-0" />
                  <span className="hidden sm:inline">Reiniciar Simulación</span>
                  <span className="sm:hidden">Reiniciar</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </header>

      {asamblea.estado === 'activa' && !isReadOnlyStructure && (
        <BarraPregunta
          preguntas={preguntas.filter((p) => !p.is_archived).sort((a, b) => a.orden - b.orden)}
          quorumPct={quorumPresencia ? Number(quorumPresencia.quorumPercentage) || 0 : null}
          onAbrir={handleAbrirPreguntaClick}
          onCerrar={(id) => void handleChangeEstadoPregunta(id, 'cerrada')}
        />
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-28 lg:pb-8 min-w-0 overflow-x-hidden">
        {successMessage && (
          <Alert className="mb-6 bg-green-50 border-green-200 dark:bg-green-900/20 dark:border-green-800">
            <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
            <AlertDescription className="text-green-800 dark:text-green-300">
              {successMessage}
            </AlertDescription>
          </Alert>
        )}

        {/* Entorno de pruebas: elegir unidades de demo o reales (no afecta asambleas productivas) */}
        {isDemo && (
          <div className="mb-6 p-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-900/10">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                Entorno de pruebas — Probar con:
              </p>
              <Link
                href={`/dashboard/unidades?volver_asamblea=${asamblea?.id}&conjunto_id=${asamblea?.organization_id}`}
                className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-100 flex items-center gap-1"
              >
                <Building2 className="w-3.5 h-3.5" />
                Gestionar unidades del conjunto
              </Link>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant={soloUnidadesDemo ? 'default' : 'outline'}
                size="sm"
                disabled={sandboxToggleLoading}
                onClick={() => handleSandboxUnidadesChange(false)}
                className={
                  soloUnidadesDemo
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                }
              >
                {sandboxToggleLoading ? '…' : 'Unidades de demostración (10)'}
              </Button>
              {canUseSandboxReales && (
                <Button
                  variant={!soloUnidadesDemo ? 'default' : 'outline'}
                  size="sm"
                  disabled={sandboxToggleLoading}
                  onClick={() => handleSandboxUnidadesChange(true)}
                  className={
                    !soloUnidadesDemo
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                  }
                >
                  {sandboxToggleLoading ? '…' : 'Unidades reales del conjunto'}
                </Button>
              )}
            </div>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-2">
              {soloUnidadesDemo
                ? canUseSandboxReales
                  ? 'Usando 10 unidades demo (test1@…test10@asambleas.online). Como superadministrador, también puedes cambiar a unidades reales.'
                  : 'Usando 10 unidades demo (test1@…test10@asambleas.online). El modo con unidades reales está disponible solo para superadministrador.'
                : 'Usando las unidades reales del conjunto. Puedes editarlas desde "Gestionar unidades".'}
            </p>
          </div>
        )}

        {/* Panel de Quórum (colapsable; y Asistencia verificada cuando no hay preguntas abiertas y verificación activa) — visible según Config → Asamblea */}
        {prefsAsamblea.mostrar_quorum !== false && (
          <div className="mb-6 bg-linear-to-r from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20 rounded-xl border-2 border-indigo-200 dark:border-indigo-800 overflow-hidden">
            {quorum || soloVerificacionActiva ? (
              <>
                <button
                  type="button"
                  onClick={() => setOpenQuorumPanel((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 p-4 sm:p-6 text-left hover:bg-indigo-50/50 dark:hover:bg-indigo-900/10 transition-colors"
                >
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center">
                    <Users className="w-5 h-5 mr-2 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    {noHayPreguntasAbiertas ? 'Quórum' : 'Quórum y participación'}
                  </h3>
                  <div className="flex items-center justify-end gap-2">
                    {quorumPresencia?.quorumMet && (
                      <span className="px-3 py-1 bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 rounded-full text-sm font-semibold flex items-center">
                        <CheckCircle2 className="w-4 h-4 mr-1" />
                        Quórum<span className="hidden sm:inline">&nbsp;alcanzado</span>
                      </span>
                    )}
                    {openQuorumPanel ? (
                      <ChevronUp className="w-5 h-5 text-gray-500" />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-gray-500" />
                    )}
                  </div>
                </button>

                {openQuorumPanel && (
                  <div className="px-4 sm:px-6 pb-6 pt-0">
                    {prefsAsamblea.mostrar_quorum_tarjetas !== false && (
                      <div
                        className={`grid grid-cols-2 gap-3 sm:gap-4 ${quorum ? 'md:grid-cols-3' : ''} ${quorum && statsVerificacion != null ? 'md:grid-cols-4' : ''} ${!quorum && statsVerificacion != null ? 'md:grid-cols-1' : ''}`}
                      >
                        {quorumPresencia && (
                          <div className="col-span-2 rounded-3xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 md:col-span-1">
                            <p className="mb-1 text-xs text-gray-600 dark:text-gray-300">Quórum</p>
                            <p
                              className={`text-3xl font-bold ${quorumPresencia.quorumMet ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}
                            >
                              {Number(quorumPresencia.quorumPercentage || 0).toFixed(1)}%
                            </p>
                            <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                              {quorumPresencia.participantesActivos} unidades presentes
                              {quorumPresencia.participantesDelegadosActivos > 0 &&
                                `, ${quorumPresencia.participantesDelegadosActivos} con poder`}
                            </p>
                            <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
                              {quorumPresencia.quorumMet
                                ? 'Hay quórum para decidir.'
                                : 'Falta superar el 50% del coeficiente.'}{' '}
                              Cuenta a quienes están conectados, con asistencia registrada o que ya votaron.
                            </p>
                          </div>
                        )}
                        {quorum && (
                          <>
                            {/* Participación Nominal */}
                            <div className="bg-white dark:bg-gray-800 rounded-3xl p-4 border border-gray-200 dark:border-gray-700">
                              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                                Unidades Votantes
                              </p>
                              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                                {quorum.unidades_votantes}/{quorum.total_unidades}
                              </p>
                              <div className="mt-2 w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                                <div
                                  className="bg-indigo-600 dark:bg-indigo-500 h-2 rounded-full transition-all duration-500"
                                  style={{ width: `${quorum.porcentaje_participacion_nominal}%` }}
                                />
                              </div>
                              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                                {quorum.porcentaje_participacion_nominal.toFixed(2)}% participación
                              </p>
                            </div>

                            {/* Participación por Coeficiente */}
                            <div className="bg-white dark:bg-gray-800 rounded-3xl p-4 border border-gray-200 dark:border-gray-700">
                              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                                Coeficiente Votante (Ley 675)
                              </p>
                              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                                {quorum.coeficiente_votante.toFixed(2)}%
                              </p>
                              <div className="mt-2 w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                                <div
                                  className={`h-2 rounded-full transition-all duration-500 ${
                                    quorum.quorum_alcanzado
                                      ? 'bg-green-600 dark:bg-green-500'
                                      : 'bg-orange-600 dark:bg-orange-500'
                                  }`}
                                  style={{ width: `${quorum.porcentaje_participacion_coeficiente}%` }}
                                />
                              </div>
                              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                                {quorum.porcentaje_participacion_coeficiente.toFixed(2)}% del total
                              </p>
                            </div>

                            {/* Unidades Pendientes */}
                            <div className="bg-white dark:bg-gray-800 rounded-3xl p-4 border border-gray-200 dark:border-gray-700">
                              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                                Pendientes de Votar
                              </p>
                              <p className="text-2xl font-bold text-orange-600 dark:text-orange-400">
                                {quorum.unidades_pendientes}
                              </p>
                              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                                Coeficiente pendiente: {quorum.coeficiente_pendiente.toFixed(2)}%
                              </p>
                            </div>
                          </>
                        )}

                        {/* Asistencia verificada (solo general): visible siempre con última sesión general o 0% */}
                        {statsVerificacion != null && (
                          <div className="bg-white dark:bg-gray-800 rounded-3xl p-4 border border-gray-200 dark:border-gray-700">
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                              Asistencia verificada
                            </p>
                            <p
                              className={`text-2xl font-bold ${statsVerificacion?.quorum_alcanzado ? 'text-green-600 dark:text-green-400' : statsVerificacion && statsVerificacion.porcentaje_verificado >= 30 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-white'}`}
                            >
                              {statsVerificacion
                                ? `${statsVerificacion.porcentaje_verificado.toFixed(1)}%`
                                : '—'}
                            </p>
                            <div className="mt-2 w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                              <div
                                className={`h-2 rounded-full transition-all duration-500 ${
                                  statsVerificacion?.quorum_alcanzado
                                    ? 'bg-green-600 dark:bg-green-500'
                                    : statsVerificacion && statsVerificacion.porcentaje_verificado >= 30
                                      ? 'bg-amber-600 dark:bg-amber-500'
                                      : 'bg-indigo-600 dark:bg-indigo-500'
                                }`}
                                style={{
                                  width: `${statsVerificacion ? Math.min(100, statsVerificacion.porcentaje_verificado) : 0}%`,
                                }}
                              />
                            </div>
                            <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                              {statsVerificacion
                                ? `${statsVerificacion.total_verificados} unidades · coef. ${statsVerificacion.coeficiente_verificado.toFixed(2)}%`
                                : '0 unidades'}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {prefsAsamblea.mostrar_quorum_tarjetas !== false && (
                      <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Se actualiza solo cada 5 segundos
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={refrescarAvance}
                          disabled={refrescandoAvance}
                          className="rounded-xl border-gray-300 dark:border-gray-600"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 mr-1.5 ${refrescandoAvance ? 'animate-spin' : ''}`}
                          />
                          Actualizar
                        </Button>
                      </div>
                    )}

                    {/* Historial de validaciones de quórum (asamblea en general: sin pregunta abierta o todas cerradas) — visible según Config → Asamblea */}
                    {prefsAsamblea.mostrar_quorum_historico !== false && sesionesQuorumGeneral.length > 0 && (
                      <div className="mt-4 border-t border-gray-200 dark:border-gray-700 pt-4">
                        <button
                          type="button"
                          onClick={() => setOpenHistorialQuorumGeneral((v) => !v)}
                          className="flex items-center justify-between w-full text-left text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-lg px-3 py-2"
                        >
                          <span className="flex items-center gap-2">
                            <UserCheck className="w-4 h-4 text-indigo-500" />
                            Registros de quórum guardados
                          </span>
                          {openHistorialQuorumGeneral ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                        {openHistorialQuorumGeneral && (
                          <ul className="mt-2 space-y-2">
                            {sesionesQuorumGeneral.map((sesion) => (
                              <li
                                key={sesion.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-sm py-2 px-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700"
                              >
                                <span className="text-gray-600 dark:text-gray-400">
                                  {new Date(sesion.cierre_at).toLocaleString('es-CO', {
                                    dateStyle: 'short',
                                    timeStyle: 'short',
                                  })}
                                </span>
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`font-semibold text-right ${sesion.quorum_alcanzado ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'}`}
                                  >
                                    {sesion.porcentaje_verificado.toFixed(1)}% ({sesion.total_verificados}{' '}
                                    un.) — {sesion.quorum_alcanzado ? 'Quórum' : 'Sin quórum'}
                                  </span>
                                  {asamblea.estado === 'activa' && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 shrink-0 text-gray-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                                      title="Quitar esta entrada del historial (solo asamblea activa)"
                                      disabled={eliminandoSesionQuorumId === sesion.id}
                                      onClick={() => void eliminarEntradaHistorialQuorum(sesion.id)}
                                      aria-label="Eliminar entrada del historial"
                                    >
                                      {eliminandoSesionQuorumId === sesion.id ? (
                                        <RefreshCw className="w-4 h-4 animate-spin" />
                                      ) : (
                                        <Trash2 className="w-4 h-4" />
                                      )}
                                    </Button>
                                  )}
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-8">
                <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mb-3"></div>
                <p className="text-gray-600 dark:text-gray-400">Cargando datos de participación...</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                  {preguntas.length === 0 &&
                    !asamblea?.verificacion_asistencia_activa &&
                    'Crea preguntas y ábrelas para ver el quórum. El sistema recalcula automáticamente por presencia activa y coeficientes.'}
                  {preguntas.length === 0 &&
                    asamblea?.verificacion_asistencia_activa &&
                    'Cargando asistencia verificada...'}
                  {preguntas.length > 0 && 'Cargando quórum...'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Registrar voto a nombre de un residente — no consume tokens */}
        {preguntasAbiertas.length > 0 && (
          <div className="mb-6 flex justify-end">
            <div className="flex flex-col gap-1 items-end">
              {!plan && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Registro masivo de votos por unidad no consume tokens (créditos). El consumo principal es
                  por aceptación del tratamiento de datos cuando los votantes entran por el enlace público;
                  también pueden aplicar envíos masivos por WhatsApp u otras operaciones que la interfaz
                  marque como de pago. El acta con auditoría no descuenta tokens adicionales por ese concepto.
                </p>
              )}
              <Button
                variant="outline"
                onClick={handleAbrirRegistroVotoAdmin}
                className="rounded-full min-h-10 border-blue-300 dark:border-blue-600 text-blue-700 dark:text-blue-300 hover:bg-blue-500/10 dark:hover:bg-blue-950/40"
                title="Registrar votos en lote para residentes que no pueden votar en línea"
              >
                <UserPlus className="w-4 h-4 mr-2" />
                Registrar votos masivos
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 min-w-0">
          {/* Columna izquierda en desktop; en móvil se muestra después de Preguntas (votos arriba) */}
          <div className="lg:col-span-1 space-y-6 order-2 lg:order-1 min-w-0">
            {/* Billetera de tokens — colapsada por defecto */}
            {!plan && (
              <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-lg border border-gray-200 dark:border-gray-700 overflow-hidden min-w-0">
                <button
                  type="button"
                  onClick={() => setBilleteraColapsada((v) => !v)}
                  className="w-full flex items-center justify-between p-4 text-left hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                >
                  <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                    <svg
                      className="w-5 h-5 text-indigo-500"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2h-2m-4-1V7a2 2 0 012-2h2a2 2 0 012 2v1M11 14l2 2 4-4"
                      />
                    </svg>
                    Billetera de tokens (créditos)
                  </h2>
                  <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                    {tokensDisponibles} tokens (créditos)
                  </span>
                  {billeteraColapsada ? (
                    <ChevronDown className="w-5 h-5 text-gray-500" />
                  ) : (
                    <ChevronUp className="w-5 h-5 text-gray-500" />
                  )}
                </button>
                {!billeteraColapsada && (
                  <div className="px-6 pb-6 pt-0 space-y-3 border-t border-gray-100 dark:border-gray-700">
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Referencia: tu conjunto tiene <strong>{costoOperacion}</strong> unidad(es) reales. El
                      consumo de tokens por aceptación de privacidad en la sesión de votación aplica un umbral
                      (las primeras 5 unidades distintas en la sesión no cobran).
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => setSinTokensModalOpen(true)}
                      title="Comprar más tokens (créditos) para tu billetera"
                    >
                      Comprar tokens (créditos)
                    </Button>
                    <p className="text-xs text-gray-500 dark:text-gray-400 pt-1 border-t border-gray-100 dark:border-gray-700 mt-3">
                      <strong>Guía:</strong> activar la asamblea <strong>no</strong> descuenta tokens; se
                      consumen cuando los votantes aceptan privacidad (tras el umbral de la sesión), y pueden
                      aplicar envíos masivos u otras operaciones de pago según tu plan. El acta con auditoría
                      no cobra tokens extra por descargarla.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Panel de acceso para votantes (entorno de pruebas): credenciales demo o instrucciones para unidades reales */}
            {isDemo && (
              <div className="bg-amber-50 dark:bg-amber-900/20 rounded-3xl shadow-lg border border-amber-200 dark:border-amber-800 overflow-hidden">
                <div className="p-4 border-b border-amber-200 dark:border-amber-800">
                  <h2 className="text-base font-bold text-amber-900 dark:text-amber-100 flex items-center gap-2">
                    <Users className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    {soloUnidadesDemo ? 'Credenciales de Prueba' : 'Cómo dar acceso a los votantes'}
                  </h2>
                  {soloUnidadesDemo ? (
                    <p className="text-xs text-amber-800 dark:text-amber-200 mt-1">
                      Usa estos correos en el login de votación para simular votantes (copia y pega). Cada
                      correo representa una de las 10 unidades de demostración.
                    </p>
                  ) : (
                    <p className="text-xs text-amber-800 dark:text-amber-200 mt-1">
                      Los votantes acceden con el <strong>correo o teléfono</strong> registrado en cada
                      unidad. Comparte el enlace de votación más abajo; cada propietario o residente debe
                      ingresar con el mismo email o teléfono que figure en su unidad. Si no han creado
                      unidades aún, ve a <strong>Unidades</strong> para cargarlas y revisar los datos de
                      contacto.
                    </p>
                  )}
                </div>
                {soloUnidadesDemo ? (
                  <div className="overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-amber-100/50 dark:bg-amber-900/30 sticky top-0">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold text-amber-900 dark:text-amber-100">
                            #
                          </th>
                          <th className="px-3 py-2 text-left font-semibold text-amber-900 dark:text-amber-100">
                            Correo
                          </th>
                          <th className="px-3 py-2 w-16 text-right font-semibold text-amber-900 dark:text-amber-100">
                            Copiar
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-200 dark:divide-amber-800">
                        {Array.from({ length: 10 }, (_, i) => {
                          const email = `test${i + 1}@asambleas.online`
                          return (
                            <tr key={email} className="hover:bg-amber-100/30 dark:hover:bg-amber-900/20">
                              <td className="px-3 py-2 text-amber-800 dark:text-amber-200">{i + 1}</td>
                              <td className="px-3 py-2 font-mono text-amber-900 dark:text-amber-100">
                                {email}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0 text-amber-700 dark:text-amber-300 hover:bg-amber-200/50 dark:hover:bg-amber-800/50"
                                  onClick={() => {
                                    navigator.clipboard.writeText(email)
                                    toast.success('Correo copiado')
                                  }}
                                  title="Copiar correo"
                                >
                                  <Copy className="w-4 h-4" />
                                </Button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-4 space-y-2 text-sm text-amber-800 dark:text-amber-200">
                    <button
                      type="button"
                      onClick={() => setAccesoVotantesRealesExpandido((v) => !v)}
                      className="w-full flex items-center justify-between gap-2 text-left font-semibold text-amber-900 dark:text-amber-100 hover:bg-amber-100/30 dark:hover:bg-amber-900/20 rounded-lg px-2 py-1.5 -mx-2 -mt-1"
                    >
                      <span>Pasos para el administrador</span>
                      {accesoVotantesRealesExpandido ? (
                        <ChevronUp className="w-4 h-4 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 shrink-0" />
                      )}
                    </button>
                    {accesoVotantesRealesExpandido && (
                      <>
                        <ol className="list-decimal list-inside space-y-1 text-xs">
                          <li>
                            Comparte el <strong>enlace de votación</strong> (más abajo) por WhatsApp, correo o
                            como prefieras.
                          </li>
                          <li>
                            Cada persona ingresa en ese enlace e introduce su <strong>correo</strong> o{' '}
                            <strong>teléfono</strong> (el que está en la ficha de su unidad).
                          </li>
                          <li>
                            Si alguien no puede entrar, revisa en Unidades que su email o teléfono esté bien
                            cargado.
                          </li>
                        </ol>
                        <Link
                          href="/dashboard/unidades"
                          className="inline-flex items-center gap-1.5 mt-2 text-xs font-medium text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-100 underline"
                        >
                          <Building2 className="w-4 h-4" />
                          Ir a Unidades para ver o editar contactos
                        </Link>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-lg p-6 border border-gray-200 dark:border-gray-700">
              {/* 1. Acceso Público (arriba) */}
              <div className="mb-6 pb-6 border-b border-gray-200 dark:border-gray-700">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center">
                  <LinkIcon className="w-4 h-4 mr-2" />
                  Acceso Público
                </h3>
                {asamblea.estado !== 'finalizada' && !plan && (
                  <div className="mb-3">
                    <button
                      type="button"
                      onClick={() => setGuiaModalOpen(true)}
                      className="w-full sm:w-auto inline-flex items-center gap-2.5 pl-2 pr-4 py-2.5 rounded-full border border-slate-300/90 dark:border-slate-600 bg-slate-50/90 dark:bg-slate-900/80 text-gray-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-sm font-medium shadow-xs text-left"
                      title="Abrir guía: acceso público, tratamiento de datos y cobro de tokens"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-xs">
                        <HelpCircle className="w-4 h-4" aria-hidden />
                      </span>
                      <span className="leading-snug">
                        Guía: acceso público y cobro de tokens
                        <span className="block text-xs font-normal text-gray-500 dark:text-slate-400 mt-0.5">
                          tratamiento de datos, sesión y reglas en un solo lugar
                        </span>
                      </span>
                    </button>
                  </div>
                )}

                {asamblea.estado !== 'finalizada' && (
                  <div className="mb-4 rounded-2xl border border-violet-200 dark:border-violet-800 bg-violet-50/60 dark:bg-violet-950/25 px-3 py-3 space-y-3">
                    <div className="flex items-start gap-2">
                      <ListOrdered className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-violet-900 dark:text-violet-100">
                          Orden del día
                        </p>
                        <p className="text-xs text-violet-800/90 dark:text-violet-200/90 mt-0.5">
                          {puntosOrdenSorted.length === 0
                            ? 'Sin puntos formales aún. Puedes crear solo preguntas o definir puntos para el acta.'
                            : `${puntosOrdenSorted.length} punto${puntosOrdenSorted.length !== 1 ? 's' : ''} en la agenda.`}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full min-h-10 rounded-xl border-violet-300 dark:border-violet-700 bg-white/80 dark:bg-violet-950/40 text-violet-900 dark:text-violet-100 hover:bg-violet-100/80 dark:hover:bg-violet-900/50 justify-center gap-2 font-medium"
                      onClick={() => setModalOrdenDiaOpen(true)}
                      disabled={isReadOnlyStructure}
                      title="Crear, editar, reordenar o eliminar puntos del orden del día"
                    >
                      <ListOrdered className="w-4 h-4 shrink-0" />
                      Modificar orden del día
                    </Button>
                    <div className="pt-2 border-t border-violet-200/90 dark:border-violet-800/80">
                      <p className="text-xs font-semibold text-violet-800 dark:text-violet-200 uppercase tracking-wide mb-2">
                        Punto actual de la sesión
                      </p>
                      <div className="flex flex-col gap-2">
                        <Select
                          id="punto_sesion_actual_sidebar"
                          className="w-full text-sm"
                          value={asamblea.punto_orden_dia_actual_id ?? ''}
                          onChange={(e) => {
                            const v = e.target.value
                            void handleSetPuntoSesionActual(v === '' ? null : v)
                          }}
                          disabled={puntoActualizando || isReadOnlyStructure}
                        >
                          <option value="">Ninguno (sin indicar)</option>
                          {puntosOrdenSorted.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.orden}. {p.titulo}
                            </option>
                          ))}
                        </Select>
                        <div className="flex items-center gap-2 justify-center sm:justify-start">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-xl flex-1 sm:flex-initial"
                            onClick={() => handlePuntoSesionStep('prev')}
                            disabled={
                              puntoActualizando || isReadOnlyStructure || puntosOrdenSorted.length === 0
                            }
                            title="Punto anterior"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-xl flex-1 sm:flex-initial"
                            onClick={() => handlePuntoSesionStep('next')}
                            disabled={
                              puntoActualizando || isReadOnlyStructure || puntosOrdenSorted.length === 0
                            }
                            title="Siguiente punto"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {asamblea.estado !== 'finalizada' && !soloUnidadesDemo && asamblea.organization_id && (
                  <div className="mb-3">
                    <OpcionCodigoVoto
                      asambleaId={asamblea.id}
                      organizationId={asamblea.organization_id}
                      activo={asamblea.requiere_codigo_voto === true}
                      onCambio={(requiere_codigo_voto) =>
                        setAsamblea((prev) => (prev ? { ...prev, requiere_codigo_voto } : prev))
                      }
                    />
                  </div>
                )}
                {asamblea.estado === 'finalizada' ? (
                  <div className="space-y-2 rounded-2xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/50 p-4">
                    <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400">
                      <Lock className="w-5 h-5 shrink-0 text-gray-500" />
                      <span className="font-medium">Asamblea cerrada</span>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-400">
                      El acceso a votantes está desactivado. No se pueden abrir o cerrar preguntas ni
                      gestionar poderes. Reabre la asamblea (botón verde arriba) para volver a habilitar todo.
                    </p>
                  </div>
                ) : !asamblea.acceso_publico ? (
                  <div className="space-y-3">
                    {asamblea.estado !== 'activa' ? (
                      <>
                        <Alert className="bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800">
                          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                          <AlertDescription className="text-amber-800 dark:text-amber-200 text-xs">
                            Para abrir el acceso a la votación primero debes{' '}
                            <strong>activar la asamblea</strong> con el botón verde de arriba. Así se genera
                            el código y el enlace para compartir con los residentes.
                          </AlertDescription>
                        </Alert>
                        <Button
                          disabled
                          className="w-full rounded-full min-h-11 bg-gray-400 dark:bg-gray-600 cursor-not-allowed"
                          title="Activa primero la asamblea (arriba)"
                        >
                          <Unlock className="w-4 h-4 mr-2" />
                          Activar Votación Pública
                        </Button>
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                          {plan
                            ? 'Los votantes aceptan el tratamiento de datos antes de entrar.'
                            : 'Pulsa la guía de arriba para ver el aviso de estado, las reglas de tratamiento de datos y el cobro por sesión antes de activar.'}
                        </p>
                        <Button
                          onClick={handleActivarVotacion}
                          className="w-full rounded-full min-h-11 bg-linear-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 shadow-md"
                        >
                          <Unlock className="w-4 h-4 mr-2" />
                          Activar Votación Pública
                        </Button>
                        <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
                          Genera o reutiliza el código y el enlace.{' '}
                          {!plan && 'La confirmación repite el resumen de cobro. '}Cerrar el acceso (más
                          abajo) reinicia la privacidad para la próxima apertura.
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/40 pl-1.5 pr-3 py-1.5 text-xs font-medium text-emerald-900 dark:text-emerald-100">
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs"
                          aria-hidden
                        >
                          <Unlock className="w-3.5 h-3.5" />
                        </span>
                        Votación pública activa
                      </span>
                      {!plan && (
                        <button
                          type="button"
                          onClick={() => setGuiaModalOpen(true)}
                          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          Ver reglas tratamiento de datos y cobro
                        </button>
                      )}
                    </div>

                    {/* Verificación de quórum — visible según Config → Asamblea */}
                    {prefsAsamblea.mostrar_quorum !== false && (
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center py-3 px-3 rounded-2xl bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 flex-1">
                          <span className="text-xs font-semibold text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
                            <UserCheck className="w-4 h-4 shrink-0" />
                            Verificación manual de respaldo
                            {asamblea.verificacion_asistencia_activa && (
                              <span className="font-normal text-indigo-600 dark:text-indigo-300">
                                · Activa
                              </span>
                            )}
                          </span>
                          {statsVerificacion &&
                            (statsVerificacion.total_verificados > 0 ||
                              asamblea.verificacion_asistencia_activa) && (
                              <span
                                className={`text-xs ${statsVerificacion.quorum_alcanzado ? 'text-green-600 dark:text-green-400 font-medium' : 'text-gray-600 dark:text-gray-400'}`}
                              >
                                {statsVerificacion.porcentaje_verificado.toFixed(1)}% verificados
                                {statsVerificacion.quorum_alcanzado && ' · Quórum alcanzado'}
                              </span>
                            )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full sm:ml-auto sm:shrink-0">
                          <Button
                            type="button"
                            onClick={onActivarVerificacionClick}
                            disabled={togglingVerif}
                            variant="outline"
                            size="sm"
                            className={
                              asamblea.verificacion_asistencia_activa
                                ? 'w-full min-h-11 rounded-full h-auto py-2.5 justify-center gap-2 px-4 border-2 border-emerald-500/90 dark:border-emerald-400/75 bg-emerald-500/8 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 hover:bg-emerald-500/15 dark:hover:bg-emerald-950/55 whitespace-normal text-center leading-snug font-medium'
                                : 'w-full min-h-11 rounded-full h-auto py-2.5 justify-center gap-2 px-4 border border-slate-300 dark:border-slate-600 bg-transparent text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/60 whitespace-normal text-center leading-snug font-medium'
                            }
                          >
                            {togglingVerif ? (
                              <span
                                className={`animate-spin rounded-full h-3.5 w-3.5 border-2 border-t-transparent inline-block shrink-0 ${asamblea.verificacion_asistencia_activa ? 'border-emerald-600 dark:border-emerald-400' : 'border-slate-600 dark:border-slate-400'}`}
                              />
                            ) : (
                              <UserCheck className="w-4 h-4 shrink-0" />
                            )}
                            {asamblea.verificacion_asistencia_activa
                              ? 'Desactivar verificación'
                              : 'Activar verificación'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="w-full sm:w-auto min-h-11 rounded-full h-auto py-2.5 justify-center gap-2 px-4 border border-slate-300 dark:border-slate-600 bg-transparent text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/60 whitespace-normal text-center leading-snug font-medium"
                            onClick={() => setShowModalAsistencia(true)}
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" /> Registrar asistencia
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* 1. Enlace de votación — colapsable */}
                    <div className="rounded-2xl border border-gray-200 dark:border-gray-600 overflow-hidden bg-gray-50/80 dark:bg-gray-900/40">
                      <button
                        type="button"
                        onClick={() => setOpenEnlaceAcceso((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-3 text-left hover:bg-gray-100/90 dark:hover:bg-gray-800/50 transition-colors rounded-t-2xl"
                      >
                        <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                          <LinkIcon className="w-4 h-4 shrink-0" />
                          Enlace de votación
                        </span>
                        {openEnlaceAcceso ? (
                          <ChevronUp className="w-4 h-4 text-gray-500 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />
                        )}
                      </button>
                      {openEnlaceAcceso && (
                        <div className="px-3 pb-3 pt-0 border-t border-gray-200 dark:border-gray-600 space-y-2">
                          <div className="flex flex-col sm:flex-row gap-2 pt-2">
                            <input
                              type="text"
                              value={asamblea.codigo_acceso ? votarUrlPublica : asamblea.url_publica || ''}
                              readOnly
                              className="flex-1 min-w-0 bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-sm px-3 py-2 text-xs text-gray-700 dark:text-gray-300"
                            />
                            <Button
                              onClick={() =>
                                handleCopiarTexto(
                                  asamblea.codigo_acceso ? votarUrlPublica : asamblea.url_publica || '',
                                  'URL'
                                )
                              }
                              variant="outline"
                              size="sm"
                              title="Copiar enlace"
                              className="shrink-0 rounded-full min-h-10"
                            >
                              <Copy className="w-4 h-4 sm:mr-1" />{' '}
                              <span className="hidden sm:inline">Copiar</span>
                            </Button>
                          </div>
                          <div className="flex flex-col gap-2">
                            <Button
                              type="button"
                              onClick={openModalEnviarEnlace}
                              variant="outline"
                              size="sm"
                              title="Envía el enlace por WhatsApp o correo, un contacto a la vez"
                              aria-label="Enviar enlace de votación por WhatsApp o correo a cada contacto"
                              className="w-full min-h-11 rounded-full h-auto py-2.5 border-2 border-green-500/80 dark:border-green-500/60 bg-transparent text-green-800 dark:text-green-200 hover:bg-green-500/10 dark:hover:bg-green-950/40 justify-center gap-2 px-4 whitespace-normal text-center leading-snug font-medium"
                            >
                              <WhatsAppGlyph className="w-4 h-4 shrink-0 text-green-600 dark:text-green-400" />
                              <span>Enviar enlace a contactos</span>
                            </Button>
                            <Link
                              href={`/dashboard/asambleas/${params.id}/acceso`}
                              className="w-full"
                              title="Ver código QR del enlace de votación"
                            >
                              <Button
                                variant="outline"
                                size="sm"
                                className="w-full min-h-11 rounded-full border border-indigo-400/70 dark:border-indigo-500/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/10 justify-center gap-2 font-medium"
                              >
                                <QrCode className="w-4 h-4 shrink-0" /> Ver QR
                              </Button>
                            </Link>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. Acceso de asistente delegado — colapsable; visible según Config → Asamblea */}
                    {prefsAsamblea.mostrar_delegado !== false && (
                      <div className="rounded-2xl border border-gray-200 dark:border-gray-600 overflow-hidden bg-gray-50 dark:bg-gray-900/50">
                        <button
                          type="button"
                          onClick={() => setOpenDelegadoAcceso((v) => !v)}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-gray-100 dark:hover:bg-gray-800/50 transition-colors"
                        >
                          <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-2">
                            <ShieldCheck
                              className="w-4 h-4 shrink-0"
                              style={{ color: asamblea.token_delegado ? '#818cf8' : undefined }}
                            />
                            Acceso de asistente delegado
                            {asamblea.token_delegado && (
                              <span className="text-indigo-600 dark:text-indigo-400 text-xs">Activo</span>
                            )}
                          </span>
                          {openDelegadoAcceso ? (
                            <ChevronUp className="w-4 h-4 text-gray-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />
                          )}
                        </button>
                        {openDelegadoAcceso && (
                          <div className="px-3 pb-3 pt-0 border-t border-gray-200 dark:border-gray-600 space-y-2 pt-2">
                            <p className="text-xs text-gray-600 dark:text-gray-400">
                              {asamblea.token_delegado
                                ? 'Activo — copia el enlace y dáselo a tu asistente'
                                : 'Permite que otra persona registre asistencia y votos en tu nombre'}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {asamblea.token_delegado ? (
                                <Button
                                  type="button"
                                  onClick={revocarTokenDelegado}
                                  disabled={generandoToken}
                                  size="sm"
                                  className="w-full sm:w-auto bg-red-600 hover:bg-red-700 text-white"
                                >
                                  <Link2Off className="w-4 h-4 mr-1.5" /> Revocar acceso
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  onClick={generarTokenDelegado}
                                  disabled={generandoToken}
                                  size="sm"
                                  className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white"
                                >
                                  {generandoToken ? (
                                    <span className="animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent inline-block mr-1.5" />
                                  ) : (
                                    <Link2 className="w-4 h-4 mr-1.5" />
                                  )}
                                  Generar enlace
                                </Button>
                              )}
                            </div>
                            {asamblea.token_delegado && urlDelegado && (
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  readOnly
                                  value={urlDelegado}
                                  className="flex-1 min-w-0 px-3 py-2 text-xs bg-white dark:bg-gray-900 border rounded-sm font-mono"
                                  aria-label="Enlace delegado"
                                />
                                <Button
                                  type="button"
                                  onClick={copiarEnlaceDelegado}
                                  size="sm"
                                  variant="outline"
                                  className="w-full sm:w-auto shrink-0"
                                >
                                  <Copy className="w-4 h-4 mr-1" /> {copiadoToken ? '¡Copiado!' : 'Copiar'}
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3. Desactivar votación — colapsable */}
                    <div className="rounded-2xl border border-red-200 dark:border-red-900/50 overflow-hidden bg-red-50/50 dark:bg-red-900/10">
                      <button
                        type="button"
                        onClick={() => setOpenDesactivarAcceso((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-3 text-left hover:bg-red-100/50 dark:hover:bg-red-900/20 transition-colors rounded-t-2xl"
                      >
                        <span className="text-xs font-semibold text-red-700 dark:text-red-300 flex items-center gap-2">
                          <Lock className="w-4 h-4 shrink-0" />
                          Desactivar votación
                        </span>
                        {openDesactivarAcceso ? (
                          <ChevronUp className="w-4 h-4 text-red-500 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-red-500 shrink-0" />
                        )}
                      </button>
                      {openDesactivarAcceso && (
                        <div className="px-3 pb-3 pt-0 border-t border-red-200 dark:border-red-900/50 pt-2 space-y-2">
                          <p className="text-xs text-red-900/90 dark:text-red-200/90 leading-relaxed">
                            Equivale a <strong>cerrar</strong> el acceso público: el sistema incrementa el
                            número de sesión y la próxima vez que actives la votación pública será una nueva
                            ronda de privacidad
                            {plan
                              ? '.'
                              : '; el cobro de tokens aplicará de nuevo cuando los votantes entren y acepten.'}
                          </p>
                          <Button
                            onClick={handleDesactivarVotacion}
                            variant="outline"
                            size="sm"
                            className="w-full min-h-11 rounded-full border-2 border-red-400/90 dark:border-red-600/80 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 font-medium"
                          >
                            <Lock className="w-4 h-4 mr-1.5 shrink-0" /> Desactivar votación
                          </Button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs text-gray-500 dark:text-gray-400 text-center pt-0.5">
                      Enlace y QR están en el bloque desplegable de arriba.
                    </p>
                  </div>
                )}
              </div>

              {/* 2. Gestión de Poderes — visible según Config → Asamblea */}
              {prefsAsamblea.mostrar_poderes !== false && (
                <div className="mb-6 pb-6 border-b border-gray-200 dark:border-gray-700">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center">
                    <Users className="w-4 h-4 mr-2" />
                    Gestión de Poderes
                  </h3>
                  {asamblea.estado === 'finalizada' ? (
                    <div className="rounded-2xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/50 p-4 text-center">
                      <Button
                        variant="outline"
                        disabled
                        className="w-full opacity-60 cursor-not-allowed"
                        size="lg"
                      >
                        <Users className="w-4 h-4 mr-2" />
                        Gestión de Poderes
                      </Button>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                        Asamblea cerrada. Reabre la asamblea para gestionar poderes.
                      </p>
                    </div>
                  ) : (
                    <>
                      <Link
                        href={`/dashboard/asambleas/${params.id}/poderes`}
                        className="block"
                        title="Administrar poderes y representación"
                      >
                        <Button
                          variant="outline"
                          className="w-full bg-linear-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white border-0"
                          size="lg"
                        >
                          <Users className="w-4 h-4 mr-2" />
                          Gestión de Poderes
                        </Button>
                      </Link>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 text-center">
                        Administra quién vota en representación de otros
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* 3. Información (abajo) */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center">
                  <Calendar className="w-4 h-4 mr-2" />
                  Información
                </h3>
                <div className="space-y-2">
                  <p className="text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2 flex-wrap">
                    <Calendar className="w-4 h-4 text-gray-500 shrink-0" />
                    {asamblea.fecha ? formatFecha(asamblea.fecha) : '—'}
                    {puedeEditarFecha && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-indigo-600 dark:text-indigo-400"
                        onClick={openEditFechaModal}
                        title="Cambiar fecha y hora de la asamblea"
                      >
                        Editar fecha y hora
                      </Button>
                    )}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-500 dark:text-gray-400">Estado:</span>
                    {getEstadoBadge(asamblea.estado)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Preguntas / votos: en móvil arriba */}
          <div className="lg:col-span-2 order-1 lg:order-2 min-w-0">
            <div className="bg-white dark:bg-gray-800 rounded-3xl shadow-lg p-6 border border-gray-200 dark:border-gray-700 min-w-0 overflow-hidden">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">Preguntas de Votación</h2>
                {preguntas.length < maxPreguntasParaUI &&
                  !isReadOnlyStructure &&
                  (asamblea.estado !== 'finalizada' ? (
                    <Button
                      onClick={() => setShowNewPregunta(true)}
                      className="bg-linear-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700"
                      title="Añadir una nueva pregunta de votación a esta asamblea"
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      Agregar Pregunta
                    </Button>
                  ) : null)}
              </div>

              {preguntas.length >= planLimits.max_preguntas_por_asamblea && !isDemo && (
                <Alert className="mb-6 bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <AlertTitle className="text-amber-900 dark:text-amber-100">
                    {plan ? 'Límite sin plan anual' : 'Límite por saldo de tokens (créditos)'}
                  </AlertTitle>
                  <AlertDescription className="text-amber-800 dark:text-amber-200">
                    {plan ? 'Sin plan vigente' : 'Con tu saldo actual de tokens (créditos)'} puedes tener
                    hasta {planLimits.max_preguntas_por_asamblea} pregunta
                    {planLimits.max_preguntas_por_asamblea !== 1 ? 's' : ''} por asamblea.{' '}
                    {plan
                      ? 'Activa el plan anual en el panel principal para crear más.'
                      : 'Compra más créditos (tokens) para crear más preguntas.'}
                    {process.env.NEXT_PUBLIC_PLAN_PRO_URL && (
                      <a
                        href={process.env.NEXT_PUBLIC_PLAN_PRO_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block mt-2 font-medium underline"
                      >
                        Ver planes y contacto
                      </a>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {(() => {
                const preguntasActivas = preguntas
                  .filter((p) => !p.is_archived)
                  .sort((a, b) => b.orden - a.orden)
                const preguntasArchivadas = preguntas
                  .filter((p) => p.is_archived)
                  .sort((a, b) => b.orden - a.orden)
                const noHayNinguna = preguntas.length === 0
                return noHayNinguna ? (
                  <div className="text-center py-12">
                    <FileText className="w-12 h-12 text-gray-400 mx-auto mb-3" />
                    <p className="text-gray-600 dark:text-gray-400 mb-4">No hay preguntas creadas</p>
                    {preguntas.length < maxPreguntasParaUI &&
                      !isReadOnlyStructure &&
                      (asamblea.estado !== 'finalizada' ? (
                        <Button onClick={() => setShowNewPregunta(true)} variant="outline">
                          <Plus className="w-4 h-4 mr-2" />
                          Crear Primera Pregunta
                        </Button>
                      ) : null)}
                    {!isDemo && isReadOnlyStructure && (
                      <p className="text-sm text-amber-700 dark:text-amber-300 mt-3 max-w-md mx-auto">
                        La asamblea está finalizada. No se pueden agregar ni editar preguntas, pero sí
                        archivar y desarchivar para controlar qué entra al acta final.
                      </p>
                    )}
                  </div>
                ) : preguntasActivas.length === 0 ? (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      No hay preguntas en el orden del día. Las que archives aparecerán en la sección
                      inferior.
                    </p>
                    {preguntasArchivadas.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setShowPreguntasArchivadas((v) => !v)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-800/50 text-left text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <span>Preguntas archivadas ({preguntasArchivadas.length})</span>
                          {showPreguntasArchivadas ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                        {showPreguntasArchivadas && (
                          <div className="p-4 space-y-3 border-t border-slate-200 dark:border-slate-700">
                            {preguntasArchivadas.map((pregunta) => (
                              <div
                                key={pregunta.id}
                                className="flex items-center justify-between gap-3 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/50"
                              >
                                <span className="text-sm text-slate-700 dark:text-slate-300 truncate flex-1">
                                  {pregunta.texto_pregunta}
                                </span>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleDesarchivarPregunta(pregunta.id)}
                                  disabled={archivingPreguntaId === pregunta.id}
                                  title="Devolver al orden del día"
                                >
                                  {archivingPreguntaId === pregunta.id ? (
                                    <span className="inline-block w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                                  ) : (
                                    <ArchiveRestore className="w-4 h-4 mr-1" />
                                  )}
                                  Desarchivar
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Mensaje informativo: preguntas archivadas no van al acta */}
                    {preguntasArchivadas.length > 0 && (
                      <p
                        className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1"
                        title="Las preguntas archivadas no aparecerán en el acta final"
                      >
                        <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                        Las preguntas archivadas no aparecen en el acta final.
                      </p>
                    )}
                    {/* Mensaje informativo sobre edición */}
                    <Alert className="bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800">
                      <AlertTriangle className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <AlertTitle className="text-blue-900 dark:text-blue-100">
                        ℹ️ Acerca de la edición de preguntas
                      </AlertTitle>
                      <AlertDescription className="text-blue-800 dark:text-blue-200 text-sm">
                        • Solo puedes <strong>editar</strong> preguntas en estado{' '}
                        <strong>&quot;Pendiente&quot;</strong> (sin votos registrados)
                        <br />
                        • Una vez que abras la votación, la pregunta no podrá ser modificada
                        <br />• Busca el botón <Edit className="w-3 h-3 inline mx-1" />{' '}
                        <strong>Editar</strong> al lado de cada pregunta pendiente
                      </AlertDescription>
                    </Alert>

                    {preguntasActivas.map((pregunta) => (
                      <div
                        key={pregunta.id}
                        className="border border-gray-200 dark:border-gray-700 rounded-3xl p-4 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                      >
                        {/* Header de la pregunta */}
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-3 min-w-0">
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-2">
                              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                                #{pregunta.orden}
                              </span>
                              {pregunta.punto_orden_dia_id && (
                                <span
                                  className="text-xs px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/40 text-violet-800 dark:text-violet-200 max-w-48 truncate"
                                  title={
                                    puntosOrdenDia.find((x) => x.id === pregunta.punto_orden_dia_id)
                                      ?.titulo ?? 'Punto del orden del día'
                                  }
                                >
                                  {puntosOrdenDia.find((x) => x.id === pregunta.punto_orden_dia_id)?.titulo ??
                                    'Punto'}
                                </span>
                              )}
                              <span className="text-xs px-2 py-1 bg-gray-100 dark:bg-gray-700 rounded-sm capitalize">
                                {pregunta.tipo_votacion}
                              </span>
                              {getEstadoPreguntaBadge(pregunta.estado)}
                            </div>
                            <h3 className="font-semibold text-gray-900 dark:text-white mb-1 wrap-break-word">
                              {pregunta.texto_pregunta}
                            </h3>
                            {pregunta.descripcion && (
                              <p className="text-sm text-gray-600 dark:text-gray-400 mb-2 wrap-break-word">
                                {pregunta.descripcion}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 sm:ml-4 shrink-0">
                            {pregunta.estado === 'pendiente' && (
                              <Button
                                size="sm"
                                onClick={() => !isReadOnlyStructure && handleAbrirPreguntaClick(pregunta.id)}
                                disabled={isReadOnlyStructure || asamblea.estado === 'borrador'}
                                className="bg-green-600 hover:bg-green-700"
                                title={
                                  isReadOnlyStructure
                                    ? 'Asamblea cerrada'
                                    : asamblea.estado === 'borrador'
                                      ? 'Activa la asamblea para abrir la votación'
                                      : 'Abrir pregunta para votar'
                                }
                              >
                                <Play className="w-3 h-3 mr-1" />
                                Abrir Pregunta
                              </Button>
                            )}
                            {pregunta.estado === 'abierta' && (
                              <Button
                                size="sm"
                                onClick={() =>
                                  !isReadOnlyStructure && handleChangeEstadoPregunta(pregunta.id, 'cerrada')
                                }
                                disabled={isReadOnlyStructure}
                                className="bg-blue-600 hover:bg-blue-700"
                                title={
                                  isReadOnlyStructure
                                    ? 'Asamblea cerrada'
                                    : 'Cerrar esta pregunta (no se podrán emitir más votos)'
                                }
                              >
                                <X className="w-3 h-3 mr-1" />
                                Cerrar Pregunta
                              </Button>
                            )}
                            {pregunta.estado === 'cerrada' && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    !isReadOnlyStructure && handleAbrirPreguntaClick(pregunta.id)
                                  }
                                  disabled={isReadOnlyStructure}
                                  title={isReadOnlyStructure ? 'Asamblea cerrada' : 'Reabrir pregunta'}
                                >
                                  <Play className="w-3 h-3 mr-1" />
                                  Reabrir Pregunta
                                </Button>
                                <span className="text-xs text-gray-500 dark:text-gray-400">
                                  • Pregunta cerrada
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Opciones de respuesta y estadísticas */}
                        {opcionesPreguntas[pregunta.id] && opcionesPreguntas[pregunta.id].length > 0 && (
                          <div className="mb-3">
                            {/* Si la pregunta está pendiente, solo mostrar opciones */}
                            {pregunta.estado === 'pendiente' && (
                              <div className="pl-4 border-l-2 border-gray-200 dark:border-gray-700">
                                <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                                  Opciones de respuesta:
                                </p>
                                <div className="space-y-1">
                                  {opcionesPreguntas[pregunta.id].map((opcion) => (
                                    <div key={opcion.id} className="flex items-center space-x-2">
                                      <div
                                        className="w-3 h-3 rounded-full"
                                        style={{ backgroundColor: opcion.color }}
                                      />
                                      <span className="text-sm text-gray-700 dark:text-gray-300">
                                        {opcion.texto_opcion}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Si está abierta o cerrada, mostrar estadísticas */}
                            {(pregunta.estado === 'abierta' || pregunta.estado === 'cerrada') &&
                              estadisticas[pregunta.id] && (
                                <div className="bg-gray-50 dark:bg-gray-900/50 rounded-3xl p-4 border border-gray-200 dark:border-gray-700">
                                  <div className="flex items-center justify-between mb-3">
                                    <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                                      📊 Resultados en tiempo real
                                    </p>
                                    {pregunta.estado === 'abierta' && (
                                      <span className="text-xs text-green-600 dark:text-green-400 flex items-center">
                                        <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse mr-1"></div>
                                        En vivo
                                      </span>
                                    )}
                                  </div>
                                  {estadisticasMeta[pregunta.id] && (
                                    <div className="mb-3 rounded-xl border border-indigo-200/80 dark:border-indigo-800/80 bg-indigo-50/80 dark:bg-indigo-950/40 px-3 py-2.5">
                                      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-800 dark:text-indigo-200 mb-1">
                                        Total en esta pregunta
                                      </p>
                                      <p className="text-sm text-gray-800 dark:text-gray-200 leading-snug">
                                        {(() => {
                                          const m = estadisticasMeta[pregunta.id]
                                          const tu = quorum?.total_unidades
                                          const tv = m.total_votos
                                          const sinV = tu != null ? Math.max(0, tu - tv) : null
                                          const pend = Math.max(0, 100 - m.porcentaje_participacion)
                                          return (
                                            <>
                                              {tu != null ? (
                                                <>
                                                  <span className="font-bold tabular-nums">{tv}</span>/
                                                  <span className="tabular-nums">{tu}</span> en esta pregunta
                                                  {sinV != null && sinV > 0 && (
                                                    <>
                                                      {' '}
                                                      · <span className="font-bold tabular-nums">
                                                        {sinV}
                                                      </span>{' '}
                                                      sin votar
                                                    </>
                                                  )}
                                                  {sinV === 0 && tu > 0 && ' · todas las unidades votaron'}
                                                </>
                                              ) : (
                                                <>
                                                  <span className="font-bold tabular-nums">{tv}</span>{' '}
                                                  {tv === 1 ? 'unidad ha votado' : 'unidades han votado'}
                                                </>
                                              )}
                                              {pregunta.tipo_votacion === 'coeficiente' ? (
                                                <>
                                                  {' · '}
                                                  <span className="font-bold tabular-nums">
                                                    {m.porcentaje_participacion.toFixed(2)}%
                                                  </span>{' '}
                                                  coeficiente emitido ·{' '}
                                                  <span className="font-bold tabular-nums">
                                                    {pend.toFixed(2)}%
                                                  </span>{' '}
                                                  pendiente (del conjunto)
                                                </>
                                              ) : (
                                                <>
                                                  {' · '}
                                                  participación nominal sobre unidades del conjunto:{' '}
                                                  <span className="font-bold tabular-nums">
                                                    {m.porcentaje_participacion.toFixed(2)}%
                                                  </span>
                                                  {tu != null && (
                                                    <>
                                                      {' '}
                                                      ·{' '}
                                                      <span className="font-bold tabular-nums">
                                                        {pend.toFixed(2)}%
                                                      </span>{' '}
                                                      pendiente
                                                    </>
                                                  )}
                                                </>
                                              )}
                                            </>
                                          )
                                        })()}
                                      </p>
                                    </div>
                                  )}
                                  <div className="space-y-3">
                                    {estadisticas[pregunta.id].map((stat) => (
                                      <div key={stat.opcion_id}>
                                        <div className="flex items-center justify-between mb-1">
                                          <div className="flex items-center space-x-2">
                                            <div
                                              className="w-3 h-3 rounded-full"
                                              style={{ backgroundColor: stat.color }}
                                            />
                                            <span className="text-sm font-medium text-gray-900 dark:text-white">
                                              {stat.texto_opcion}
                                            </span>
                                          </div>
                                          <div className="text-right max-w-[min(100%,14rem)]">
                                            {pregunta.tipo_votacion === 'coeficiente' ? (
                                              <div>
                                                <span className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                                                  {stat.porcentaje_coeficiente}%
                                                </span>
                                                <div className="text-xs sm:text-xs text-gray-500 dark:text-gray-400 leading-snug mt-0.5">
                                                  {stat.votos_count}{' '}
                                                  {stat.votos_count === 1 ? 'unidad' : 'unidades'} (esta
                                                  opción)
                                                </div>
                                              </div>
                                            ) : (
                                              <div>
                                                <span className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                                                  {stat.porcentaje_nominal}%
                                                </span>
                                                <div className="text-xs sm:text-xs text-gray-500 dark:text-gray-400 leading-snug mt-0.5">
                                                  {stat.votos_count}{' '}
                                                  {stat.votos_count === 1 ? 'unidad' : 'unidades'} (esta
                                                  opción)
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                        <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                                          <div
                                            className="h-2 rounded-full transition-all duration-500"
                                            style={{
                                              backgroundColor: stat.color,
                                              width: `${
                                                pregunta.tipo_votacion === 'coeficiente'
                                                  ? stat.porcentaje_coeficiente
                                                  : stat.porcentaje_nominal
                                              }%`,
                                            }}
                                          />
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  {pregunta.umbral_aprobacion != null &&
                                    estadisticas[pregunta.id]?.length > 0 &&
                                    (() => {
                                      const { aprobado, pct, opcion } = evaluarAprobacion(
                                        estadisticas[pregunta.id].map((s) => ({
                                          texto: s.texto_opcion,
                                          pct:
                                            pregunta.tipo_votacion === 'coeficiente'
                                              ? s.porcentaje_coeficiente
                                              : s.porcentaje_nominal,
                                        })),
                                        pregunta.umbral_aprobacion ?? 100
                                      )
                                      return (
                                        <div
                                          className={`mt-3 py-2 px-3 rounded-lg text-center text-sm font-semibold ${aprobado ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'}`}
                                        >
                                          Mayoría necesaria ({pregunta.umbral_aprobacion}%) — Resultado:{' '}
                                          {aprobado ? 'Aprobado' : 'No aprobado'} (
                                          {opcion?.texto ?? 'Sin votos'}: {pct.toFixed(1)}%)
                                        </div>
                                      )
                                    })()}
                                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-3 text-center space-y-1">
                                    <span className="block">
                                      {pregunta.tipo_votacion === 'coeficiente'
                                        ? '📊 Votación ponderada por coeficiente (Ley 675). El % de cada barra es la participación de esa opción sobre el coeficiente total del conjunto.'
                                        : '📊 Votación nominal (un voto por unidad). Por opción: % sobre unidades del conjunto; el número abajo es cuántas unidades eligieron esa opción.'}
                                    </span>
                                  </p>
                                </div>
                              )}
                          </div>
                        )}

                        {/* Acciones de edición/archivo/eliminación */}
                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-gray-200 dark:border-gray-700">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => !isDemo && !isReadOnlyStructure && handleEditClick(pregunta)}
                            disabled={isDemo || isReadOnlyStructure}
                            className="text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-900/20 flex items-center gap-1"
                            title={
                              isDemo
                                ? 'Modo demostración: no se puede editar'
                                : isReadOnlyStructure
                                  ? 'Estructura congelada (solo lectura)'
                                  : pregunta.estado === 'pendiente'
                                    ? 'Editar pregunta completa'
                                    : 'Editar texto (se actualiza en acceso)'
                            }
                          >
                            <Edit className="w-4 h-4" />
                            <span className="hidden sm:inline text-xs">
                              {pregunta.estado === 'pendiente' ? 'Editar' : 'Editar texto'}
                            </span>
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleArchivarPregunta(pregunta.id)}
                            disabled={archivingPreguntaId === pregunta.id}
                            className="text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-900/20 flex items-center gap-1"
                            title="Las preguntas archivadas no aparecerán en el acta final"
                          >
                            {archivingPreguntaId === pregunta.id ? (
                              <span className="inline-block w-4 h-4 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <Archive className="w-4 h-4" />
                            )}
                            <span className="hidden sm:inline text-xs">Archivar</span>
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => !isDemo && !isReadOnlyStructure && setDeletingPregunta(pregunta)}
                            disabled={pregunta.estado === 'abierta' || isDemo || isReadOnlyStructure}
                            className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20"
                            title={
                              isDemo
                                ? 'Modo demostración: no se puede eliminar'
                                : pregunta.estado === 'abierta'
                                  ? 'No puedes eliminar una pregunta abierta'
                                  : 'Eliminar pregunta'
                            }
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))}

                    {/* Preguntas archivadas (colapsable) */}
                    {preguntasArchivadas.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setShowPreguntasArchivadas((v) => !v)}
                          className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 dark:bg-slate-800/50 text-left text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <span>Preguntas archivadas ({preguntasArchivadas.length})</span>
                          {showPreguntasArchivadas ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                        {showPreguntasArchivadas && (
                          <div className="p-4 space-y-3 border-t border-slate-200 dark:border-slate-700">
                            {preguntasArchivadas.map((pregunta) => (
                              <div
                                key={pregunta.id}
                                className="flex items-center justify-between gap-3 py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/50"
                              >
                                <span className="text-sm text-slate-700 dark:text-slate-300 truncate flex-1">
                                  {pregunta.texto_pregunta}
                                </span>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleDesarchivarPregunta(pregunta.id)}
                                  disabled={archivingPreguntaId === pregunta.id}
                                  title="Devolver al orden del día"
                                >
                                  {archivingPreguntaId === pregunta.id ? (
                                    <span className="inline-block w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                                  ) : (
                                    <ArchiveRestore className="w-4 h-4 mr-1" />
                                  )}
                                  Desarchivar
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })()}
            </div>
          </div>
        </div>
      </main>

      {/* Modal: CRUD puntos del orden del día (abre desde panel lateral — Acceso público / zona quórum) */}
      <Dialog open={modalOrdenDiaOpen} onOpenChange={setModalOrdenDiaOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ListOrdered className="w-5 h-5 text-indigo-500 shrink-0" />
              Modificar orden del día
            </DialogTitle>
            <DialogDescription>
              Crea, edita, reordena o elimina puntos. Puedes asociar cada pregunta de votación a un punto al
              crearla o editarla. El <strong>punto actual de la sesión</strong> se indica en el panel
              izquierdo, junto a este botón.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <Label htmlFor="modal_nuevo_punto_titulo">Nuevo punto</Label>
                <Input
                  id="modal_nuevo_punto_titulo"
                  value={nuevoPuntoTitulo}
                  onChange={(e) => setNuevoPuntoTitulo(e.target.value)}
                  placeholder="Ej. Informe de gestión, Aprobación de cuentas…"
                  className="mt-1"
                  disabled={isReadOnlyStructure}
                />
              </div>
              <Button
                type="button"
                onClick={() => void handleAgregarPuntoOrden()}
                disabled={savingPuntoOrden || isReadOnlyStructure}
                className="bg-indigo-600 hover:bg-indigo-700 sm:mb-0"
              >
                {savingPuntoOrden ? 'Guardando…' : 'Agregar'}
              </Button>
              <div className="sm:col-span-2">
                <Label htmlFor="modal_nuevo_punto_desc" className="text-xs text-gray-500">
                  Descripción (opcional, ayuda en acta)
                </Label>
                <Input
                  id="modal_nuevo_punto_desc"
                  value={nuevoPuntoDesc}
                  onChange={(e) => setNuevoPuntoDesc(e.target.value)}
                  placeholder="Nota breve para la mesa o el acta"
                  className="mt-1"
                  disabled={isReadOnlyStructure}
                />
              </div>
            </div>

            {puntosOrdenSorted.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 italic">
                Aún no hay puntos. Puedes crear solo preguntas de votación, o añadir puntos aquí para alinear
                el acta con el orden del día real.
              </p>
            ) : (
              <ul className="space-y-2">
                {puntosOrdenSorted.map((p, idx) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-start gap-2 justify-between rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50/80 dark:bg-gray-900/40 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mr-2">
                        {p.orden}.
                      </span>
                      <span className="text-sm font-medium text-gray-900 dark:text-white">{p.titulo}</span>
                      {p.descripcion && (
                        <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5 wrap-break-word">
                          {p.descripcion}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => handleMoverPuntoOrden(p.id, 'up')}
                        disabled={idx === 0 || isReadOnlyStructure}
                        title="Subir"
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => handleMoverPuntoOrden(p.id, 'down')}
                        disabled={idx >= puntosOrdenSorted.length - 1 || isReadOnlyStructure}
                        title="Bajar"
                      >
                        ↓
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => {
                          setPuntoEditando(p)
                          setEditPuntoTitulo(p.titulo)
                          setEditPuntoDesc(p.descripcion ?? '')
                        }}
                        disabled={isReadOnlyStructure}
                      >
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 text-red-600 hover:text-red-700"
                        onClick={() => void handleEliminarPuntoOrden(p)}
                        disabled={isReadOnlyStructure}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: editar punto del orden del día */}
      <Dialog
        open={puntoEditando !== null}
        onOpenChange={(open) => {
          if (!open) setPuntoEditando(null)
        }}
      >
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle>Editar punto del orden del día</DialogTitle>
            <DialogDescription>Cambios visibles en la votación pública y en el acta.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div>
              <Label htmlFor="edit_punto_titulo">Título</Label>
              <Input
                id="edit_punto_titulo"
                value={editPuntoTitulo}
                onChange={(e) => setEditPuntoTitulo(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="edit_punto_desc">Descripción (opcional)</Label>
              <textarea
                id="edit_punto_desc"
                value={editPuntoDesc}
                onChange={(e) => setEditPuntoDesc(e.target.value)}
                rows={3}
                className="mt-1 w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <Button type="button" variant="outline" onClick={() => setPuntoEditando(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={() => void handleGuardarEdicionPunto()}
                disabled={savingEditPunto}
                className="bg-indigo-600 hover:bg-indigo-700"
              >
                {savingEditPunto ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Nueva Pregunta */}
      <Dialog open={showNewPregunta} onOpenChange={setShowNewPregunta}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle>Agregar Pregunta</DialogTitle>
            <DialogDescription>Crea una nueva pregunta para la asamblea</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-4">
            <div>
              <Label htmlFor="texto_pregunta">
                Texto de la Pregunta <span className="text-red-500">*</span>
              </Label>
              <textarea
                id="texto_pregunta"
                value={newPregunta.texto_pregunta}
                onChange={(e) => setNewPregunta({ ...newPregunta, texto_pregunta: e.target.value })}
                placeholder="¿Aprueban el presupuesto para el año 2026?"
                className="mt-2 w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                rows={3}
              />
            </div>

            <div>
              <Label htmlFor="descripcion">Descripción (Opcional)</Label>
              <Input
                id="descripcion"
                value={newPregunta.descripcion}
                onChange={(e) => setNewPregunta({ ...newPregunta, descripcion: e.target.value })}
                placeholder="Contexto adicional..."
                className="mt-2"
              />
            </div>

            <div>
              <Label htmlFor="tipo_votacion">Tipo de Votación</Label>
              <Select
                id="tipo_votacion"
                value={newPregunta.tipo_votacion}
                onChange={(e) =>
                  setNewPregunta({
                    ...newPregunta,
                    tipo_votacion: e.target.value as 'coeficiente' | 'nominal',
                  })
                }
                className="mt-2"
              >
                <option value="coeficiente">Por Coeficiente (Ponderado)</option>
                <option value="nominal">Nominal (Un voto por unidad)</option>
              </Select>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {newPregunta.tipo_votacion === 'coeficiente'
                  ? 'El voto se calcula según el coeficiente de cada unidad (Ley 675)'
                  : 'Cada unidad tiene un voto con el mismo peso'}
              </p>
            </div>

            <div>
              <Label htmlFor="umbral_aprobacion">Umbral de aprobación (%) — opcional</Label>
              <Input
                id="umbral_aprobacion"
                type="number"
                min={0}
                max={100}
                step={0.01}
                placeholder="Ej: 50, 70, 100. Vacío = no mostrar Aprobado/No aprobado"
                value={newPregunta.umbral_aprobacion ?? ''}
                onChange={(e) => {
                  const v = e.target.value.trim()
                  if (Number(v) > 100) toast.error('El umbral va de 1 a 100.')
                  setNewPregunta({
                    ...newPregunta,
                    umbral_aprobacion: v === '' ? null : Math.min(100, Math.max(0, parseFloat(v) || 0)),
                  })
                }}
                className="mt-2"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                50 = mayoría simple, 70 = calificada (ej. reforma estatutos), 100 = unanimidad.
              </p>
            </div>

            <div>
              <Label htmlFor="nueva_pregunta_punto">Punto del orden del día (opcional)</Label>
              <Select
                id="nueva_pregunta_punto"
                value={newPregunta.punto_orden_dia_id ?? ''}
                onChange={(e) =>
                  setNewPregunta({
                    ...newPregunta,
                    punto_orden_dia_id: e.target.value === '' ? null : e.target.value,
                  })
                }
                className="mt-2"
              >
                <option value="">Sin agrupar (global)</option>
                {puntosOrdenSorted.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.orden}. {p.titulo}
                  </option>
                ))}
              </Select>
            </div>

            {/* Opciones de Respuesta */}
            <div className="border-t pt-4">
              <div className="flex items-center justify-between mb-3">
                <Label>
                  Opciones de Respuesta <span className="text-red-500">*</span>
                </Label>
                <Button type="button" size="sm" variant="outline" onClick={addOpcion}>
                  <Plus className="w-3 h-3 mr-1" />
                  Agregar Opción
                </Button>
              </div>

              <div className="space-y-2">
                {opciones.map((opcion, index) => (
                  <div key={index} className="flex items-center space-x-2">
                    <Input
                      value={opcion.texto_opcion}
                      onChange={(e) => updateOpcion(index, 'texto_opcion', e.target.value)}
                      placeholder={`Opción ${index + 1}`}
                      className="flex-1"
                    />
                    <input
                      type="color"
                      value={opcion.color}
                      onChange={(e) => updateOpcion(index, 'color', e.target.value)}
                      className="w-10 h-10 rounded-sm border border-gray-300 dark:border-gray-600 cursor-pointer"
                      title="Color de la opción"
                    />
                    {opciones.length > 2 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => removeOpcion(index)}
                        className="text-red-600 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                Mínimo 2 opciones. Puedes personalizar los textos y colores.
              </p>
            </div>

            <div className="flex space-x-3 pt-4">
              <Button
                variant="outline"
                onClick={() => {
                  setShowNewPregunta(false)
                  setNewPregunta({
                    texto_pregunta: '',
                    descripcion: '',
                    tipo_votacion: 'coeficiente',
                    umbral_aprobacion: null,
                    punto_orden_dia_id: null,
                  })
                  setOpciones([
                    { texto_opcion: 'A favor', orden: 1, color: '#10b981' },
                    { texto_opcion: 'En contra', orden: 2, color: '#ef4444' },
                    { texto_opcion: 'Me abstengo', orden: 3, color: '#6b7280' },
                  ])
                }}
                disabled={savingPregunta}
                className="flex-1"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleCreatePregunta}
                disabled={savingPregunta}
                className="flex-1 bg-linear-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700"
              >
                {savingPregunta ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    Guardar Pregunta
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Editar Pregunta */}
      <Dialog open={editingPregunta !== null} onOpenChange={() => setEditingPregunta(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle>Editar Pregunta</DialogTitle>
            <DialogDescription>
              {editingPregunta &&
              (editingPregunta.estado === 'abierta' || editingPregunta.estado === 'cerrada')
                ? 'Puedes editar el texto, descripción, tipo y umbral. Las opciones ya publicadas no se pueden renombrar aquí; puedes añadir opciones nuevas o eliminar una opción existente (con confirmación; se borran los votos de esa opción). Deben quedar al menos 2 opciones.'
                : 'Modifica los datos de la pregunta y sus opciones.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-4">
            <div>
              <Label htmlFor="edit-texto_pregunta">
                Texto de la Pregunta <span className="text-red-500">*</span>
              </Label>
              <textarea
                id="edit-texto_pregunta"
                value={editForm.texto_pregunta}
                onChange={(e) => setEditForm({ ...editForm, texto_pregunta: e.target.value })}
                placeholder="¿Aprueban el presupuesto para el año 2026?"
                className="mt-2 w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                rows={3}
              />
            </div>

            <div>
              <Label htmlFor="edit-descripcion">Descripción (Opcional)</Label>
              <Input
                id="edit-descripcion"
                value={editForm.descripcion}
                onChange={(e) => setEditForm({ ...editForm, descripcion: e.target.value })}
                placeholder="Contexto adicional..."
                className="mt-2"
              />
            </div>

            <div>
              <Label htmlFor="edit-tipo_votacion">Tipo de Votación</Label>
              <Select
                id="edit-tipo_votacion"
                value={editForm.tipo_votacion}
                onChange={(e) =>
                  setEditForm({ ...editForm, tipo_votacion: e.target.value as 'coeficiente' | 'nominal' })
                }
                className="mt-2"
              >
                <option value="coeficiente">Por Coeficiente (Ponderado)</option>
                <option value="nominal">Nominal (Un voto por unidad)</option>
              </Select>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {editForm.tipo_votacion === 'coeficiente'
                  ? 'El voto se calcula según el coeficiente de cada unidad (Ley 675)'
                  : 'Cada unidad tiene un voto con el mismo peso'}
              </p>
            </div>

            <div>
              <Label htmlFor="edit-umbral_aprobacion">Umbral de aprobación (%) — opcional</Label>
              <Input
                id="edit-umbral_aprobacion"
                type="number"
                min={0}
                max={100}
                step={0.01}
                placeholder="Ej: 50, 70, 100. Vacío = no mostrar Aprobado/No aprobado"
                value={editForm.umbral_aprobacion ?? ''}
                onChange={(e) => {
                  const v = e.target.value.trim()
                  if (Number(v) > 100) toast.error('El umbral va de 1 a 100.')
                  setEditForm({
                    ...editForm,
                    umbral_aprobacion: v === '' ? null : Math.min(100, Math.max(0, parseFloat(v) || 0)),
                  })
                }}
                className="mt-2"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                50 = mayoría simple, 70 = calificada (ej. reforma estatutos), 100 = unanimidad.
              </p>
            </div>

            <div>
              <Label htmlFor="edit_pregunta_punto">Punto del orden del día (opcional)</Label>
              <Select
                id="edit_pregunta_punto"
                value={editForm.punto_orden_dia_id ?? ''}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    punto_orden_dia_id: e.target.value === '' ? null : e.target.value,
                  })
                }
                className="mt-2"
              >
                <option value="">Sin agrupar (global)</option>
                {puntosOrdenSorted.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.orden}. {p.titulo}
                  </option>
                ))}
              </Select>
            </div>

            {editingPregunta &&
              (editingPregunta.estado === 'pendiente' ||
                editingPregunta.estado === 'abierta' ||
                editingPregunta.estado === 'cerrada') && (
                <>
                  <div className="border-t pt-4">
                    <div className="flex items-center justify-between mb-3">
                      <Label>
                        Opciones de respuesta{' '}
                        {editingPregunta.estado === 'pendiente' && <span className="text-red-500">*</span>}
                      </Label>
                      <Button type="button" size="sm" variant="outline" onClick={addEditOpcion}>
                        <Plus className="w-3 h-3 mr-1" />
                        Agregar opción
                      </Button>
                    </div>

                    {(editingPregunta.estado === 'abierta' || editingPregunta.estado === 'cerrada') && (
                      <p className="text-xs text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2 mb-3">
                        Las opciones ya publicadas no se pueden renombrar. Puedes añadir filas nuevas o usar
                        la papelera para quitar una opción (pide confirmación y elimina los votos de esa
                        opción). Deben quedar al menos 2 opciones.
                      </p>
                    )}

                    <div className="space-y-2">
                      {editOpciones.map((opcion, index) => {
                        const opcionBloqueada =
                          !!opcion.id &&
                          (editingPregunta.estado === 'abierta' || editingPregunta.estado === 'cerrada')
                        const puedeQuitarFila =
                          editOpciones.length > 2 &&
                          (editingPregunta.estado === 'pendiente' ||
                            editingPregunta.estado === 'abierta' ||
                            editingPregunta.estado === 'cerrada')
                        const quitandoEsta = opcion.id != null && eliminandoOpcionId === opcion.id
                        return (
                          <div key={opcion.id ?? `nueva-${index}`} className="flex items-center space-x-2">
                            <Input
                              value={opcion.texto_opcion}
                              onChange={(e) => updateEditOpcion(index, 'texto_opcion', e.target.value)}
                              placeholder={`Opción ${index + 1}`}
                              className="flex-1"
                              disabled={opcionBloqueada}
                              readOnly={opcionBloqueada}
                            />
                            <input
                              type="color"
                              value={opcion.color}
                              onChange={(e) => updateEditOpcion(index, 'color', e.target.value)}
                              className="w-10 h-10 rounded-sm border border-gray-300 dark:border-gray-600 cursor-pointer disabled:opacity-50"
                              title="Color de la opción"
                              disabled={opcionBloqueada}
                            />
                            {puedeQuitarFila && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void removeEditOpcion(index)}
                                disabled={quitandoEsta || (eliminandoOpcionId != null && opcion.id != null)}
                                className="text-red-600 hover:text-red-700"
                                title={
                                  opcionBloqueada
                                    ? 'Eliminar opción y los votos asociados (pide confirmación)'
                                    : 'Quitar opción'
                                }
                              >
                                {quitandoEsta ? (
                                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-red-600" />
                                ) : (
                                  <Trash2 className="w-4 h-4" />
                                )}
                              </Button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                      {editingPregunta.estado === 'pendiente'
                        ? 'Mínimo 2 opciones. Puedes personalizar textos y colores.'
                        : 'Las opciones nuevas se guardan al pulsar «Guardar cambios». Quitar una opción ya publicada pide confirmación y elimina sus votos al instante.'}
                    </p>
                  </div>
                </>
              )}

            <div className="flex space-x-3 pt-4">
              <Button
                variant="outline"
                onClick={() => setEditingPregunta(null)}
                disabled={savingEdit}
                className="flex-1"
              >
                Cancelar
              </Button>
              <Button
                onClick={handleSaveEdit}
                disabled={savingEdit}
                className="flex-1 bg-linear-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700"
              >
                {savingEdit ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4 mr-2" />
                    Guardar Cambios
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Eliminar Pregunta */}
      <Dialog open={deletingPregunta !== null} onOpenChange={() => setDeletingPregunta(null)}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>¿Eliminar pregunta?</DialogTitle>
            <DialogDescription>{deletingPregunta?.texto_pregunta}</DialogDescription>
          </DialogHeader>

          <Alert variant="warning" className="my-4">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Advertencia</AlertTitle>
            <AlertDescription>
              Esta acción no se puede deshacer. La pregunta y sus votos serán eliminados permanentemente.
            </AlertDescription>
          </Alert>

          <div className="flex flex-col-reverse sm:flex-row gap-3 pt-4">
            <Button
              variant="outline"
              onClick={() => setDeletingPregunta(null)}
              disabled={deleting}
              className="w-full sm:flex-1"
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeletePregunta}
              disabled={deleting}
              className="w-full sm:flex-1"
            >
              {deleting ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                  Eliminando...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" />
                  Eliminar
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: Registrar voto a nombre de residentes (mismo flujo que asistente delegado) */}
      <Dialog open={showRegistroVotoAdmin} onOpenChange={setShowRegistroVotoAdmin}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl p-0 gap-0">
          <div className="bg-linear-to-r from-indigo-600 to-purple-600 px-5 py-4 rounded-t-3xl">
            <DialogHeader className="space-y-1 text-left">
              <DialogTitle className="flex items-center gap-2 text-white text-lg font-bold">
                <Vote className="w-5 h-5 shrink-0" />
                Registrar votos en asamblea
              </DialogTitle>
              <DialogDescription className="text-indigo-100 text-sm">
                Elige la pregunta, la opción y las unidades que aún no votaron en esa pregunta. Puedes repetir
                por cada pregunta u opción. Trazabilidad como administrador.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="p-4 space-y-4">
            {loadingRegistroVotoModal ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-8">
                Cargando unidades y estado de votos…
              </p>
            ) : preguntasAbiertas.length === 0 ? (
              <p className="text-sm text-gray-500">No hay preguntas con votación abierta.</p>
            ) : (
              <>
                <div>
                  <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1.5 block">
                    Pregunta
                  </span>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {preguntasAbiertas.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setRegistroAdminPreguntaId(p.id)
                          setRegistroAdminOpcionId('')
                          setUnidadesRegistroSeleccionadas([])
                        }}
                        className={`w-full text-left px-4 py-3 rounded-2xl border text-sm font-medium transition-colors ${
                          registroAdminPreguntaId === p.id
                            ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-400 text-indigo-800 dark:text-indigo-200'
                            : 'border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {p.texto_pregunta}
                      </button>
                    ))}
                  </div>
                </div>

                {registroAdminPreguntaId && (
                  <>
                    <div>
                      <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1.5 block">
                        Opción a votar
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {(opcionesPreguntas[registroAdminPreguntaId] ?? [])
                          .filter((o) => o.id)
                          .map((opc) => (
                            <button
                              key={opc.id}
                              type="button"
                              onClick={() => setRegistroAdminOpcionId(opc.id!)}
                              className={`px-4 py-2 rounded-full border-2 text-sm font-semibold transition-all ${
                                registroAdminOpcionId === opc.id
                                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-md scale-105'
                                  : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-indigo-400'
                              }`}
                            >
                              {opc.texto_opcion}
                            </button>
                          ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                          Unidades a votar
                        </span>
                        <span className="text-xs text-gray-400">
                          {
                            unidadesParaVoto.filter(
                              (u) =>
                                !votosRegistradosAdmin.some(
                                  (v) => v.unidad_id === u.id && v.pregunta_id === registroAdminPreguntaId
                                )
                            ).length
                          }{' '}
                          pendientes
                        </span>
                      </div>
                      <div className="relative mb-2">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                        <Input
                          type="text"
                          value={searchUnidadesRegistro}
                          onChange={(e) => setSearchUnidadesRegistro(e.target.value)}
                          placeholder="Torre, número, nombre o correo…"
                          className="pl-9 rounded-2xl"
                        />
                      </div>
                      {unidadesListaRegistroVoto.length > 0 && (
                        <div className="flex items-center justify-between text-xs mb-2">
                          <button
                            type="button"
                            className="text-indigo-600 dark:text-indigo-400 underline underline-offset-2"
                            onClick={toggleSeleccionarTodasRegistro}
                          >
                            {unidadesListaRegistroVoto.every((u) =>
                              unidadesRegistroSeleccionadas.includes(u.id)
                            ) && unidadesListaRegistroVoto.length > 0
                              ? 'Deseleccionar todas'
                              : 'Seleccionar todas'}
                          </button>
                          <span className="text-gray-500 dark:text-gray-400">
                            {unidadesRegistroSeleccionadas.length} seleccionada(s)
                          </span>
                        </div>
                      )}
                      <div className="max-h-48 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 p-2 space-y-1">
                        {unidadesListaRegistroVoto.length === 0 ? (
                          <p className="text-sm text-center text-gray-500 dark:text-gray-400 py-4">
                            {unidadesParaVoto.every((u) =>
                              votosRegistradosAdmin.some(
                                (v) => v.unidad_id === u.id && v.pregunta_id === registroAdminPreguntaId
                              )
                            )
                              ? 'Todas las unidades ya votaron en esta pregunta.'
                              : 'Sin coincidencias con la búsqueda.'}
                          </p>
                        ) : (
                          unidadesListaRegistroVoto.map((u) => {
                            const checked = unidadesRegistroSeleccionadas.includes(u.id)
                            return (
                              <label
                                key={u.id}
                                className={`flex items-center gap-3 px-3 py-2.5 rounded-2xl cursor-pointer transition-colors border ${
                                  checked
                                    ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-300 dark:border-indigo-700'
                                    : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-800/50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleUnidadRegistro(u.id)}
                                  className="w-4 h-4 accent-indigo-600 cursor-pointer"
                                />
                                <div className="flex-1 min-w-0">
                                  <span className="text-sm font-medium text-gray-900 dark:text-white">
                                    {u.torre && u.torre !== 'S/T' ? `T${u.torre} · ` : ''}Apto {u.numero}
                                  </span>
                                  <span className="block text-xs text-gray-500 truncate">
                                    {u.nombre_propietario || 'Sin nombre'}
                                  </span>
                                </div>
                                {typeof u.coeficiente === 'number' && (
                                  <span className="text-xs text-gray-400 shrink-0">
                                    {u.coeficiente.toFixed(3)}%
                                  </span>
                                )}
                              </label>
                            )
                          })
                        )}
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <Label className="text-gray-700 dark:text-gray-300">Nombre en acta (opcional)</Label>
                  <Input
                    type="text"
                    value={votanteNombreRegistro}
                    onChange={(e) => setVotanteNombreRegistro(e.target.value)}
                    placeholder="Si no indicas, se usa el nombre registrado en cada unidad"
                    className="mt-1 rounded-2xl"
                  />
                </div>

                {registroAdminPreguntaId &&
                  (!registroAdminOpcionId || unidadesRegistroSeleccionadas.length === 0) && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 text-center">
                      {!registroAdminOpcionId
                        ? 'Selecciona una opción de voto'
                        : 'Selecciona al menos una unidad'}
                    </p>
                  )}

                <div className="flex gap-3 pt-2">
                  <Button
                    variant="outline"
                    onClick={() => setShowRegistroVotoAdmin(false)}
                    disabled={savingRegistroVoto}
                    className="flex-1 rounded-2xl"
                  >
                    Cerrar
                  </Button>
                  <Button
                    onClick={handleRegistrarVotoAdmin}
                    disabled={
                      savingRegistroVoto ||
                      unidadesRegistroSeleccionadas.length === 0 ||
                      !registroAdminOpcionId ||
                      !registroAdminPreguntaId
                    }
                    className="flex-1 rounded-2xl bg-indigo-600 hover:bg-indigo-700"
                  >
                    {savingRegistroVoto ? (
                      <>
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2 inline-block" />
                        Registrando...
                      </>
                    ) : (
                      <>
                        <Vote className="w-4 h-4 mr-2 inline" />
                        Registrar{' '}
                        {unidadesRegistroSeleccionadas.length > 0
                          ? `${unidadesRegistroSeleccionadas.length} voto${unidadesRegistroSeleccionadas.length !== 1 ? 's' : ''}`
                          : 'votos'}
                      </>
                    )}
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Asamblea activada — ventana de gracia (días configurables) */}
      <Dialog open={showModalAsambleaActivada} onOpenChange={setShowModalAsambleaActivada}>
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-800 dark:text-green-200">
              <CheckCircle2 className="w-5 h-5" />
              ¡Asamblea Activada!
            </DialogTitle>
            <DialogDescription>
              Tienes{' '}
              <strong>
                {ventanaGraciaDias} día{ventanaGraciaDias !== 1 ? 's' : ''} ({horasGracia} horas)
              </strong>{' '}
              para realizar ajustes finales antes de que la estructura se congele. Puedes agregar, editar o
              archivar preguntas y unidades durante este periodo. Después, o al pulsar &quot;Finalizar
              Asamblea&quot;, la asamblea quedará en solo lectura y podrás generar el acta cuando quieras.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4">
            <Button onClick={() => setShowModalAsambleaActivada(false)} className="w-full">
              Entendido
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Enviar enlace por WhatsApp o correo a cada unidad (cada envío por separado) */}
      <Dialog open={showModalEnviarEnlace} onOpenChange={handleOpenChangeModalEnviarEnlace}>
        <DialogContent
          showCloseButton={!envioCorreoEnCurso}
          aria-busy={envioCorreoEnCurso}
          className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col rounded-3xl"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-gray-900 dark:text-white">
              <LinkIcon className="w-5 h-5" />
              Enviar enlace de votación a cada contacto
            </DialogTitle>
            <DialogDescription>
              Cada envío se abre por separado (WhatsApp o correo) para que nadie vea el teléfono o email de
              otros. Usa los teléfonos y correos registrados en las unidades del conjunto. Puedes añadir un
              WhatsApp o un correo adicional (ej. grupo de la copropiedad o un email no registrado en ninguna
              unidad).
            </DialogDescription>
            {envioCorreoEnCurso && (
              <Alert variant="info" className="mt-3 border-indigo-200 dark:border-indigo-800 text-left">
                <Info className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden />
                <AlertDescription className="text-indigo-900 dark:text-indigo-100 text-xs sm:text-sm">
                  <strong>Envío en curso.</strong> No cierres esta ventana hasta que termine «Enviando…», para
                  poder ver el resumen (éxitos y errores por correo).
                </AlertDescription>
              </Alert>
            )}
          </DialogHeader>
          <div className="flex-1 overflow-y-auto space-y-6 py-2">
            {loadingUnidadesEnvio ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Cargando unidades...</p>
            ) : (
              <>
                <div className="rounded-lg border border-gray-200 dark:border-gray-600 p-3 bg-gray-50 dark:bg-gray-800/50">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-1">
                    <MessageCircle className="w-4 h-4 text-green-600" />
                    WhatsApp adicional (ej. grupo de la copropiedad)
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                    Si tienes un grupo o número de WhatsApp de la copropiedad que no está inscrito a ninguna
                    unidad, agrégalo aquí.
                  </p>
                  <div className="flex gap-2 flex-wrap items-center">
                    <Input
                      type="tel"
                      placeholder="Ej. 573001234567 o 3001234567"
                      value={whatsappAdicionalEnvio}
                      onChange={(e) => setWhatsappAdicionalEnvio(e.target.value)}
                      className="max-w-[220px]"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-green-300 dark:border-green-700 text-green-700 dark:text-green-400"
                      onClick={() => {
                        const num = normalizarTelefonoWhatsApp(whatsappAdicionalEnvio)
                        if (!num) {
                          toast.error('Ingresa un número válido')
                          return
                        }
                        abrirWhatsAppUnidad(whatsappAdicionalEnvio)
                      }}
                    >
                      Enviar a este número
                    </Button>
                  </div>
                </div>
                <div className="rounded-lg border border-gray-200 dark:border-gray-600 p-3 bg-gray-50 dark:bg-gray-800/50">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-1">
                    <Mail className="w-4 h-4 text-indigo-600" />
                    Correo adicional (no registrado en unidades)
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                    Envía el enlace de votación a un correo que no esté en el registro de unidades (ej.
                    apoderado, familiar, otro contacto).
                  </p>
                  <div className="flex gap-2 flex-wrap items-center">
                    <Input
                      type="email"
                      placeholder="Ej. contacto@ejemplo.com"
                      value={emailAdicionalEnvio}
                      onChange={(e) => setEmailAdicionalEnvio(e.target.value)}
                      className="max-w-[260px]"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400"
                      onClick={enviarCorreoAdicional}
                      disabled={!emailAdicionalEnvio.trim() || enviandoCorreoAdicional}
                    >
                      {enviandoCorreoAdicional ? 'Enviando…' : 'Enviar a este correo'}
                    </Button>
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-1">
                    <MessageCircle className="w-4 h-4 text-green-600" />
                    Por WhatsApp (teléfono de la unidad)
                  </h3>
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600 p-2">
                    {unidadesParaEnvio
                      .filter((u) => (u.telefono_propietario || u.telefono)?.trim())
                      .map((u) => {
                        const tel = (u.telefono_propietario || u.telefono)?.trim() ?? ''
                        return (
                          <li key={u.id} className="flex items-center justify-between gap-2 text-sm">
                            <span className="truncate text-gray-700 dark:text-gray-300">
                              {u.torre ? `${u.torre} - ` : ''}
                              {u.numero}
                              {tel ? ` · ${tel}` : ''}
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              className="shrink-0 border-green-300 dark:border-green-700 text-green-700 dark:text-green-400"
                              onClick={() => abrirWhatsAppUnidad(tel)}
                            >
                              WhatsApp
                            </Button>
                          </li>
                        )
                      })}
                    {unidadesParaEnvio.filter((u) => (u.telefono_propietario || u.telefono)?.trim())
                      .length === 0 && (
                      <li className="text-gray-500 dark:text-gray-400 text-sm py-2">
                        No hay unidades con teléfono registrado.
                      </li>
                    )}
                  </ul>
                </div>
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1 min-w-0">
                      <Mail className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>Por correo (email de la unidad)</span>
                    </h3>
                    <Link
                      href="/dashboard/configuracion#poderes-correo"
                      onClick={(e) => {
                        if (envioCorreoEnCurso) {
                          e.preventDefault()
                          toast.info(
                            'Espera a que termine el envío de correo antes de ir a la plantilla, para no perder el resumen.'
                          )
                          return
                        }
                        setShowModalEnviarEnlace(false)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/90 dark:border-indigo-700/80 bg-indigo-50/90 dark:bg-indigo-950/50 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 transition-colors shrink-0"
                      title="Editar plantilla del mensaje (invitación y texto adicional)"
                    >
                      <Settings2 className="w-3.5 h-3.5 opacity-90" aria-hidden />
                      Plantilla
                    </Link>
                  </div>
                  {correosRegistrados.length > 0 && (
                    <div className="mb-2">
                      <Button
                        size="sm"
                        className="bg-indigo-600 hover:bg-indigo-700 text-white"
                        onClick={abrirCorreoATodos}
                        disabled={enviandoCorreoTodos}
                      >
                        {enviandoCorreoTodos ? (
                          <>Enviando…</>
                        ) : (
                          <>
                            <Mail className="w-4 h-4 mr-1" />
                            Enviar a todos los registrados ({correosRegistrados.length})
                          </>
                        )}
                      </Button>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        Se enviarán por correo electrónico desde el servidor (sin abrir Outlook).
                      </p>
                    </div>
                  )}
                  {resultadoEnvioCorreo && resultadoEnvioCorreo.total > 0 && (
                    <Alert
                      variant="default"
                      className={
                        resultadoEnvioCorreo.errores?.length
                          ? 'border-amber-300/90 bg-amber-50/90 dark:border-amber-700/80 dark:bg-amber-950/40'
                          : 'border-emerald-200/90 bg-emerald-50/80 dark:border-emerald-800/70 dark:bg-emerald-950/35'
                      }
                    >
                      {resultadoEnvioCorreo.errores?.length ? (
                        <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                      )}
                      <AlertTitle className="text-sm">
                        Resultado del envío: {resultadoEnvioCorreo.enviados} de {resultadoEnvioCorreo.total}{' '}
                        correo(s) enviado(s)
                        {resultadoEnvioCorreo.errores?.length
                          ? ` · ${resultadoEnvioCorreo.errores.length} con error`
                          : ''}
                      </AlertTitle>
                      <AlertDescription className="space-y-2 text-xs text-gray-700 dark:text-gray-300">
                        {resultadoEnvioCorreo.errores?.length ? (
                          <div className="max-h-36 overflow-y-auto rounded-md border border-amber-200/80 bg-white/60 dark:border-amber-900/50 dark:bg-gray-900/40 p-2 font-mono text-xs leading-relaxed">
                            {resultadoEnvioCorreo.errores.map((line, i) => (
                              <p key={i} className="break-all">
                                {line}
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p>Todos los destinatarios se enviaron correctamente.</p>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => setResultadoEnvioCorreo(null)}
                        >
                          Ocultar resumen
                        </Button>
                      </AlertDescription>
                    </Alert>
                  )}
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-600 p-2">
                    {unidadesParaEnvio
                      .filter((u) => (u.email_propietario || u.email)?.trim())
                      .map((u) => {
                        const email = (u.email_propietario || u.email)?.trim() ?? ''
                        return (
                          <li key={u.id} className="flex items-center justify-between gap-2 text-sm">
                            <span className="truncate text-gray-700 dark:text-gray-300">
                              {u.torre ? `${u.torre} - ` : ''}
                              {u.numero}
                              {email ? ` · ${email}` : ''}
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              className="shrink-0 border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400"
                              onClick={() => abrirCorreoUnidad(email)}
                              disabled={enviandoCorreoEmail === email}
                            >
                              {enviandoCorreoEmail === email ? 'Enviando…' : 'Correo'}
                            </Button>
                          </li>
                        )
                      })}
                    {unidadesParaEnvio.filter((u) => (u.email_propietario || u.email)?.trim()).length ===
                      0 && (
                      <li className="text-gray-500 dark:text-gray-400 text-sm py-2">
                        No hay unidades con correo registrado.
                      </li>
                    )}
                  </ul>
                </div>
              </>
            )}
          </div>
          <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
            <Button
              variant="outline"
              disabled={envioCorreoEnCurso}
              onClick={() => handleOpenChangeModalEnviarEnlace(false)}
              className="w-full"
            >
              {envioCorreoEnCurso ? 'Espera a que termine el envío de correo…' : 'Cerrar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar finalizar asamblea */}
      <Dialog open={showModalConfirmarFinalizar} onOpenChange={setShowModalConfirmarFinalizar}>
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-5 h-5" />
              ¿Finalizar asamblea?
            </DialogTitle>
            <DialogDescription>
              ¿Estás seguro de finalizar? La estructura (preguntas y unidades) quedará en{' '}
              <strong>solo lectura</strong> y los resultados se archivarán permanentemente.
            </DialogDescription>
            <p className="text-sm text-muted-foreground mt-2">
              Al cerrar la asamblea el acta queda <strong>definitiva</strong> y podrás descargarla cuantas
              veces quieras. Si tienes activa la <strong>certificación blockchain (OpenTimestamps)</strong>,
              el acta se sellará automáticamente en la blockchain de Bitcoin al finalizar.
            </p>
            <p className="text-xs text-muted-foreground/60 mt-1">
              {plan
                ? 'Puedes reabrir la asamblea después mientras el plan esté vigente.'
                : 'Puedes reabrir la asamblea después sin cobro por reactivación; el consumo de tokens sigue el modelo de aceptación de privacidad en sesión.'}
            </p>
            {(() => {
              const nAbiertas = preguntas.filter((p) => p.estado === 'abierta').length
              const hayVerif = !!asamblea?.verificacion_asistencia_activa
              const hayDelegado = !!asamblea?.token_delegado
              if (nAbiertas === 0 && !hayVerif && !hayDelegado) return null
              const items: string[] = []
              if (nAbiertas > 0)
                items.push(nAbiertas === 1 ? '1 pregunta abierta' : `${nAbiertas} preguntas abiertas`)
              if (hayVerif) items.push('verificación de asistencia')
              if (hayDelegado) items.push('acceso del asistente delegado')
              return (
                <p className="text-sm text-amber-800/90 dark:text-amber-200/90 mt-3 border-l-2 border-amber-400 pl-3">
                  Se cerrarán automáticamente: <strong>{items.join(', ')}</strong>. Si reabres la asamblea más
                  adelante, tendrás que activarlos de nuevo manualmente.
                </p>
              )
            })()}
          </DialogHeader>
          <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={() => setShowModalConfirmarFinalizar(false)}
              className="w-full sm:flex-1"
            >
              Cancelar
            </Button>
            <Button
              className="w-full sm:flex-1 bg-amber-700 text-white hover:bg-amber-800"
              disabled={finalizando}
              onClick={handleFinalizarAsamblea}
            >
              {finalizando ? 'Finalizando…' : 'Sí, finalizar asamblea'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showModalPlan && !!plan} onOpenChange={setShowModalPlan}>
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle>Para activar falta el plan anual</DialogTitle>
          </DialogHeader>
          {plan && userId && asamblea.organization_id && (
            <PlanAnualCard plan={plan} userId={userId} conjuntoId={asamblea.organization_id} />
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar reiniciar simulación (demo) */}
      <Dialog open={showModalConfirmarReiniciarDemo} onOpenChange={setShowModalConfirmarReiniciarDemo}>
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
              <Play className="w-5 h-5" />
              ¿Reiniciar simulación?
            </DialogTitle>
            <DialogDescription>
              Se borrarán todos los votos de esta asamblea de simulación. Las preguntas y unidades se
              mantendrán. Podrás repetir la experiencia de votación desde cero.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={() => setShowModalConfirmarReiniciarDemo(false)}
              className="w-full sm:flex-1"
            >
              Cancelar
            </Button>
            <Button
              className="w-full sm:flex-1 bg-amber-700 text-white hover:bg-amber-800"
              disabled={reiniciandoDemo}
              onClick={handleReiniciarSimulacion}
            >
              {reiniciandoDemo ? 'Reiniciando…' : 'Sí, reiniciar simulación'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar reabrir asamblea (solo finalizada) */}
      <Dialog open={showModalConfirmarReabrir} onOpenChange={setShowModalConfirmarReabrir}>
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-green-800 dark:text-green-200">
              <Play className="w-5 h-5" />
              ¿Reabrir asamblea?
            </DialogTitle>
            <DialogDescription>
              Podrás hacer cambios y volver a votar. El acceso queda cerrado hasta que toques «Activar
              Votación Pública»; el enlace y el código siguen siendo los mismos.
              {!plan && (
                <>
                  {' '}
                  <strong>No se descuentan tokens</strong> al reabrir; el consumo por unidad se registra
                  cuando los votantes aceptan privacidad en la sesión pública.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={() => setShowModalConfirmarReabrir(false)}
              className="w-full sm:flex-1"
            >
              Cancelar
            </Button>
            <Button
              className="w-full sm:flex-1 bg-green-600 hover:bg-green-700 text-white"
              disabled={reabriendo}
              onClick={handleReabrirAsamblea}
            >
              {reabriendo ? 'Reabriendo…' : 'Sí, reabrir'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Aviso al reabrir quórum (activar verificación) — qué pasa y qué queda en el acta */}
      <Dialog open={showModalAvisoReabrirQuorum} onOpenChange={setShowModalAvisoReabrirQuorum}>
        <DialogContent className="max-w-lg rounded-3xl" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-indigo-800 dark:text-indigo-200">
              <UserCheck className="w-5 h-5" />
              Al reabrir la verificación de asistencia
            </DialogTitle>
            <DialogDescription>
              Comienza una nueva sesión: el quórum vuelve a cero y las personas deberán validar su asistencia
              de nuevo.
            </DialogDescription>
            <div className="space-y-2 text-left text-sm text-gray-600 dark:text-gray-400 mt-2">
              <p>
                Al cerrar la verificación, el resultado quedará registrado en el acta como asistencia general
                de la asamblea (no se asocia a preguntas concretas).
              </p>
              <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-gray-300 mt-3">
                <input
                  type="checkbox"
                  checked={noVolverMostrarAvisoQuorum}
                  onChange={(e) => setNoVolverMostrarAvisoQuorum(e.target.checked)}
                  className="rounded-sm border-gray-300"
                />
                No volver a mostrar este mensaje
              </label>
            </div>
          </DialogHeader>
          <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={() => setShowModalAvisoReabrirQuorum(false)}
              className="w-full sm:flex-1"
            >
              Cancelar
            </Button>
            <Button
              onClick={confirmarAvisoReabrirQuorum}
              className="w-full sm:flex-1 bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              Entendido, activar verificación
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Comprar tokens — CTA checkout; también se abre desde otras acciones que requieran saldo */}
      <Dialog open={sinTokensModalOpen} onOpenChange={setSinTokensModalOpen}>
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-amber-800 dark:text-amber-200">
              Saldo insuficiente de tokens (créditos)
            </DialogTitle>
            <DialogDescription>
              Tu saldo actual es <strong>{tokensDisponibles}</strong>. Compra tokens para cubrir operaciones
              que lo requieran (privacidad en sesión tras el umbral, envíos masivos, etc.).
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-4">
            {userId ? (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Cantidad de tokens (créditos) (mín. {MIN_TOKENS_COMPRA})
                  </label>
                  <input
                    type="number"
                    min={1}
                    placeholder={`Mín. ${MIN_TOKENS_COMPRA}`}
                    value={cantidadCompraSinTokens === 0 ? '' : cantidadCompraSinTokens}
                    onChange={(e) => {
                      if (e.target.value === '') {
                        setCantidadCompraSinTokens(0)
                        return
                      }
                      const v = parseInt(e.target.value, 10)
                      setCantidadCompraSinTokens(Number.isNaN(v) ? 0 : Math.max(0, v))
                    }}
                    className="w-full rounded-2xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-gray-900 dark:text-gray-100"
                  />
                  {cantidadCompraSinTokens > 0 && cantidadCompraSinTokens < MIN_TOKENS_COMPRA && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                      Mínimo {MIN_TOKENS_COMPRA} tokens (créditos) para comprar
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={checkoutLoadingSinTokens || cantidadCompraSinTokens < MIN_TOKENS_COMPRA}
                  onClick={async () => {
                    setCheckoutLoadingSinTokens(true)
                    try {
                      const cantidad = Math.max(MIN_TOKENS_COMPRA, cantidadCompraSinTokens)
                      const res = await fetch('/api/pagos/checkout-url', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          user_id: userId,
                          conjunto_id: asamblea?.organization_id ?? undefined,
                          cantidad_tokens: cantidad,
                        }),
                      })
                      const data = await res.json().catch(() => ({}))
                      if (res.ok && data?.url) {
                        setSinTokensModalOpen(false)
                        window.location.href = data.url
                      } else {
                        toast.error(data?.error ?? 'Error al generar enlace de pago')
                      }
                    } catch {
                      toast.error('Error al generar enlace de pago')
                    } finally {
                      setCheckoutLoadingSinTokens(false)
                    }
                  }}
                  className="inline-flex items-center justify-center gap-2 w-full py-3 px-4 rounded-3xl text-white text-base font-semibold hover:opacity-90 transition-opacity disabled:opacity-70 bg-linear-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700"
                >
                  {checkoutLoadingSinTokens
                    ? 'Generando enlace...'
                    : `Comprar ${Math.max(MIN_TOKENS_COMPRA, cantidadCompraSinTokens)} tokens (créditos) ahora`}
                </button>
              </>
            ) : (
              <span className="inline-flex items-center justify-center gap-2 w-full py-3 px-4 rounded-3xl bg-slate-200 dark:bg-slate-700 text-slate-500 text-base font-semibold cursor-not-allowed">
                Inicia sesión para comprar tokens (créditos).
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => setSinTokensModalOpen(false)}
              className="w-full"
            >
              Cerrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Editar fecha (paso 1) — solo borrador/activa */}
      <Dialog open={showEditFechaModal} onOpenChange={setShowEditFechaModal}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-gray-900 dark:text-white">
              <Calendar className="w-5 h-5" />
              Cambiar fecha y hora de la asamblea
            </DialogTitle>
            <DialogDescription>
              La nueva fecha y hora se aplicarán a la asamblea. Deberás confirmar el cambio en el siguiente
              paso.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-4">
            <div>
              <Label htmlFor="edit-fecha-input">Nueva fecha</Label>
              <Input
                id="edit-fecha-input"
                type="date"
                value={editFechaValue}
                onChange={(e) => setEditFechaValue(e.target.value)}
                className="w-full mt-1"
              />
            </div>
            <div>
              <Label htmlFor="edit-hora-input">Hora</Label>
              <Input
                id="edit-hora-input"
                type="time"
                value={editHoraValue}
                onChange={(e) => setEditHoraValue(e.target.value)}
                className="w-full mt-1"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <Button variant="outline" onClick={() => setShowEditFechaModal(false)} className="flex-1">
                Cancelar
              </Button>
              <Button
                onClick={() => {
                  setShowEditFechaModal(false)
                  setShowConfirmFechaModal(true)
                }}
                disabled={!editFechaValue.trim()}
                className="flex-1 bg-indigo-600 hover:bg-indigo-700"
              >
                Continuar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Confirmar cambio de fecha (paso 2 — doble confirmación) */}
      <Dialog open={showConfirmFechaModal} onOpenChange={setShowConfirmFechaModal}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader>
            <DialogTitle>¿Confirmar cambio de fecha y hora?</DialogTitle>
            <DialogDescription>
              La asamblea quedará programada para:{' '}
              <strong>
                {editFechaValue && editHoraValue
                  ? new Date(
                      editFechaValue + 'T' + (editHoraValue.trim() || '10:00').slice(0, 5) + ':00'
                    ).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' })
                  : ''}
              </strong>
              . ¿Deseas guardar este cambio?
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={() => setShowConfirmFechaModal(false)}
              className="w-full sm:flex-1"
            >
              Cancelar
            </Button>
            <Button
              onClick={handleConfirmarCambioFecha}
              disabled={savingFecha || !editFechaValue.trim()}
              className="w-full sm:flex-1 bg-indigo-600 hover:bg-indigo-700"
            >
              {savingFecha ? 'Guardando…' : 'Sí, guardar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal: Guía de paneles (Quórum, Preguntas, Poderes) — onboarding asamblea */}
      <Dialog open={showGuiaAsambleaModal} onOpenChange={setShowGuiaAsambleaModal}>
        <DialogContent className="max-w-lg rounded-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-gray-900 dark:text-white">
              <HelpCircle className="w-5 h-5 text-indigo-500" />
              Guía de esta asamblea
            </DialogTitle>
            <DialogDescription>Qué hace cada sección del panel de control</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-2 text-sm text-gray-700 dark:text-gray-300">
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-500" />
                Quórum y participación
              </h4>
              <p className="mt-1">
                Panel colapsable que muestra en tiempo real cuántas unidades han votado y el coeficiente
                acumulado (Ley 675). Necesitas al menos 50% del coeficiente para alcanzar quórum. Si activas
                la verificación de asistencia, aparece además la tarjeta{' '}
                <strong>Asistencia verificada</strong>, también cuando no hay preguntas abiertas. Puedes
                elegir qué mostrar (tarjetas de quórum e historial de validaciones) desde Configuración →
                Asamblea para este conjunto y tu usuario.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <Share2 className="w-4 h-4 text-indigo-500" />
                Acceso Público
              </h4>
              <p className="mt-1">
                Secciones colapsables: <strong>Enlace de votación</strong> (copiar, enviar enlace a contactos
                por WhatsApp o correo, Ver QR), <strong>Verificación de quórum</strong> (activar/desactivar y
                registrar asistencia manual), <strong>Acceso de asistente delegado</strong> (generar enlace
                para que otra persona registre asistencia y votos en tu nombre) y{' '}
                <strong>Desactivar votación</strong>. La página de Acceso tiene el mismo diseño colapsable.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-indigo-500" />
                Verificación de asistencia
              </h4>
              <p className="mt-1">
                Al activarla, los votantes ven un popup para confirmar asistencia. Sin preguntas abiertas =
                verificación <strong>general</strong>; con preguntas abiertas = asociada a todas. Al
                desactivar, el resultado queda en el acta. Al volver a activar comienza una{' '}
                <strong>nueva sesión</strong> (quórum a cero). Puedes registrar asistencia manualmente por
                unidad desde Acceso o la página de Control de acceso (solo cuenta la sesión actual).
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-500" />
                Acceso de asistente delegado
              </h4>
              <p className="mt-1">
                Permite generar un enlace seguro para una persona de confianza que pueda registrar asistencia
                y votos en nombre de unidades. Se gestiona desde Acceso Público (generar o revocar enlace).
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-500" />
                Preguntas de votación
              </h4>
              <p className="mt-1">
                Aquí creas y gestionas las preguntas. Puedes abrir o cerrar cada pregunta para que los
                residentes voten. Los resultados se actualizan en vivo. En <strong>borrador</strong> no se
                pueden crear preguntas: activa la asamblea primero (botón verde arriba) y luego podrás agregar
                preguntas.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                <LinkIcon className="w-4 h-4 text-indigo-500" />
                Gestión de poderes
              </h4>
              <p className="mt-1">
                Registra poderes (delegación de voto): cada apartamento que delega solo puede tener{' '}
                <strong>un</strong> poder activo a la vez; el mismo apoderado puede recibir varios poderes de{' '}
                <strong>distintos</strong> apartamentos, hasta el límite por apoderado.
              </p>
            </div>
          </div>
          <Button onClick={() => setShowGuiaAsambleaModal(false)} className="w-full mt-4">
            Entendido
          </Button>
        </DialogContent>
      </Dialog>

      <GuiaTokensModal
        open={guiaModalOpen}
        onOpenChange={setGuiaModalOpen}
        accesoPublicoContext={{
          estadoAsamblea: asamblea.estado,
          accesoPublico: !!asamblea.acceso_publico,
          isDemo: isDemo,
        }}
      />

      <ModalRegistroAsistencia
        open={showModalAsistencia}
        onOpenChange={setShowModalAsistencia}
        asambleaId={params.id}
        onGuardado={cargarStatsVerificacion}
      />
    </div>
  )
}
