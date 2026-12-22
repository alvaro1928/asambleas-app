import { describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { getVerifiedSession } from './server-auth'

const cliente = (r: unknown) => ({ auth: { getUser: vi.fn().mockResolvedValue(r) } }) as never

describe('getVerifiedSession', () => {
  it('devuelve el usuario validado', async () => {
    expect(await getVerifiedSession(cliente({ data: { user: { id: 'u' } }, error: null }))).toEqual({
      user: { id: 'u' },
    })
  })
  it('rechaza un token inválido', async () => {
    expect(
      await getVerifiedSession(cliente({ data: { user: null }, error: new Error('bad_jwt') }))
    ).toBeNull()
  })
  it('ninguna ruta API confía en getSession()', () => {
    const api = join(process.cwd(), 'app/api')
    const inseguras = readdirSync(api, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('route.ts'))
      .filter((f) => readFileSync(join(api, f), 'utf8').includes('auth.getSession('))
    expect(inseguras).toEqual([])
  })
})
