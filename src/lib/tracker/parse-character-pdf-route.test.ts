import { afterEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/tracker/parse-character-pdf/route'

vi.mock('@/lib/tracker/http', () => ({
  requireSession: async () => ({ session: { userId: 'u1' } })
}))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function postPdf(stopReason: string) {
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://api.anthropic.com')
  const extracted = { name: 'Test Character', level: 4, max_hp: 38 }
  const usage = { input_tokens: 1200, output_tokens: 300 }
  const fetch = vi.fn(async (_request: unknown, init: RequestInit) => {
    expect(init.body).toEqual(expect.any(String))
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'claude-sonnet-5-5',
      max_tokens: 12000,
      output_config: { effort: 'medium' },
      messages: [{
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0xLjQ=' } },
          { type: 'text' }
        ]
      }]
    })
    return Response.json({
      stop_reason: stopReason,
      content: [
        { type: 'thinking', thinking: '', signature: 'signature' },
        { type: 'text', text: JSON.stringify(extracted) }
      ],
      usage
    })
  })
  vi.stubGlobal('fetch', fetch)

  const form = new FormData()
  form.set('pdf', new File(['%PDF-1.4'], 'character.pdf', { type: 'application/pdf' }))
  const response = POST(new NextRequest('http://localhost/api/tracker/parse-character-pdf', {
    method: 'POST',
    body: form
  }))

  return { response, extracted, usage }
}

it('uses Sonnet 5.5 with native PDF input and reads the extraction after thinking blocks', async () => {
  const { response, extracted, usage } = postPdf('end_turn')
  const result = await response
  expect(result.status).toBe(200)
  await expect(result.json()).resolves.toEqual({ extracted, usage })
})

it.each(['max_tokens', 'refusal', 'model_context_window_exceeded'])(
  'rejects an incomplete extraction when Claude stops with %s',
  async (stopReason) => {
    const { response } = postPdf(stopReason)
    const result = await response
    expect(result.status).toBe(502)
    await expect(result.json()).resolves.toEqual({ error: expect.any(String) })
  }
)
