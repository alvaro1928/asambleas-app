'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useToast } from '@/components/providers/ToastProvider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { ActaDatos } from '@/lib/acta-datos'
import { supabase } from '@/lib/supabase'

interface Props {
  asambleaId: string
  datos: ActaDatos
  abierto: boolean
  onCerrar: () => void
  onGuardado: (datos: ActaDatos) => void
}

const claseCampo =
  'h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white'
const claseEtiqueta = 'mb-1 block text-sm font-medium text-gray-800 dark:text-gray-200'

export function DatosActaDialog({ asambleaId, datos, abierto, onCerrar, onGuardado }: Props) {
  const toast = useToast()
  const [form, setForm] = useState<ActaDatos>(datos)
  const [guardando, setGuardando] = useState(false)

  const cambiar = (campo: keyof ActaDatos, valor: string | boolean) =>
    setForm((f) => ({ ...f, [campo]: valor }))

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setGuardando(true)
    const { error } = await supabase.from('asambleas').update({ acta_datos: form }).eq('id', asambleaId)
    setGuardando(false)
    if (error) return toast.error('No se pudieron guardar los datos del acta')
    toast.success('Datos del acta guardados')
    onGuardado(form)
    onCerrar()
  }

  const campo = (nombre: keyof ActaDatos, etiqueta: string, tipo = 'text', ejemplo = '') => (
    <div>
      <label htmlFor={`acta-${nombre}`} className={claseEtiqueta}>
        {etiqueta}
      </label>
      <Input
        id={`acta-${nombre}`}
        type={tipo}
        placeholder={ejemplo}
        className="h-11"
        value={String(form[nombre] ?? '')}
        onChange={(e) => cambiar(nombre, e.target.value)}
      />
    </div>
  )

  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Datos del acta</DialogTitle>
        </DialogHeader>
        <form onSubmit={guardar} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="acta-tipo" className={claseEtiqueta}>
                Tipo de reunión
              </label>
              <select
                id="acta-tipo"
                className={claseCampo}
                value={form.tipo ?? ''}
                onChange={(e) => cambiar('tipo', e.target.value)}
              >
                <option value="">Elige una opción</option>
                <option value="ordinaria">Ordinaria</option>
                <option value="extraordinaria">Extraordinaria</option>
              </select>
            </div>
            <div>
              <label htmlFor="acta-modalidad" className={claseEtiqueta}>
                Modalidad
              </label>
              <select
                id="acta-modalidad"
                className={claseCampo}
                value={form.modalidad ?? ''}
                onChange={(e) => cambiar('modalidad', e.target.value)}
              >
                <option value="">Elige una opción</option>
                <option value="presencial">Presencial</option>
                <option value="virtual">Virtual</option>
                <option value="mixta">Mixta</option>
              </select>
            </div>
            {campo('convocatoria_forma', 'Cómo se convocó', 'text', 'Correo electrónico y cartelera')}
            {campo('convocatoria_fecha', 'Fecha de la convocatoria', 'date')}
            {campo('convocada_por', 'Quién convocó', 'text', 'La administración')}
            {campo('lugar', 'Lugar o plataforma', 'text', 'Salón comunal')}
            {campo('hora_inicio', 'Hora de inicio', 'time')}
            {campo('hora_fin', 'Hora de cierre', 'time')}
            {campo('presidente_nombre', 'Presidente de la asamblea')}
            {campo('presidente_documento', 'Documento del presidente')}
            {campo('secretario_nombre', 'Secretario de la asamblea')}
            {campo('secretario_documento', 'Documento del secretario')}
          </div>
          <label className="flex min-h-11 items-center gap-3 text-sm text-gray-900 dark:text-white">
            <input
              type="checkbox"
              className="h-5 w-5 rounded-sm"
              checked={!!form.segunda_convocatoria}
              onChange={(e) => cambiar('segunda_convocatoria', e.target.checked)}
            />
            Fue en segunda convocatoria
          </label>
          {campo('verificadores', 'Comisión verificadora del acta (si se nombró)')}
          <div>
            <label htmlFor="acta-desarrollo" className={claseEtiqueta}>
              Desarrollo de la reunión: intervenciones, proposiciones y constancias
            </label>
            <textarea
              id="acta-desarrollo"
              rows={6}
              value={form.desarrollo ?? ''}
              onChange={(e) => cambiar('desarrollo', e.target.value)}
              className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando}>
              {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
