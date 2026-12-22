import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Home from './page'

describe('Home (landing)', () => {
  it('muestra descripción SEO en el pie', () => {
    render(<Home />)
    expect(
      screen.getByText(/Votaciones y actas para propiedad horizontal en Colombia/i)
    ).toBeInTheDocument()
  })

  it('muestra el enlace Iniciar sesión', () => {
    render(<Home />)
    const links = screen.getAllByRole('link', { name: /iniciar sesión/i })
    expect(links.length).toBeGreaterThan(0)
    expect(links[0]).toHaveAttribute('href', '/login')
  })

  it('muestra las secciones principales', () => {
    render(<Home />)
    expect(screen.getByRole('heading', { name: /Gobernanza clara para su copropiedad/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /¿Listo para organizar su próxima asamblea?/i })).toBeInTheDocument()
    expect(screen.getAllByText(/blockchain/i).length).toBeGreaterThan(0)
  })

  it('muestra sello blockchain y mención gratuita', () => {
    render(<Home />)
    expect(screen.getAllByText(/Gratis/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/blockchain/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/OpenTimestamps/i).length).toBeGreaterThan(0)
  })
})
