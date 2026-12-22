import { describe, expect, it } from 'vitest'
import { safeInternalPath } from './safe-redirect'

describe('safeInternalPath', () => {
  it('acepta rutas internas', () =>
    expect(safeInternalPath('/dashboard/asambleas?x=1')).toBe('/dashboard/asambleas?x=1'))
  it.each(['//malo.com', '/\\malo.com', 'https://malo.com', '/\t/malo.com', '', null])('rechaza %s', (p) =>
    expect(safeInternalPath(p)).toBe('/dashboard')
  )
})
