'use client'

import { useEffect, useState } from 'react'
import { useToast } from '@/components/providers/ToastProvider'
import { supabase } from '@/lib/supabase'

interface OpcionCodigoVotoProps {
  asambleaId: string
  organizationId: string
  activo: boolean
  onCambio: (activo: boolean) => void
}

/** Casilla del administrador: pedir (o no) un código por correo antes de votar en esta asamblea. */
export function OpcionCodigoVoto({ asambleaId, organizationId, activo, onCambio }: OpcionCodigoVotoProps) {
  const toast = useToast()
  const [guardando, setGuardando] = useState(false)
  const [sinCorreo, setSinCorreo] = useState<number | null>(null)

  useEffect(() => {
    if (!activo) return
    let vigente = true
    void supabase
      .from('unidades')
      .select('email, email_propietario')
      .eq('organization_id', organizationId)
      .or('is_demo.is.null,is_demo.eq.false')
      .limit(5000)
      .then(({ data }) => {
        if (vigente && data)
          setSinCorreo(
            data.filter((u) => !(u.email?.trim() || u.email_propietario || '').includes('@')).length
          )
      })
    return () => {
      vigente = false
    }
  }, [activo, organizationId])

  const cambiar = async (nuevo: boolean) => {
    setGuardando(true)
    const { data, error } = await supabase
      .from('asambleas')
      .update({ requiere_codigo_voto: nuevo })
      .eq('id', asambleaId)
      .select('id')
    setGuardando(false)
    if (error || !data?.length) {
      toast.error('No se pudo guardar el cambio')
      return
    }
    onCambio(nuevo)
    toast.success(nuevo ? 'Se pedirá un código para votar' : 'Ya no se pedirá código para votar')
  }

  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50/80 p-3 dark:border-gray-600 dark:bg-gray-900/40">
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={activo}
          disabled={guardando}
          onChange={(e) => void cambiar(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-600"
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-gray-900 dark:text-white">
            Pedir código por correo para votar (opcional)
          </span>
          <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">
            Cada votante confirma su identidad una vez, con un código que llega a su correo registrado. Puedes
            cambiarlo en cualquier momento.
          </span>
        </span>
      </label>
      {activo && !!sinCorreo && (
        <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">
          {sinCorreo === 1 ? '1 unidad no tiene' : `${sinCorreo} unidades no tienen`} correo y no podrá
          {sinCorreo === 1 ? '' : 'n'} entrar por su cuenta. Agrega el correo en Unidades o registra su voto
          desde Acceso de asistente.
        </p>
      )}
    </div>
  )
}
