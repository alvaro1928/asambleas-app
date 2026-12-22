/**
 * Tests del webhook de pagos (modelo Billetera de Tokens por Gestor).
 * Verifica: validación de firma SHA256 (WEBHOOK_PAGOS_SECRET), idempotencia,
 * recarga de billetera del gestor y registro en pagos_log.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'crypto'

const TEST_SECRET = 'test-webhook-secret'
const TEST_USER_ID = '550e8400-e29b-41d4-a716-446655440000'
const TEST_TX_ID = 'wompi-tx-123'
const TEST_REFERENCE = `REF_${TEST_USER_ID}_1234567890`

function buildWompiChecksum(
  data: { transaction: { id: string; reference: string; status: string } },
  timestamp: number,
  secret: string
): string {
  const props = ['transaction.id', 'transaction.reference', 'transaction.status']
  const parts: (string | number)[] = []
  for (const path of props) {
    const keys = path.split('.')
    let current: unknown = data
    for (const key of keys) {
      if (current != null && typeof current === 'object') current = (current as Record<string, unknown>)[key]
    }
    if (current !== null && current !== undefined) parts.push(String(current))
  }
  parts.push(timestamp)
  const concatenated = parts.join('') + secret
  return createHash('sha256').update(concatenated, 'utf8').digest('hex')
}

function buildApprovedPayload(amountInCents: number) {
  const timestamp = 1700000000
  const data = {
    transaction: {
      id: TEST_TX_ID,
      reference: TEST_REFERENCE,
      status: 'APPROVED',
      amount_in_cents: amountInCents,
      currency: 'COP',
    },
  }
  const checksum = buildWompiChecksum(data, timestamp, TEST_SECRET)
  return {
    event: 'transaction.updated',
    data,
    signature: {
      properties: ['transaction.id', 'transaction.reference', 'transaction.status'],
      timestamp,
      checksum,
    },
    sent_at: new Date().toISOString(),
  }
}

/** Lecturas que hace el webhook antes de acreditar (precio, perfil y conjunto). */
const TABLAS: Record<string, unknown> = {
  configuracion_global: { precio_por_token_cop: 100 },
  profiles: [{ id: TEST_USER_ID, tokens_disponibles: 50, organization_id: 'org-123' }],
}

function consulta(data: unknown) {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'or', 'not', 'limit']) chain[m] = () => chain
  chain.maybeSingle = async () => ({
    data: Array.isArray(data) ? (data[0] ?? null) : (data ?? null),
    error: null,
  })
  chain.then = (resolve: (v: unknown) => void) => resolve({ data, error: null })
  return chain
}

const mockRpc = vi.fn()

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (tabla: string) => consulta(TABLAS[tabla] ?? null), rpc: mockRpc }),
}))

describe('POST /api/pagos/webhook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRpc.mockResolvedValue({ data: [{ acreditado: true, saldo: 51 }], error: null })
    process.env.WEBHOOK_PAGOS_SECRET = TEST_SECRET
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key'
  })

  it('rechaza petición sin WEBHOOK_PAGOS_SECRET', async () => {
    const orig = process.env.WEBHOOK_PAGOS_SECRET
    delete process.env.WEBHOOK_PAGOS_SECRET
    const { POST } = await import('@/app/api/pagos/webhook/route')
    const req = new Request('http://localhost/api/pagos/webhook', {
      method: 'POST',
      body: JSON.stringify(buildApprovedPayload(10000)),
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await POST(req as import('next/server').NextRequest)
    process.env.WEBHOOK_PAGOS_SECRET = orig
    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json.error).toMatch(/WEBHOOK_PAGOS_SECRET/)
  })

  it('rechaza firma inválida con 401', async () => {
    const { POST } = await import('@/app/api/pagos/webhook/route')
    const payload = buildApprovedPayload(10000)
    ;(payload.signature as { checksum: string }).checksum = 'invalid-checksum'
    const req = new Request('http://localhost/api/pagos/webhook', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await POST(req as import('next/server').NextRequest)
    expect(res.status).toBe(401)
    const json = await res.json()
    expect(json.error).toMatch(/Firma|integridad/i)
  })

  it('con firma válida y monto correcto: acredita en una sola operación', async () => {
    const { POST } = await import('@/app/api/pagos/webhook/route')
    const payload = buildApprovedPayload(10000)
    const req = new Request('http://localhost/api/pagos/webhook', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await POST(req as import('next/server').NextRequest)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.received).toBe(true)
    expect(json.user_id).toBe(TEST_USER_ID)
    expect(json.tokens_disponibles).toBe(51)
    expect(json.tokens_comprados).toBe(1)
    expect(mockRpc).toHaveBeenCalledWith('acreditar_pago_wompi', {
      p_transaction_id: TEST_TX_ID,
      p_user_id: TEST_USER_ID,
      p_monto: 10000,
      p_tokens: 1,
      p_organization_id: 'org-123',
    })
  })

  it('ignora evento que no es transaction.updated', async () => {
    const { POST } = await import('@/app/api/pagos/webhook/route')
    const payload = { ...buildApprovedPayload(10000), event: 'payment.created' }
    const req = new Request('http://localhost/api/pagos/webhook', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await POST(req as import('next/server').NextRequest)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.received).toBe(true)
    expect(json.event).toBe('payment.created')
  })

  const enviarAprobado = async () => {
    const { POST } = await import('@/app/api/pagos/webhook/route')
    const req = new Request('http://localhost/api/pagos/webhook', {
      method: 'POST',
      body: JSON.stringify(buildApprovedPayload(10000)),
      headers: { 'Content-Type': 'application/json' },
    })
    return POST(req as import('next/server').NextRequest)
  }

  it('idempotencia: un pago ya registrado responde already_processed', async () => {
    mockRpc.mockResolvedValue({ data: [{ acreditado: false, saldo: 51 }], error: null })
    const res = await enviarAprobado()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ skipped: 'already_processed', tokens_disponibles: 51 })
  })

  it('si la base de datos falla responde 500 para que Wompi reintente', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'connection refused' } })
    expect((await enviarAprobado()).status).toBe(500)
  })
})
