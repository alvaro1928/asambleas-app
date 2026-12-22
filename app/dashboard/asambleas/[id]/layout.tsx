import type { Metadata } from 'next'
import { getAsambleaNombreForTitle } from '@/lib/asamblea-metadata'

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const nombre = await getAsambleaNombreForTitle(id)
  return {
    title: `Votación · ${nombre}`,
    description: `Panel de control de la asamblea "${nombre}". Quórum, preguntas de votación y gestión de poderes.`,
  }
}

export default function AsambleaLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
