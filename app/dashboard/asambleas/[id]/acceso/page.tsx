'use client'

import { useEffect, useState, useMemo, useRef } from 'react'
import { useRouter, useSearchParams, useParams } from 'next/navigation'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { supabase } from '@/lib/supabase'
import {
  ArrowLeft,
  Users,
  QrCode,
  RefreshCw,
  Clock,
  Vote,
  CheckCircle2,
  Copy,
  Search,
  UserCheck,
  UserX,
  Radio,
  Maximize2,
  X,
  Link2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useToast } from '@/components/providers/ToastProvider'
import type { BarChartData } from '@/components/charts/VotacionBarChart'
import { ModalRegistroAsistencia } from '@/components/ModalRegistroAsistencia'
import { buildPublicVotarUrl } from '@/lib/publicVotarUrl'
import { POLL_MS_FLAGS, POLL_MS_HEAVY, shouldSkipFocusRefresh } from '@/lib/votacion-live'
import { AdminThemeToggle } from '@/components/AdminThemeToggle'
import { cn } from '@/lib/utils'

const QRCodeSVG = dynamic(() => import('qrcode.react').then((m) => ({ default: m.QRCodeSVG })), {
  ssr: false,
  loading: () => (
    <div className="w-[180px] h-[180px] bg-gray-200 dark:bg-gray-700 animate-pulse rounded-xl" />
  ),
})

const VotacionBarChart = dynamic(() => import('@/components/charts/VotacionBarChart'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-gray-800/40 animate-pulse rounded-xl" />,
})

interface Asamblea {
  id: string
  nombre: string
  codigo_acceso: string
  estado: string
  organization_id?: string
  is_demo?: boolean
  sandbox_usar_unidades_reales?: boolean
  verificacion_asistencia_activa?: boolean
  participacion_timer_end_at?: string | null
  participacion_timer_default_minutes?: number | null
  participacion_timer_enabled?: boolean | null
}

function formatMMSS(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds))
  const mm = Math.floor(s / 60)
  const ss = s % 60
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

interface Asistente {
  id: string
  email_propietario: string
  nombre_propietario: string
  hora_llegada: string
  torre: string
  numero: string
  coeficiente: number
}

interface UnidadFila {
  id: string
  torre: string
  numero: string
  nombre_propietario: string
  email_propietario: string
  coeficiente: number
  es_poder?: boolean
}

interface QuorumData {
  total_unidades: number
  unidades_votantes: number
  unidades_pendientes: number
  porcentaje_participacion_nominal: number
  porcentaje_participacion_coeficiente: number
  quorum_alcanzado: boolean
}

interface PreguntaAvance {
  id: string
  texto_pregunta: string
  total_votos: number
  total_coeficiente: number
  coeficiente_total_conjunto?: number
  /** % del conjunto (mismo criterio que en detalle de asamblea / votar). */
  porcentaje_participacion: number
  tipo_votacion: string
  umbral_aprobacion?: number | null
}

interface ResultadoOpcion {
  opcion_id: string
  opcion_texto: string
  color: string
  votos_cantidad: number
  votos_coeficiente: number
  porcentaje_coeficiente_total: number
  porcentaje_nominal_total?: number
}

interface PreguntaConResultados {
  id: string
  texto_pregunta: string
  tipo_votacion?: string
  umbral_aprobacion: number | null
  resultados: ResultadoOpcion[]
  estado?: string
}

/** Totales solo de esta pregunta (el quórum global de la asamblea cuenta votos en cualquier pregunta). */
function ResumenLineaAvanceGrafica({
  av,
  totalUnidadesConjunto,
  tipoV,
  size,
  tone = 'default',
}: {
  av: PreguntaAvance
  totalUnidadesConjunto: number | null | undefined
  tipoV: 'coeficiente' | 'nominal'
  size: 'sm' | 'md'
  /** Mayor contraste sobre fondo oscuro (modal vista grande / proyector). */
  tone?: 'default' | 'proyectorModal'
}) {
  const pend = Math.max(0, 100 - av.porcentaje_participacion)
  const tu = totalUnidadesConjunto
  const sinVotar = tu != null && tu >= 0 ? Math.max(0, tu - av.total_votos) : null
  const hi = tone === 'proyectorModal'
  const cls =
    size === 'md'
      ? hi
        ? 'text-sm text-slate-200 leading-snug'
        : 'text-sm text-slate-600 dark:text-slate-400 leading-snug'
      : hi
        ? 'text-xs text-slate-200 mt-1 leading-snug'
        : 'text-xs text-slate-600 dark:text-slate-400 mt-1 leading-snug'
  const numCls = hi
    ? 'font-bold tabular-nums text-slate-100'
    : 'font-bold tabular-nums text-slate-800 dark:text-slate-300'
  const denCls = hi ? 'tabular-nums text-slate-100' : 'tabular-nums text-slate-800 dark:text-slate-300'
  return (
    <p className={cls}>
      {tu != null ? (
        <>
          <span className={numCls}>{av.total_votos}</span>/<span className={denCls}>{tu}</span> en esta
          pregunta
          {sinVotar != null && sinVotar > 0 && (
            <>
              {' '}
              ·{' '}
              <span className={hi ? 'font-bold tabular-nums text-amber-200' : 'font-bold tabular-nums'}>
                {sinVotar}
              </span>{' '}
              sin votar
            </>
          )}
          {sinVotar === 0 && tu > 0 && ' · todas las unidades votaron'}
        </>
      ) : (
        <>
          <span className={numCls}>{av.total_votos}</span> {av.total_votos === 1 ? 'unidad' : 'unidades'} en
          esta pregunta
        </>
      )}
      {' · '}
      {tipoV === 'coeficiente' ? (
        <>
          {av.porcentaje_participacion.toFixed(2)}% coeficiente emitido · {pend.toFixed(2)}% pendiente (del
          conjunto)
        </>
      ) : (
        <>
          {av.porcentaje_participacion.toFixed(2)}% participación · {pend.toFixed(2)}% pendiente (del
          conjunto)
        </>
      )}
    </p>
  )
}

export default function AsambleaAccesoPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const searchParams = useSearchParams()
  const toast = useToast()
  const [asamblea, setAsamblea] = useState<Asamblea | null>(null)
  const [asistentes, setAsistentes] = useState<Asistente[]>([])
  const [yaVotaron, setYaVotaron] = useState<UnidadFila[]>([])
  const [faltantes, setFaltantes] = useState<UnidadFila[]>([])
  /** Cuando verificacion_asistencia_activa: listas para paneles "Ya verificaron" / "Faltan por verificar" */
  const [verificadosAsistencia, setVerificadosAsistencia] = useState<UnidadFila[]>([])
  const [faltanVerificar, setFaltanVerificar] = useState<UnidadFila[]>([])
  const [searchVerificados, setSearchVerificados] = useState('')
  const [searchFaltanVerificar, setSearchFaltanVerificar] = useState('')
  const [openVerificacion, setOpenVerificacion] = useState(false)
  const [openEnlace, setOpenEnlace] = useState(true)
  const [loading, setLoading] = useState(true)
  const [recargando, setRecargando] = useState(false)
  const [urlPublica, setUrlPublica] = useState('')
  const [quorum, setQuorum] = useState<QuorumData | null>(null)
  const [preguntasAvance, setPreguntasAvance] = useState<PreguntaAvance[]>([])
  const [preguntasConResultados, setPreguntasConResultados] = useState<PreguntaConResultados[]>([])
  const [searchSesion, setSearchSesion] = useState('')
  const [searchYaVotaron, setSearchYaVotaron] = useState('')
  const [searchFaltantes, setSearchFaltantes] = useState('')
  const [copiado, setCopiado] = useState(false)
  const [graficaMaximizada, setGraficaMaximizada] = useState(false)
  const [esMobile, setEsMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)')
    const fn = () => setEsMobile(mq.matches)
    fn()
    mq.addEventListener('change', fn)
    return () => mq.removeEventListener('change', fn)
  }, [])
  const [tokensDisponibles, setTokensDisponibles] = useState<number>(0)
  const [cobroAnual, setCobroAnual] = useState(false)
  const [totalUnidadesConjunto, setTotalUnidadesConjunto] = useState<number>(0)
  const [verificacionActiva, setVerificacionActiva] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [showModalAvisoReabrirQuorum, setShowModalAvisoReabrirQuorum] = useState(false)
  const [noVolverMostrarAvisoQuorum, setNoVolverMostrarAvisoQuorum] = useState(false)
  const [mostrarCronometroConfig, setMostrarCronometroConfig] = useState(true)

  // Cronómetro de intervención (indicador, no cierra preguntas)
  const TIMER_DEFAULT_MINUTES_FALLBACK = 5
  const participationTimerEnabled = asamblea?.participacion_timer_enabled ?? true
  const timerDefaultSecondsValue =
    (Number(asamblea?.participacion_timer_default_minutes ?? TIMER_DEFAULT_MINUTES_FALLBACK) ||
      TIMER_DEFAULT_MINUTES_FALLBACK) * 60
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(timerDefaultSecondsValue)
  const [timerStartDraftMinutes, setTimerStartDraftMinutes] = useState<number>(TIMER_DEFAULT_MINUTES_FALLBACK)
  const [timerStarting, setTimerStarting] = useState(false)
  interface VerificacionStats {
    total_verificados: number
    coeficiente_verificado: number
    porcentaje_verificado: number
    quorum_alcanzado: boolean
  }
  interface VerificacionDesglose {
    total_verificados: number
    porcentaje_total: number
    porcentaje_directo: number
    porcentaje_poder: number
    quorum_alcanzado: boolean
  }
  const [statsVerificacion, setStatsVerificacion] = useState<VerificacionStats | null>(null)
  const [statsDesglose, setStatsDesglose] = useState<VerificacionDesglose | null>(null)
  const [showSesionActivaPanel, setShowSesionActivaPanel] = useState(true)
  const pollingPesadoInFlightRef = useRef(false)
  const ultimaRecargaPesadaRef = useRef(0)

  // Enlace delegado
  const [showModalAsistencia, setShowModalAsistencia] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const saved = window.localStorage.getItem('acceso_show_sesion_activa')
    if (saved === '0') setShowSesionActivaPanel(false)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem('acceso_show_sesion_activa', showSesionActivaPanel ? '1' : '0')
  }, [showSesionActivaPanel])

  useEffect(() => {
    loadAsamblea()
    loadAsistentes()
    loadAvanceVotaciones()

    const intervalFlags = setInterval(() => {
      loadAsamblea()
    }, POLL_MS_FLAGS)

    const intervalHeavy = setInterval(async () => {
      if (pollingPesadoInFlightRef.current) return
      pollingPesadoInFlightRef.current = true
      try {
        await loadAsistentes(true)
        await loadAvanceVotaciones()
        ultimaRecargaPesadaRef.current = Date.now()
      } finally {
        pollingPesadoInFlightRef.current = false
      }
    }, POLL_MS_HEAVY)

    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        loadAsamblea()
        if (pollingPesadoInFlightRef.current) return
        if (shouldSkipFocusRefresh(ultimaRecargaPesadaRef.current, Date.now())) return
        pollingPesadoInFlightRef.current = true
        void (async () => {
          try {
            await loadAsistentes(true)
            await loadAvanceVotaciones()
            ultimaRecargaPesadaRef.current = Date.now()
          } finally {
            pollingPesadoInFlightRef.current = false
          }
        })()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearInterval(intervalFlags)
      clearInterval(intervalHeavy)
      document.removeEventListener('visibilitychange', onVisibility)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run on mount and when id changes; loaders are stable
  }, [params.id])

  const loadAsamblea = async () => {
    try {
      const selectedConjuntoId = localStorage.getItem('selectedConjuntoId')
      if (!selectedConjuntoId) {
        router.push('/dashboard')
        return
      }

      const { data, error } = await supabase
        .from('asambleas')
        .select(
          'id, nombre, codigo_acceso, estado, organization_id, is_demo, sandbox_usar_unidades_reales, verificacion_asistencia_activa, verificacion_pregunta_id, participacion_timer_end_at, participacion_timer_default_minutes, participacion_timer_enabled'
        )
        .eq('id', params.id)
        .eq('organization_id', selectedConjuntoId)
        .single()

      if (error) throw error
      setAsamblea(data)
      setVerificacionActiva(!!(data as any).verificacion_asistencia_activa)
      const { data: authData } = await supabase.auth.getUser()
      const currentUserId = authData.user?.id ?? null
      if (currentUserId && data.organization_id) {
        const { data: cfg } = await supabase
          .from('configuracion_asamblea')
          .select('mostrar_cronometro')
          .eq('user_id', currentUserId)
          .eq('organization_id', data.organization_id)
          .maybeSingle()
        setMostrarCronometroConfig(cfg?.mostrar_cronometro !== false)
      } else {
        setMostrarCronometroConfig(true)
      }
      setUrlPublica(buildPublicVotarUrl(data.codigo_acceso))
      if (data.organization_id) {
        const res = await fetch(
          `/api/dashboard/organization-status?organization_id=${encodeURIComponent(data.organization_id)}`,
          { credentials: 'include' }
        )
        if (res.ok) {
          const status = await res.json().catch(() => ({}))
          setTokensDisponibles(Math.max(0, Number(status.tokens_disponibles ?? 0)))
          setCobroAnual(!!status.plan)
          setTotalUnidadesConjunto(Math.max(0, Number(status.unidades_conjunto ?? 0)))
        }
      }
    } catch (error) {
      console.error('Error cargando asamblea:', error)
      router.push('/dashboard/asambleas')
    }
  }

  // ── Cronómetro de intervención (indicador en UI) ──────────────────────
  useEffect(() => {
    if (typeof window === 'undefined') return

    const tick = () => {
      const endIso = asamblea?.participacion_timer_end_at ?? null
      const defaultMinutes =
        Number(asamblea?.participacion_timer_default_minutes ?? TIMER_DEFAULT_MINUTES_FALLBACK) ||
        TIMER_DEFAULT_MINUTES_FALLBACK
      const defaultSeconds = defaultMinutes * 60

      if (!participationTimerEnabled) {
        // Cronómetro deshabilitado: no debe contar.
        setTimerSecondsLeft(defaultSeconds)
        return
      }

      if (!endIso) {
        setTimerSecondsLeft(defaultSeconds)
        return
      }

      const endMs = Date.parse(endIso)
      if (!Number.isFinite(endMs) || endMs <= Date.now()) {
        setTimerSecondsLeft(defaultSeconds)
        return
      }

      const remaining = Math.floor((endMs - Date.now()) / 1000)
      if (!Number.isFinite(remaining) || remaining <= 0) {
        setTimerSecondsLeft(defaultSeconds)
        return
      }
      setTimerSecondsLeft(remaining)
    }

    tick()

    const endIso = asamblea?.participacion_timer_end_at ?? null
    const endMs = endIso ? Date.parse(endIso) : null
    if (participationTimerEnabled && endMs && Number.isFinite(endMs) && endMs > Date.now()) {
      const intervalId = window.setInterval(tick, 1000)
      return () => window.clearInterval(intervalId)
    }
    return
  }, [
    participationTimerEnabled,
    asamblea?.participacion_timer_end_at,
    asamblea?.participacion_timer_default_minutes,
  ])

  useEffect(() => {
    const dm =
      Number(asamblea?.participacion_timer_default_minutes ?? TIMER_DEFAULT_MINUTES_FALLBACK) ||
      TIMER_DEFAULT_MINUTES_FALLBACK
    setTimerStartDraftMinutes(dm)
  }, [asamblea?.participacion_timer_default_minutes])

  const iniciarCronometroAdmin = async () => {
    if (!asamblea) return
    const minutes = Math.floor(Number(timerStartDraftMinutes))
    if (!Number.isFinite(minutes) || minutes < 1) return

    setTimerStarting(true)
    try {
      const res = await fetch('/api/dashboard/participacion-timer/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asamblea_id: params.id, minutes }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'Error al iniciar cronómetro')

      // Actualización inmediata: el polling de `loadAsamblea` refresca en segundos.
      if (data.participacion_timer_end_at) {
        setAsamblea((prev) =>
          prev ? { ...prev, participacion_timer_end_at: data.participacion_timer_end_at } : prev
        )
      }
    } catch (e: any) {
      toast.error(e?.message || 'Error al iniciar cronómetro')
    } finally {
      setTimerStarting(false)
    }
  }

  const loadAsistentes = async (isPolling = false) => {
    if (!isPolling) setLoading(true)
    else setRecargando(true)

    try {
      const cincoMinAtras = new Date(Date.now() - 5 * 60 * 1000).toISOString()
      const baseQuery = () =>
        supabase
          .from('quorum_asamblea')
          .select(
            `
            id, email_propietario, hora_llegada,
            unidades ( torre, numero, coeficiente, nombre_propietario )
          `
          )
          .eq('asamblea_id', params.id)
          .eq('presente_virtual', true)
          .order('hora_llegada', { ascending: false })

      let result = await baseQuery().gte('ultima_actividad', cincoMinAtras)
      if (result.error) result = await baseQuery()
      const { data, error } = result
      if (error) throw error

      const formatted: Asistente[] = (data || []).map((item: any) => ({
        id: item.id,
        email_propietario: item.email_propietario,
        nombre_propietario: item.unidades?.nombre_propietario || 'S/N',
        hora_llegada: item.hora_llegada,
        torre: item.unidades?.torre || 'S/T',
        numero: item.unidades?.numero || 'S/N',
        coeficiente: item.unidades?.coeficiente || 0,
      }))
      setAsistentes(formatted)
    } catch (error) {
      console.error('Error cargando asistentes:', error)
    } finally {
      setLoading(false)
      setRecargando(false)
    }
  }

  const [quorumVivo, setQuorumVivo] = useState<{ pct: number; unidades: number; hay: boolean } | null>(null)

  const loadAvanceVotaciones = async () => {
    void fetch('/api/dashboard/quorum-presencia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asamblea_id: params.id, force_recalculate: true }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.quorum)
          setQuorumVivo({
            pct: Number(j.quorum.quorumPercentage) || 0,
            unidades: Number(j.quorum.participantesActivos) || 0,
            hay: !!j.quorum.quorumMet,
          })
      })
      .catch(() => {})
    try {
      // Refrescar asamblea para no depender del closure (interval/refrescar usan datos actuales)
      const { data: asambleaFresh } = await supabase
        .from('asambleas')
        .select('organization_id, verificacion_asistencia_activa, is_demo, sandbox_usar_unidades_reales')
        .eq('id', params.id)
        .single()

      const orgId = asambleaFresh?.organization_id ?? asamblea?.organization_id
      if (!orgId) return

      const { data: rpcData, error: rpcError } = await supabase.rpc('calcular_quorum_asamblea', {
        p_asamblea_id: params.id,
      })

      // No borrar el quórum si el RPC falla o viene vacío en un poll (evita parpadeo cada 10 s).
      if (!rpcError && rpcData?.length) {
        const q = rpcData[0] as QuorumData
        setQuorum({
          total_unidades: q.total_unidades ?? 0,
          unidades_votantes: q.unidades_votantes ?? 0,
          unidades_pendientes: q.unidades_pendientes ?? 0,
          porcentaje_participacion_nominal: q.porcentaje_participacion_nominal ?? 0,
          porcentaje_participacion_coeficiente: q.porcentaje_participacion_coeficiente ?? 0,
          quorum_alcanzado: q.quorum_alcanzado ?? false,
        })
      }

      // En Acceso solo se muestran preguntas ABIERTAS en la gráfica (las cerradas no se votan ni se ven aquí)
      const { data: preguntasData } = await supabase
        .from('preguntas')
        .select('id, texto_pregunta, umbral_aprobacion, tipo_votacion, estado')
        .eq('asamblea_id', params.id)
        .eq('estado', 'abierta')
        .eq('is_archived', false)
        .order('created_at', { ascending: true })

      const avances: PreguntaAvance[] = []
      const conResultados: PreguntaConResultados[] = []

      for (const p of preguntasData || []) {
        const { data: statsData } = await supabase.rpc('calcular_estadisticas_pregunta', {
          p_pregunta_id: p.id,
        })
        const s = statsData?.[0] as any
        const tipoVotRpc = (s?.tipo_votacion ?? 'coeficiente') as string
        const totalCoef = Number(s?.total_coeficiente) || 0
        const coefConjunto =
          s?.coeficiente_total_conjunto != null ? Number(s.coeficiente_total_conjunto) : undefined
        const ppRaw = Number(s?.porcentaje_participacion)
        const porcentajeParticipacion = Number.isFinite(ppRaw)
          ? ppRaw
          : coefConjunto && coefConjunto > 0
            ? (totalCoef / coefConjunto) * 100
            : 0
        avances.push({
          id: p.id,
          texto_pregunta: p.texto_pregunta,
          total_votos: Number(s?.total_votos) || 0,
          total_coeficiente: totalCoef,
          coeficiente_total_conjunto: coefConjunto,
          porcentaje_participacion: porcentajeParticipacion,
          tipo_votacion: tipoVotRpc,
          umbral_aprobacion: p.umbral_aprobacion ?? null,
        })

        let resultados: ResultadoOpcion[] = []
        if (s?.resultados) {
          const raw = typeof s.resultados === 'string' ? JSON.parse(s.resultados || '[]') : s.resultados
          resultados = (Array.isArray(raw) ? raw : []).map((r: any) => ({
            opcion_id: r.opcion_id,
            opcion_texto: r.opcion_texto || r.texto_opcion || 'Opción',
            color: r.color || '#6366f1',
            votos_cantidad: Number(r.votos_cantidad) || 0,
            votos_coeficiente: Number(r.votos_coeficiente) || 0,
            porcentaje_coeficiente_total: Number(r.porcentaje_coeficiente_total) || 0,
            porcentaje_nominal_total: Number(r.porcentaje_nominal_total ?? 0) || 0,
          }))
        }
        const tipoVot = tipoVotRpc || (p as { tipo_votacion?: string }).tipo_votacion || 'coeficiente'
        conResultados.push({
          id: p.id,
          texto_pregunta: p.texto_pregunta,
          tipo_votacion: tipoVot,
          umbral_aprobacion: p.umbral_aprobacion ?? null,
          resultados,
          estado: (p as { estado?: string }).estado,
        })
      }
      setPreguntasAvance(avances)
      setPreguntasConResultados(conResultados)

      // Tarjeta "Asistencia verificada": solo GENERAL (pregunta_id null).
      const verifActiva = !!asambleaFresh?.verificacion_asistencia_activa
      if (verifActiva) {
        const { data: verData } = await supabase.rpc('calcular_verificacion_quorum', {
          p_asamblea_id: params.id,
          p_pregunta_id: null,
          p_solo_sesion_actual: true,
        })
        if (verData?.length) {
          const v = verData[0] as VerificacionStats
          setStatsVerificacion({
            total_verificados: Number(v.total_verificados) || 0,
            coeficiente_verificado: Number(v.coeficiente_verificado) || 0,
            porcentaje_verificado: Number(v.porcentaje_verificado) || 0,
            quorum_alcanzado: !!v.quorum_alcanzado,
          })
        } else {
          const { data: sesionesData } = await supabase
            .from('verificacion_asamblea_sesiones')
            .select('total_verificados, coeficiente_verificado, porcentaje_verificado, quorum_alcanzado')
            .eq('asamblea_id', params.id)
            .is('pregunta_id', null)
            .not('cierre_at', 'is', null)
            .order('cierre_at', { ascending: false })
            .limit(1)
          if (sesionesData?.length) {
            const s = sesionesData[0] as VerificacionStats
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
      } else {
        const { data: sesionesData } = await supabase
          .from('verificacion_asamblea_sesiones')
          .select('total_verificados, coeficiente_verificado, porcentaje_verificado, quorum_alcanzado')
          .eq('asamblea_id', params.id)
          .is('pregunta_id', null)
          .not('cierre_at', 'is', null)
          .order('cierre_at', { ascending: false })
          .limit(1)
        if (sesionesData?.length) {
          const s = sesionesData[0] as VerificacionStats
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

      try {
        // Desglose para el panel "Ya verificaron": siempre sesión general
        const { data: desgloseData } = await supabase.rpc('calcular_verificacion_quorum_desglose', {
          p_asamblea_id: params.id,
          p_pregunta_id: null,
          p_solo_sesion_actual: verifActiva,
        })
        if (desgloseData?.length && desgloseData[0]) {
          const d = desgloseData[0] as {
            total_verificados?: number
            porcentaje_total?: number
            porcentaje_directo?: number
            porcentaje_poder?: number
            quorum_alcanzado?: boolean
          }
          setStatsDesglose({
            total_verificados: Number(d.total_verificados) || 0,
            porcentaje_total: Number(d.porcentaje_total) ?? 0,
            porcentaje_directo: Number(d.porcentaje_directo) ?? 0,
            porcentaje_poder: Number(d.porcentaje_poder) ?? 0,
            quorum_alcanzado: !!d.quorum_alcanzado,
          })
        } else {
          setStatsDesglose(null)
        }
      } catch {
        setStatsDesglose(null)
      }

      const { data: votosData } = await supabase
        .from('votos')
        .select('unidad_id, es_poder')
        .in(
          'pregunta_id',
          (preguntasData || []).map((x) => x.id)
        )

      const unidadIdsVotaron = Array.from(
        new Set((votosData || []).map((v: any) => v.unidad_id).filter(Boolean))
      )
      const esPoderPorUnidadVoto = new Map<string, boolean>()
      ;(votosData || []).forEach((v: any) => {
        if (v.unidad_id && v.es_poder === true) esPoderPorUnidadVoto.set(v.unidad_id, true)
      })

      if (unidadIdsVotaron.length > 0) {
        const { data: unidadesVotaron } = await supabase
          .from('unidades')
          .select('id, torre, numero, nombre_propietario, email_propietario, coeficiente')
          .in('id', unidadIdsVotaron)
        setYaVotaron(
          (unidadesVotaron || []).map((u: any) => ({
            id: u.id,
            torre: u.torre || 'S/T',
            numero: u.numero || 'S/N',
            nombre_propietario: u.nombre_propietario || 'S/N',
            email_propietario: u.email_propietario || '',
            coeficiente: Number(u.coeficiente) || 0,
            es_poder: esPoderPorUnidadVoto.get(u.id) ?? false,
          }))
        )
      } else setYaVotaron([])

      const soloUnidadesDemo =
        asambleaFresh?.is_demo === true && !(asambleaFresh?.sandbox_usar_unidades_reales === true)
      let queryUnidades = supabase
        .from('unidades')
        .select('id, torre, numero, nombre_propietario, email_propietario, coeficiente')
        .eq('organization_id', orgId)
      queryUnidades = soloUnidadesDemo
        ? queryUnidades.eq('is_demo', true)
        : queryUnidades.or('is_demo.eq.false,is_demo.is.null')
      const { data: todasUnidades } = await queryUnidades

      const idsVotaronSet = new Set(unidadIdsVotaron)
      const faltantesList = (todasUnidades || [])
        .filter((u: any) => !idsVotaronSet.has(u.id))
        .map((u: any) => ({
          id: u.id,
          torre: u.torre || 'S/T',
          numero: u.numero || 'S/N',
          nombre_propietario: u.nombre_propietario || 'S/N',
          email_propietario: u.email_propietario || '',
          coeficiente: Number(u.coeficiente) || 0,
        }))
      setFaltantes(faltantesList)

      // Si la verificación de quórum está activa, cargar paneles "Ya verificaron" / "Faltan por verificar" (solo sesión actual, con es_poder)
      if (asambleaFresh?.verificacion_asistencia_activa && orgId) {
        const esPoderVerificados = new Map<string, boolean>()
        const { data: idsSesion, error: rpcError } = await supabase.rpc(
          'unidad_ids_verificados_sesion_actual',
          {
            p_asamblea_id: params.id,
            p_pregunta_id: null,
          }
        )
        const idsVerificados = new Set<string>()
        if (!rpcError && idsSesion?.length !== undefined) {
          ;(idsSesion as { unidad_id: string; es_poder?: boolean }[]).forEach((r) => {
            if (r.unidad_id) {
              idsVerificados.add(r.unidad_id)
              if (r.es_poder === true) esPoderVerificados.set(r.unidad_id, true)
            }
          })
        }
        const soloDemo =
          asambleaFresh?.is_demo === true && !(asambleaFresh?.sandbox_usar_unidades_reales === true)
        let qUnidades = supabase
          .from('unidades')
          .select('id, torre, numero, nombre_propietario, email_propietario, coeficiente')
          .eq('organization_id', orgId)
        qUnidades = soloDemo
          ? qUnidades.eq('is_demo', true)
          : qUnidades.or('is_demo.eq.false,is_demo.is.null')
        const { data: todasUnidadesVerif } = await qUnidades
        const lista = (todasUnidadesVerif || []).map((u: any) => ({
          id: u.id,
          torre: u.torre || 'S/T',
          numero: u.numero || 'S/N',
          nombre_propietario: u.nombre_propietario || 'S/N',
          email_propietario: u.email_propietario || '',
          coeficiente: Number(u.coeficiente) || 0,
          es_poder: esPoderVerificados.get(u.id) ?? false,
        }))
        const verificados = lista.filter((u) => idsVerificados.has(u.id))
        const faltan = lista.filter((u) => !idsVerificados.has(u.id))
        setVerificadosAsistencia(verificados)
        setFaltanVerificar(faltan)
      } else {
        setVerificadosAsistencia([])
        setFaltanVerificar([])
        setStatsDesglose(null)
      }
    } catch (error) {
      console.error('Error cargando avance:', error)
    }
  }

  useEffect(() => {
    if (asamblea?.organization_id) loadAvanceVotaciones()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when org id is available for yaVotaron/faltantes
  }, [asamblea?.organization_id])

  const copiarEnlace = async () => {
    try {
      await navigator.clipboard.writeText(urlPublica)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      // ignore
    }
  }

  const AVISO_REABRIR_QUORUM_OMITIR_KEY = 'asambleas_quorum_reabrir_aviso_omitir'

  const toggleVerificacion = async () => {
    if (toggling) return
    setToggling(true)
    try {
      const nuevoValor = !verificacionActiva
      const res = await fetch('/api/dashboard/toggle-verificacion-asistencia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ asamblea_id: params.id, activar: nuevoValor }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error('No se pudo actualizar la verificación: ' + (body?.error || 'Error en el servidor'))
        return
      }
      const updatedRow = body as { verificacion_asistencia_activa?: boolean }
      setVerificacionActiva(updatedRow ? !!updatedRow.verificacion_asistencia_activa : nuevoValor)
      if (nuevoValor) {
        const { data: verData } = await supabase.rpc('calcular_verificacion_quorum', {
          p_asamblea_id: params.id,
          p_pregunta_id: null,
          p_solo_sesion_actual: true,
        })
        if (verData?.length) {
          const v = verData[0]
          setStatsVerificacion({
            total_verificados: Number(v.total_verificados) || 0,
            coeficiente_verificado: Number(v.coeficiente_verificado) || 0,
            porcentaje_verificado: Number(v.porcentaje_verificado) || 0,
            quorum_alcanzado: !!v.quorum_alcanzado,
          })
        } else {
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
          .eq('asamblea_id', params.id)
          .is('pregunta_id', null)
          .not('cierre_at', 'is', null)
          .order('cierre_at', { ascending: false })
          .limit(1)
        if (sesionesData?.length) {
          const s = sesionesData[0] as VerificacionStats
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
      if (!nuevoValor) {
        await loadAvanceVotaciones()
      }
    } finally {
      setToggling(false)
    }
  }

  const onActivarVerificacionClick = () => {
    if (verificacionActiva) {
      toggleVerificacion()
      return
    }
    if (
      typeof window !== 'undefined' &&
      window.localStorage.getItem(AVISO_REABRIR_QUORUM_OMITIR_KEY) === '1'
    ) {
      toggleVerificacion()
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
    toggleVerificacion()
  }

  // Si se entró con ?registrar=asistencia (enlace directo), abrir el modal y limpiar la URL
  useEffect(() => {
    if (!asamblea?.organization_id || searchParams.get('registrar') !== 'asistencia') return
    setShowModalAsistencia(true)
    router.replace(`/dashboard/asambleas/${params.id}/acceso`, { scroll: false })
  }, [asamblea?.organization_id, searchParams, params.id, router])

  const filtro = (texto: string, query: string) => {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return texto.toLowerCase().includes(q)
  }

  /** Búsqueda tipo poderes: torre+apto (ej. "10 301", "10-301", "10301"), propietario o email */
  const matchUnidadAsistencia = (
    u: { torre?: string; numero?: string; nombre_propietario?: string; email_propietario?: string },
    search: string
  ) => {
    if (!search.trim()) return true
    const q = search.toLowerCase().replace(/[\s\-]/g, '')
    const torre = String(u.torre ?? '').toLowerCase()
    const numero = String(u.numero ?? '').toLowerCase()
    const torreNumero = torre + numero
    const nom = String(u.nombre_propietario ?? '').toLowerCase()
    const em = String(u.email_propietario ?? '').toLowerCase()
    return (
      numero.includes(q) ||
      torre.includes(q) ||
      torreNumero.includes(q) ||
      nom.includes(search.toLowerCase()) ||
      em.includes(search.toLowerCase())
    )
  }

  const asistentesFiltrados = useMemo(() => {
    if (!searchSesion.trim()) return asistentes
    return asistentes.filter(
      (a) =>
        filtro(`${a.torre} ${a.numero}`, searchSesion) ||
        filtro(a.nombre_propietario, searchSesion) ||
        filtro(a.email_propietario, searchSesion)
    )
  }, [asistentes, searchSesion])

  const yaVotaronFiltrados = useMemo(() => {
    if (!searchYaVotaron.trim()) return yaVotaron
    return yaVotaron.filter(
      (u) =>
        filtro(`${u.torre} ${u.numero}`, searchYaVotaron) ||
        filtro(u.nombre_propietario, searchYaVotaron) ||
        filtro(u.email_propietario, searchYaVotaron)
    )
  }, [yaVotaron, searchYaVotaron])

  const yaVotaronIds = useMemo(() => new Set(yaVotaron.map((u) => u.id)), [yaVotaron])
  const pendientes = useMemo(
    () => asistentes.filter((a) => !yaVotaronIds.has(a.id)),
    [asistentes, yaVotaronIds]
  )
  // Pendientes (Faltantes): todas las unidades que no han votado (con o sin sesión), para localizar y alcanzar quórum
  const faltantesFiltrados = useMemo(() => {
    if (!searchFaltantes.trim()) return faltantes
    return faltantes.filter(
      (u) =>
        filtro(`${u.torre} ${u.numero}`, searchFaltantes) ||
        filtro(u.nombre_propietario, searchFaltantes) ||
        filtro(u.email_propietario, searchFaltantes)
    )
  }, [faltantes, searchFaltantes])

  const verificadosFiltrados = useMemo(() => {
    if (!searchVerificados.trim()) return verificadosAsistencia
    return verificadosAsistencia.filter((u) => matchUnidadAsistencia(u, searchVerificados))
  }, [verificadosAsistencia, searchVerificados])

  const faltanVerificarFiltrados = useMemo(() => {
    if (!searchFaltanVerificar.trim()) return faltanVerificar
    return faltanVerificar.filter((u) => matchUnidadAsistencia(u, searchFaltanVerificar))
  }, [faltanVerificar, searchFaltanVerificar])

  if (loading && !asamblea) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-[#0B0E14]">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600" />
          <p className="mt-4 text-gray-600 dark:text-gray-400">Cargando control de acceso...</p>
        </div>
      </div>
    )
  }

  const saldoInsuficiente =
    !cobroAnual && totalUnidadesConjunto > 0 && tokensDisponibles < totalUnidadesConjunto

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-[#0B0E14]">
      <header className="shadow-xs border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B0E14]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex min-w-0 flex-1 basis-64 items-center gap-3 sm:gap-4">
              <Link
                href={`/dashboard/asambleas/${params.id}`}
                className="-m-2 p-2 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
              >
                <ArrowLeft className="w-6 h-6" />
                <span className="sr-only">Volver</span>
              </Link>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
                  Control de Acceso y Votaciones
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">{asamblea?.nombre}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <AdminThemeToggle
                showLabel
                title="Mismo tema en todo el panel; modo oscuro suele verse mejor en proyección"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  setRecargando(true)
                  try {
                    await loadAvanceVotaciones()
                    await loadAsistentes(true)
                  } finally {
                    setRecargando(false)
                  }
                }}
                disabled={recargando}
                className="rounded-3xl border-gray-200 dark:border-[rgba(255,255,255,0.1)]"
              >
                <RefreshCw className={`w-4 h-4 mr-2 ${recargando ? 'animate-spin' : ''}`} />
                {recargando ? 'Actualizando…' : 'Actualizar'}
              </Button>
            </div>
          </div>

          {saldoInsuficiente && (
            <div className="mb-4 rounded-3xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 flex items-center gap-3">
              <span className="text-amber-800 dark:text-amber-400 font-semibold">
                Saldo insuficiente para procesar esta asamblea.
              </span>
              <span className="text-slate-700 dark:text-slate-300 text-sm">
                Billetera: {tokensDisponibles} tokens (créditos) · Se requieren {totalUnidadesConjunto} para
                esta operación.
              </span>
            </div>
          )}

          {/* 1. Enlace de votación — collapsable (abierto por defecto) */}
          <div className="w-full mb-3 rounded-3xl border border-slate-200 dark:border-white/10 overflow-hidden bg-white/95 dark:bg-slate-900/60">
            <button
              type="button"
              onClick={() => setOpenEnlace((v) => !v)}
              className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/5 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Link2 className="w-4 h-4 shrink-0 text-slate-400" />
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Enlace de votación
                </span>
                <span className="text-xs text-slate-500 truncate max-w-48 sm:max-w-xs" title={urlPublica}>
                  {urlPublica.replace(/^https?:\/\//, '').split('/')[0]}/…
                </span>
              </div>
              {openEnlace ? (
                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>
            {openEnlace && (
              <div className="px-4 pb-4 pt-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 border-t border-white/10">
                <label className="sr-only">Enlace de votación</label>
                <input
                  type="text"
                  readOnly
                  value={urlPublica}
                  className="flex-1 min-w-0 px-4 py-3 text-base bg-slate-50 dark:bg-white/5 border border-slate-300 dark:border-white/10 rounded-2xl text-slate-900 dark:text-slate-200 truncate font-sans"
                  aria-label="URL de votación"
                />
                <Button
                  onClick={copiarEnlace}
                  className="shrink-0 rounded-2xl font-semibold bg-indigo-600 text-white hover:bg-indigo-700 flex items-center justify-center gap-2 py-2.5 px-4"
                  title="Copiar enlace al portapapeles"
                >
                  <Copy className="w-4 h-4" /> {copiado ? '¡Copiado!' : 'Copiar Enlace'}
                </Button>
              </div>
            )}
          </div>

          {/* 2. Verificación de Quórum — collapsable */}
          <div
            className={cn(
              'w-full mb-3 rounded-3xl border overflow-hidden',
              verificacionActiva
                ? 'border-emerald-400/50 bg-emerald-50 dark:bg-emerald-950/30'
                : 'border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/60'
            )}
          >
            <button
              type="button"
              onClick={() => setOpenVerificacion((v) => !v)}
              className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-white/5 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <UserCheck
                  className="w-4 h-4 shrink-0"
                  style={{ color: verificacionActiva ? '#4ade80' : '#94a3b8' }}
                />
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Verificación manual de respaldo
                </span>
                {statsVerificacion && (
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800 dark:bg-slate-700 dark:text-slate-100">
                    {statsVerificacion.total_verificados} unidades
                  </span>
                )}
              </div>
              {openVerificacion ? (
                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>
            {openVerificacion && (
              <div className="px-4 pb-4 pt-0 space-y-2 border-t border-white/10">
                <p className="text-xs text-slate-400 pt-2">
                  {verificacionActiva
                    ? 'Activa — La confirmación manual queda disponible como respaldo. El quórum principal se actualiza automáticamente por presencia.'
                    : 'Inactiva — El quórum sigue funcionando automáticamente por presencia activa y coeficiente representado.'}
                </p>
                <div className="flex flex-col sm:flex-row gap-2 items-stretch">
                  <Button
                    type="button"
                    onClick={onActivarVerificacionClick}
                    disabled={toggling}
                    className={`rounded-2xl font-semibold text-sm py-2 px-4 w-full sm:w-auto justify-center ${verificacionActiva ? 'bg-green-600 hover:bg-green-700' : 'bg-indigo-600 hover:bg-indigo-700'} text-white`}
                  >
                    {toggling ? (
                      <span className="animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent inline-block" />
                    ) : (
                      <UserCheck className="w-4 h-4" />
                    )}
                    <span className="ml-1.5">{verificacionActiva ? 'Desactivar' : 'Activar'}</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setShowModalAsistencia(true)}
                    className="rounded-2xl font-semibold text-sm w-full sm:w-auto min-h-10 h-auto py-2 px-4 justify-center bg-slate-700 hover:bg-slate-600 text-white whitespace-normal text-center leading-snug"
                  >
                    <CheckCircle2 className="w-4 h-4 mr-1.5" /> Registrar respaldo manual
                  </Button>
                </div>
                {statsVerificacion && (
                  <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                    <span className="text-slate-400">Presencia confirmada (general):</span>
                    <span
                      className={`font-bold ${statsVerificacion.quorum_alcanzado ? 'text-green-400' : statsVerificacion.porcentaje_verificado >= 30 ? 'text-amber-400' : 'text-red-400'}`}
                    >
                      {statsVerificacion.porcentaje_verificado.toFixed(1)}%
                    </span>
                    <span className="text-slate-400">
                      ({statsVerificacion.total_verificados} un. · coef.{' '}
                      {statsVerificacion.coeficiente_verificado.toFixed(4)}%)
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cronómetro de intervención (indicador global) */}
          {mostrarCronometroConfig && participationTimerEnabled && (
            <div
              className={cn(
                'w-full mb-3 rounded-3xl border overflow-hidden',
                asamblea?.participacion_timer_end_at &&
                  Date.parse(asamblea.participacion_timer_end_at) > Date.now()
                  ? 'border-indigo-300/50 bg-indigo-50 dark:border-indigo-500/30 dark:bg-indigo-950/40'
                  : 'border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/60'
              )}
            >
              <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Clock className="w-5 h-5 text-indigo-300" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      Cronómetro de intervención
                    </p>
                    <p className="text-xs text-slate-400">
                      {asamblea?.participacion_timer_end_at &&
                      Date.parse(asamblea.participacion_timer_end_at) > Date.now()
                        ? 'Corriendo'
                        : 'Detenido'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <p className="font-mono text-xl sm:text-2xl font-bold text-indigo-700 dark:text-indigo-200 tabular-nums">
                    {formatMMSS(timerSecondsLeft)}
                  </p>
                </div>
              </div>

              <div className="px-4 pb-4 space-y-3">
                <div className="bg-white/5 border border-white/10 rounded-2xl p-3 max-w-md">
                  <label className="text-xs text-slate-700 dark:text-slate-300 block mb-2">
                    Iniciar (esta vez)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={timerStartDraftMinutes}
                      onChange={(e) => setTimerStartDraftMinutes(Number(e.target.value))}
                      className="w-20 rounded-xl border border-slate-300 dark:border-white/20 bg-white dark:bg-slate-900/30 text-slate-900 dark:text-slate-200 px-2 py-2"
                    />
                    <Button
                      type="button"
                      onClick={iniciarCronometroAdmin}
                      disabled={timerStarting}
                      className="rounded-xl bg-white hover:bg-slate-100 text-slate-800 font-semibold"
                    >
                      {timerStarting ? 'Iniciando…' : 'Activar'}
                    </Button>
                  </div>
                </div>

                <p className="text-xs text-slate-400">
                  No cierra preguntas ni afecta la votación. Solo sincroniza un indicador de tiempo para
                  intervenciones.
                </p>
              </div>
            </div>
          )}

          {quorumVivo && (
            <p className="mx-auto mt-4 max-w-4xl px-2 text-lg font-bold text-gray-900 dark:text-white sm:text-xl">
              Quórum:{' '}
              <span
                className={
                  quorumVivo.hay ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'
                }
              >
                {quorumVivo.pct.toFixed(1)}%
              </span>{' '}
              <span className="text-base font-medium text-gray-700 dark:text-gray-300">
                ({quorumVivo.unidades} unidades{quorumVivo.hay ? '' : ', falta superar el 50%'})
              </span>
            </p>
          )}

          {/* Pregunta por la que están votando — en grande debajo del enlace */}
          {preguntasConResultados.length > 0 && (
            <div className="max-w-4xl mx-auto mt-4 px-2">
              <p className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">
                Pregunta en votación
              </p>
              <p className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white leading-snug">
                {preguntasConResultados.length === 1
                  ? preguntasConResultados[0].texto_pregunta
                  : preguntasConResultados.map((p, i) => (
                      <span key={p.id}>
                        {i + 1}. {p.texto_pregunta}
                        {i < preguntasConResultados.length - 1 && ' · '}
                      </span>
                    ))}
              </p>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Columna izquierda: QR */}
          <div className="lg:col-span-1 space-y-6">
            <Card className="rounded-3xl border border-slate-200 dark:border-white/10 overflow-hidden bg-white/95 dark:bg-slate-900/60">
              <CardHeader className="bg-indigo-600 text-white py-4">
                <CardTitle className="text-lg flex items-center">
                  <QrCode className="w-5 h-5 mr-2" />
                  Código QR de Acceso
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 flex flex-col items-center">
                <div
                  className="bg-white p-4 rounded-3xl shadow-inner border border-gray-100 mb-4"
                  role="img"
                  aria-label="Código QR de acceso a la votación"
                >
                  {urlPublica && (
                    <QRCodeSVG
                      value={urlPublica}
                      size={320}
                      level="M"
                      includeMargin
                      className="h-auto w-full max-w-80"
                    />
                  )}
                </div>
                <p className="text-sm text-gray-600 dark:text-gray-400 text-center mb-4">
                  Los asambleístas deben escanear este código para ingresar a la votación.
                </p>
                <p className="text-xl font-mono font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/30 py-2 px-4 rounded-3xl">
                  CÓDIGO: {asamblea?.codigo_acceso}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Paneles: con verificación de quórum activa → 2 paneles; si no → Pendientes, Ya votaron y Sesión activa (ocultable) */}
          <div className="lg:col-span-2">
            {verificacionActiva ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 h-[calc(100vh-12rem)] min-h-[480px]">
                {/* Ya verificaron asistencia */}
                <Card className="flex flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/60">
                  <CardHeader className="py-3 px-4 border-b border-[rgba(255,255,255,0.1)] shrink-0 bg-emerald-50 dark:bg-emerald-900/20">
                    <CardTitle className="text-sm flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200">
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                      Presencia confirmada
                      <span className="font-bold tabular-nums">({verificadosAsistencia.length})</span>
                    </CardTitle>
                    {statsDesglose && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1 font-medium">
                        Quórum {statsDesglose.porcentaje_total.toFixed(1)}%
                        {statsDesglose.porcentaje_directo > 0 &&
                          ` · ${statsDesglose.porcentaje_directo.toFixed(1)}% directos`}
                        {statsDesglose.porcentaje_poder > 0 &&
                          ` · ${statsDesglose.porcentaje_poder.toFixed(1)}% por poder`}
                        {statsDesglose.quorum_alcanzado && ' · ✓ Ley 675'}
                      </p>
                    )}
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Unidades con presencia confirmada en la sesión actual
                    </p>
                    <div className="relative mt-2">
                      <Search
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        placeholder="Buscar..."
                        aria-label="Buscar en ya verificaron"
                        value={searchVerificados}
                        onChange={(e) => setSearchVerificados(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800"
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
                    <div className="flex-1 overflow-y-auto overscroll-contain">
                      {verificadosFiltrados.length === 0 ? (
                        <div className="p-4 text-center text-sm text-gray-500">
                          Aún no hay confirmaciones de presencia en esta sesión.
                        </div>
                      ) : (
                        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                          {verificadosFiltrados.map((u) => (
                            <li
                              key={u.id}
                              className="px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800/50"
                            >
                              <div className="font-medium text-gray-900 dark:text-white">
                                {u.es_poder ? 'Poder · ' : ''}
                                {u.torre} - {u.numero}
                              </div>
                              <div className="text-gray-600 dark:text-gray-400 truncate">
                                {u.nombre_propietario}
                              </div>
                              <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                                {u.coeficiente.toFixed(2)}%
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Faltan por verificar */}
                <Card className="flex flex-col overflow-hidden rounded-3xl border border-amber-500/50 border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/60">
                  <CardHeader className="py-3 px-4 border-b border-[rgba(255,255,255,0.1)] shrink-0 bg-amber-50 dark:bg-amber-900/20">
                    <CardTitle className="text-sm flex items-center gap-1.5 text-amber-800 dark:text-amber-200">
                      <UserX className="w-4 h-4" />
                      Pendientes de confirmar
                      <span className="font-bold tabular-nums">({faltanVerificar.length})</span>
                    </CardTitle>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Unidades pendientes de confirmación de presencia en esta sesión
                    </p>
                    <div className="relative mt-2">
                      <Search
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        placeholder="Buscar..."
                        aria-label="Buscar en faltan por verificar"
                        value={searchFaltanVerificar}
                        onChange={(e) => setSearchFaltanVerificar(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800"
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
                    <div className="flex-1 overflow-y-auto overscroll-contain">
                      {faltanVerificarFiltrados.length === 0 ? (
                        <div className="p-4 text-center text-sm text-gray-500 flex items-center gap-2 justify-center">
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                          {faltanVerificar.length === 0
                            ? 'Todas las unidades ya verificaron.'
                            : 'Ninguna unidad coincide con la búsqueda.'}
                        </div>
                      ) : (
                        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                          {faltanVerificarFiltrados.map((u) => (
                            <li
                              key={u.id}
                              className="px-4 py-2 text-sm hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                            >
                              <div className="font-medium text-gray-900 dark:text-white">
                                {u.torre} - {u.numero}
                              </div>
                              <div className="text-gray-600 dark:text-gray-400 truncate">
                                {u.nombre_propietario}
                              </div>
                              <div className="text-xs font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                                {u.coeficiente.toFixed(2)}%
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-h-[480px]">
                {/* Pendientes (Faltantes) */}
                <Card className="flex flex-col overflow-hidden rounded-3xl border border-amber-500/50 border-slate-200 dark:border-white/10 md:row-span-2 bg-white/95 dark:bg-slate-900/60">
                  <CardHeader className="py-3 px-4 border-b border-[rgba(255,255,255,0.1)] shrink-0 bg-amber-50 dark:bg-amber-900/20">
                    <CardTitle className="text-sm flex items-center gap-1.5 text-amber-800 dark:text-amber-200">
                      <UserX className="w-4 h-4" />
                      Pendientes (Faltantes)
                      <span className="font-bold tabular-nums">({faltantes.length})</span>
                    </CardTitle>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Unidades que aún no han votado — para localizar y alcanzar quórum
                    </p>
                    <div className="relative mt-2">
                      <Search
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        placeholder="Buscar..."
                        aria-label="Buscar en pendientes"
                        value={searchFaltantes}
                        onChange={(e) => setSearchFaltantes(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800"
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
                    <div className="flex-1 overflow-y-auto overscroll-contain max-h-[60vh]">
                      {faltantesFiltrados.length === 0 ? (
                        <div className="p-4 text-center text-sm text-gray-500 flex items-center gap-2 justify-center">
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                          {faltantes.length === 0
                            ? 'Todas las unidades ya votaron.'
                            : 'Ninguna unidad coincide con la búsqueda.'}
                        </div>
                      ) : (
                        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                          {faltantesFiltrados.map((u) => (
                            <li
                              key={u.id}
                              className="px-4 py-2 text-sm hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                            >
                              <div className="font-medium text-gray-900 dark:text-white">
                                {u.torre} - {u.numero}
                              </div>
                              <div className="text-gray-600 dark:text-gray-400 truncate">
                                {u.nombre_propietario}
                              </div>
                              <div className="text-xs font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                                {u.coeficiente.toFixed(2)}%
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Ya Votaron */}
                <Card className="flex flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/60">
                  <CardHeader className="py-3 px-4 border-b border-[rgba(255,255,255,0.1)] shrink-0">
                    <CardTitle className="text-sm flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                      <UserCheck className="w-4 h-4 text-emerald-500" />
                      Ya Votaron
                      <span className="font-bold tabular-nums">({yaVotaron.length})</span>
                    </CardTitle>
                    <p className="text-xs text-slate-400 mt-1">Tienen registro en votos</p>
                    <div className="relative mt-2">
                      <Search
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        placeholder="Buscar..."
                        aria-label="Buscar en ya votaron"
                        value={searchYaVotaron}
                        onChange={(e) => setSearchYaVotaron(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800"
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
                    <div className="flex-1 overflow-y-auto overscroll-contain max-h-[28vh]">
                      {yaVotaronFiltrados.length === 0 ? (
                        <div className="p-4 text-center text-sm text-gray-500">
                          Ninguna unidad ha votado aún.
                        </div>
                      ) : (
                        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                          {yaVotaronFiltrados.map((u) => (
                            <li
                              key={u.id}
                              className="px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800/50"
                            >
                              <div className="font-medium text-gray-900 dark:text-white">
                                {u.es_poder ? 'Poder · ' : ''}
                                {u.torre} - {u.numero}
                              </div>
                              <div className="text-gray-600 dark:text-gray-400 truncate">
                                {u.nombre_propietario}
                              </div>
                              <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                                {u.coeficiente.toFixed(2)}%
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Sesión Activa: unidades con ping de quórum activo (ocultable) */}
                <Card className="flex flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-slate-900/60">
                  <CardHeader className="py-3 px-4 border-b border-[rgba(255,255,255,0.1)] shrink-0 bg-green-50 dark:bg-green-900/20">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-sm flex items-center gap-1.5">
                        <Radio className="w-4 h-4 text-green-600" />
                        Sesión Activa
                        <span className="font-bold tabular-nums">({asistentes.length})</span>
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-green-700 dark:text-green-400 bg-green-200 dark:bg-green-800/50 px-2 py-0.5 rounded-full">
                          EN VIVO
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowSesionActivaPanel((v) => !v)}
                          className="h-7 rounded-xl px-2 text-xs"
                          title={showSesionActivaPanel ? 'Ocultar sesión activa' : 'Mostrar sesión activa'}
                        >
                          {showSesionActivaPanel ? 'Ocultar' : 'Mostrar'}
                        </Button>
                      </div>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Conectados ahora</p>
                    {showSesionActivaPanel && (
                      <div className="relative mt-2">
                        <Search
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          placeholder="Buscar..."
                          aria-label="Buscar en sesión activa"
                          value={searchSesion}
                          onChange={(e) => setSearchSesion(e.target.value)}
                          className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800"
                        />
                      </div>
                    )}
                  </CardHeader>
                  {showSesionActivaPanel && (
                    <CardContent className="p-0 flex-1 min-h-0 flex flex-col">
                      <div className="flex-1 overflow-y-auto overscroll-contain max-h-[28vh]">
                        {asistentesFiltrados.length === 0 ? (
                          <div className="p-4 text-center text-sm text-gray-500">
                            <Clock className="w-8 h-8 mx-auto mb-2 opacity-40" />
                            Esperando el primer ingreso...
                          </div>
                        ) : (
                          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                            {asistentesFiltrados.map((a) => (
                              <li
                                key={a.id}
                                className="px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800/50"
                              >
                                <div className="font-medium text-gray-900 dark:text-white">
                                  {a.torre} - {a.numero}
                                </div>
                                <div className="text-gray-600 dark:text-gray-400 truncate">
                                  {a.nombre_propietario}
                                </div>
                                <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">
                                  {a.coeficiente.toFixed(2)}%
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </CardContent>
                  )}
                </Card>
              </div>
            )}
          </div>

          {/* Gráfica: ancho completo en fila inferior */}
          {preguntasConResultados.length > 0 && (
            <div className="w-full lg:col-span-3 mt-6">
              <Card className="w-full rounded-3xl border border-slate-200 dark:border-white/10 overflow-hidden bg-white/95 dark:bg-slate-900/60">
                <CardHeader className="flex flex-col items-start justify-between gap-3 border-b border-[rgba(255,255,255,0.1)] px-6 py-4 sm:flex-row sm:gap-4">
                  <div>
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Vote className="w-5 h-5 text-emerald-500" />
                      Avance de votaciones
                    </CardTitle>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                      Línea vertical = mayoría necesaria (umbral de cada pregunta). Los totales bajo cada
                      pregunta son solo de esa pregunta (unidades del conjunto:{' '}
                      {quorum?.total_unidades ?? '—'}). Actualización cada 10 s.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setGraficaMaximizada(true)}
                    className="shrink-0 rounded-3xl border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
                    title="Ver gráfica en grande (pop-up)"
                  >
                    <Maximize2 className="w-4 h-4 mr-1" />
                    Ver grande
                  </Button>
                </CardHeader>
                <CardContent className="p-6 space-y-8">
                  {preguntasConResultados.map((preg) => {
                    const av = preguntasAvance.find((a) => a.id === preg.id)
                    const pctRelevante = (r: ResultadoOpcion) =>
                      preg.tipo_votacion === 'nominal'
                        ? (r.porcentaje_nominal_total ?? 0)
                        : r.porcentaje_coeficiente_total
                    const maxLabelLen = esMobile ? 14 : 22
                    const data: BarChartData[] = preg.resultados.map((r) => {
                      const pct = pctRelevante(r)
                      const texto = r.opcion_texto || ''
                      return {
                        name: texto.length > maxLabelLen + 2 ? texto.slice(0, maxLabelLen) + '…' : texto,
                        fullName: texto,
                        porcentaje: Math.round(pct * 100) / 100,
                        votosCantidad: Number(r.votos_cantidad) || 0,
                        coeficienteSum: Number(r.votos_coeficiente) || 0,
                        color: r.color,
                        aprueba: preg.umbral_aprobacion != null && pct >= preg.umbral_aprobacion,
                      }
                    })
                    const umbral = preg.umbral_aprobacion ?? 51
                    const tipoV =
                      (preg.tipo_votacion ?? av?.tipo_votacion ?? 'coeficiente') === 'nominal'
                        ? 'nominal'
                        : 'coeficiente'
                    return (
                      <div key={preg.id} className="space-y-3 min-w-0">
                        <p className="text-base font-semibold text-slate-900 dark:text-slate-200 line-clamp-2">
                          {preg.texto_pregunta}
                        </p>
                        {av && (
                          <ResumenLineaAvanceGrafica
                            av={av}
                            totalUnidadesConjunto={quorum?.total_unidades}
                            tipoV={tipoV}
                            size="sm"
                          />
                        )}
                        <div className="w-full pt-2">
                          <div className="w-full">
                            <VotacionBarChart
                              data={data}
                              umbral={umbral}
                              tipoVotacion={preg.tipo_votacion ?? 'coeficiente'}
                              variant="panel"
                            />
                          </div>
                        </div>
                        {data.some((d) => d.aprueba) && (
                          <div className="flex flex-wrap gap-2">
                            {data
                              .filter((d) => d.aprueba)
                              .map((d, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center px-3 py-1.5 rounded-3xl text-sm font-bold text-emerald-200 bg-emerald-900/40 border border-emerald-600"
                                  style={{ boxShadow: '0 0 12px rgba(16, 185, 129, 0.4)' }}
                                >
                                  MAYORÍA ALCANZADA — {d.name}:{' '}
                                  {preg.tipo_votacion === 'nominal' ? (
                                    <>
                                      {d.porcentaje}% · {d.votosCantidad}{' '}
                                      {d.votosCantidad !== 1 ? 'unidades' : 'unidad'}
                                    </>
                                  ) : (
                                    <>
                                      {d.porcentaje}% del conjunto · {d.votosCantidad}{' '}
                                      {d.votosCantidad !== 1 ? 'unidades' : 'unidad'}
                                    </>
                                  )}
                                </span>
                              ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </main>

      {/* Modal: gráfica de avance en grande (pop-up) */}
      {/* Modal: Aviso al reabrir quórum (activar verificación) */}
      <Dialog open={showModalAvisoReabrirQuorum} onOpenChange={setShowModalAvisoReabrirQuorum}>
        <DialogContent
          className="max-w-lg rounded-3xl border border-[rgba(255,255,255,0.15)]"
          style={{ backgroundColor: '#0B0E14' }}
          showCloseButton={false}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-indigo-300">
              <UserCheck className="w-5 h-5" />
              Al reabrir la verificación manual de respaldo
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Se abre una nueva sesión de respaldo manual. El quórum principal sigue recalculándose
              automáticamente por presencia activa.
            </DialogDescription>
            <div className="space-y-2 text-left text-sm text-slate-400 mt-2">
              <p>
                Al cerrar la verificación, el resultado quedará registrado en el acta como asistencia general
                de la asamblea (no se asocia a preguntas concretas).
              </p>
              <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-400 mt-3">
                <input
                  type="checkbox"
                  checked={noVolverMostrarAvisoQuorum}
                  onChange={(e) => setNoVolverMostrarAvisoQuorum(e.target.checked)}
                  className="rounded-sm border-slate-500 bg-slate-800"
                />
                No volver a mostrar este mensaje
              </label>
            </div>
          </DialogHeader>
          <div className="mt-4 flex flex-col-reverse sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={() => setShowModalAvisoReabrirQuorum(false)}
              className="w-full sm:flex-1 border-slate-600 text-slate-300"
            >
              Cancelar
            </Button>
            <Button
              onClick={confirmarAvisoReabrirQuorum}
              className="w-full sm:flex-1 bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              Entendido, activar respaldo manual
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={graficaMaximizada} onOpenChange={setGraficaMaximizada}>
        <DialogContent
          showCloseButton={false}
          className="max-w-6xl w-[95vw] max-h-[95vh] overflow-y-auto p-8 rounded-3xl border border-[rgba(255,255,255,0.1)]"
          style={{ backgroundColor: '#0B0E14' }}
        >
          <DialogHeader className="flex flex-row items-center justify-between gap-4 pr-10">
            <DialogTitle className="flex items-center gap-2 text-xl text-slate-100">
              <Vote className="w-6 h-6 text-emerald-500" />
              Avance de votaciones (vista grande)
            </DialogTitle>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setGraficaMaximizada(false)}
              className="absolute right-4 top-4 text-white hover:bg-white/10"
              aria-label="Cerrar"
            >
              <X className="w-5 h-5" />
            </Button>
          </DialogHeader>
          <div className="flex flex-col xl:flex-row xl:items-start gap-6 xl:gap-8 pt-4">
            <div className="order-2 xl:order-1 flex-1 min-w-0 space-y-10">
              {preguntasConResultados.map((preg) => {
                const av = preguntasAvance.find((a) => a.id === preg.id)
                const pctRelevante = (r: ResultadoOpcion) =>
                  preg.tipo_votacion === 'nominal'
                    ? (r.porcentaje_nominal_total ?? 0)
                    : r.porcentaje_coeficiente_total
                const data: BarChartData[] = preg.resultados.map((r) => {
                  const pct = pctRelevante(r)
                  return {
                    name: r.opcion_texto.length > 28 ? r.opcion_texto.slice(0, 26) + '…' : r.opcion_texto,
                    fullName: r.opcion_texto,
                    porcentaje: Math.round(pct * 100) / 100,
                    votosCantidad: Number(r.votos_cantidad) || 0,
                    coeficienteSum: Number(r.votos_coeficiente) || 0,
                    color: r.color,
                    aprueba: preg.umbral_aprobacion != null && pct >= preg.umbral_aprobacion,
                  }
                })
                const umbral = preg.umbral_aprobacion ?? 51
                const tipoVModal =
                  (preg.tipo_votacion ?? av?.tipo_votacion ?? 'coeficiente') === 'nominal'
                    ? 'nominal'
                    : 'coeficiente'
                return (
                  <div key={preg.id} className="space-y-4">
                    <p className="text-xl sm:text-2xl font-bold text-slate-100 leading-snug">
                      {preg.texto_pregunta}
                    </p>
                    {av && (
                      <ResumenLineaAvanceGrafica
                        av={av}
                        totalUnidadesConjunto={quorum?.total_unidades}
                        tipoV={tipoVModal}
                        size="md"
                        tone="proyectorModal"
                      />
                    )}
                    <div className="w-full pt-4">
                      <VotacionBarChart
                        data={data}
                        umbral={umbral}
                        tipoVotacion={preg.tipo_votacion ?? 'coeficiente'}
                        variant="proyector"
                      />
                    </div>
                    {data.some((d) => d.aprueba) && (
                      <div className="flex flex-wrap gap-2 mt-3">
                        {data
                          .filter((d) => d.aprueba)
                          .map((d, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center px-4 py-2 rounded-3xl text-base font-bold text-emerald-200 bg-emerald-900/40 border border-emerald-600"
                              style={{ boxShadow: '0 0 16px rgba(16, 185, 129, 0.5)' }}
                            >
                              MAYORÍA ALCANZADA — {d.fullName}:{' '}
                              {preg.tipo_votacion === 'nominal' ? (
                                <>
                                  {d.porcentaje}% · {d.votosCantidad}{' '}
                                  {d.votosCantidad !== 1 ? 'unidades' : 'unidad'}
                                </>
                              ) : (
                                <>
                                  {d.porcentaje}% del conjunto · {d.votosCantidad}{' '}
                                  {d.votosCantidad !== 1 ? 'unidades' : 'unidad'}
                                </>
                              )}
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <aside
              className="order-1 xl:order-2 w-full shrink-0 xl:w-[min(100%,300px)] xl:sticky xl:top-4 rounded-2xl border border-amber-500/45 bg-slate-900/80 flex flex-col overflow-hidden max-h-[min(42vh,380px)] xl:max-h-[min(calc(95vh-7rem),820px)]"
              aria-label="Unidades pendientes de votar"
            >
              <div className="py-3 px-4 border-b border-amber-500/25 shrink-0 bg-amber-950/35">
                <h3 className="text-sm font-semibold flex items-center gap-1.5 text-amber-100">
                  <UserX className="w-4 h-4 shrink-0" />
                  Pendientes (Faltantes)
                  <span className="font-bold tabular-nums">({faltantes.length})</span>
                </h3>
                <p className="text-xs text-slate-300 mt-1 leading-snug">
                  Unidades que aún no han votado en esta asamblea
                </p>
                <div className="relative mt-2">
                  <Search
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    placeholder="Buscar..."
                    aria-label="Buscar en pendientes (vista grande)"
                    value={searchFaltantes}
                    onChange={(e) => setSearchFaltantes(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 text-sm rounded-xl border border-slate-600 bg-slate-800 text-slate-100 placeholder:text-slate-500"
                  />
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                {faltantesFiltrados.length === 0 ? (
                  <div className="p-4 text-center text-sm text-slate-300 flex items-center gap-2 justify-center">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                    {faltantes.length === 0
                      ? 'Todas las unidades ya votaron.'
                      : 'Ninguna unidad coincide con la búsqueda.'}
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-700/80">
                    {faltantesFiltrados.map((u) => (
                      <li key={u.id} className="px-3 py-2 text-sm hover:bg-amber-950/25">
                        <div className="font-medium text-slate-100">
                          {u.torre} - {u.numero}
                        </div>
                        <div className="text-slate-300 truncate text-xs sm:text-sm">
                          {u.nombre_propietario}
                        </div>
                        <div className="text-xs font-mono text-amber-300/90 mt-0.5">
                          {u.coeficiente.toFixed(2)}%
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          </div>
        </DialogContent>
      </Dialog>

      <ModalRegistroAsistencia
        open={showModalAsistencia}
        onOpenChange={setShowModalAsistencia}
        asambleaId={params.id}
        onGuardado={loadAvanceVotaciones}
      />
    </div>
  )
}
