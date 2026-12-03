import { Router } from 'express'
import { store } from './store.js'

const router = Router()
const MODEL = '@cf/meta/llama-3.1-8b-instruct'

router.get('/status', (_req, res) => {
  res.json({ configured: Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN), provider: 'Cloudflare Workers AI' })
})

router.post('/generate-one', async (req, res) => {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!accountId || !token) return res.status(503).json({ error: 'AI is not configured yet. Add the Cloudflare AI credentials to the hosting service. No paid fallback is enabled.' })
  const { instruction, recipient } = req.body || {}
  const email = String(recipient?.email || '').trim().toLowerCase()
  const name = String(recipient?.name || '').trim().slice(0, 120)
  const business = String(recipient?.business || '').trim().slice(0, 160)
  const context = String(recipient?.context || '').trim().slice(0, 500)
  const task = String(instruction || '').trim().slice(0, 3000)
  if (!/^\\S+@\\S+\\.\\S+$/.test(email) || !task) return res.status(400).json({ error: 'A valid recipient email and campaign instruction are required.' })
  const contact = (await store.contacts()).find(item => String(item.email).toLowerCase() === email)
  if (!contact || contact.status !== 'Subscribed') return res.status(403).json({ error: 'This recipient is not recorded as subscribed. Only recipients with recorded permission can be generated.' })
  const prompt = [
    'Write one concise, natural, individually addressed business email.',
    'Return ONLY valid JSON with exactly two string fields: subject and body. No markdown fences.',
    'Use only facts explicitly supplied below. Never invent the recipient name, business details, relationship, previous contact, orders, results, or claims.',
    'If the recipient name is unknown, use a neutral greeting. Do not use the email address as a human name.',
    'Follow the instruction faithfully. Keep the message respectful, truthful, and low-pressure. Do not add false urgency.',
    'Campaign instruction:', task,
    'Recipient email:', email,
    'Recipient name (may be blank):', name,
    'Business (may be blank):', business,
    'Verified context supplied by the user (may be blank):', context
  ].join('\\n')
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'system', content: 'You write truthful, respectful business emails. Output JSON only.' }, { role: 'user', content: prompt }], max_tokens: 500 }),
      signal: AbortSignal.timeout(30000)
    })
    const data = await response.json()
    if (!response.ok || data.success === false) return res.status(response.status === 429 ? 429 : 502).json({ error: response.status === 429 ? 'The free AI usage limit has been reached. Wait for the quota to reset; no paid upgrade will be triggered.' : 'The AI provider could not complete this message. Try again later.' })
    const raw = String(data.result?.response || '').trim().replace(/^```(?:json)?\\s*/i, '').replace(/\\s*```$/, '')
    const parsed = JSON.parse(raw)
    const subject = String(parsed.subject || '').trim().slice(0, 180)
    const body = String(parsed.body || '').trim().slice(0, 6000)
    if (!subject || !body) throw new Error('AI returned an incomplete message')
    res.json({ subject, body, provider: 'Cloudflare Workers AI' })
  } catch (error) {
    res.status(502).json({ error: error.name === 'TimeoutError' ? 'AI request timed out. This message was not generated; you can retry it.' : 'AI returned an unreadable response. Retry this recipient; no email was sent.' })
  }
})

export default router
