import { SIGN_SPEAK, allowed, answer } from './_shared.js'

export async function onRequestPost(context) {
  const no = await allowed(context, 'speech', 400, 2500); if (no) return no
  const { text, voice } = await context.request.json().catch(() => ({}))
  if (typeof text !== 'string' || !text.trim() || text.length > 600) return answer({ error: 'Nothing to say, or too long.' }, 400)
  const r = await fetch(`${SIGN_SPEAK}/audio/speech`, {
    method: 'POST', headers: { Authorization: `Bearer ${context.env.SIGN_SPEAK_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'tts.1', input: text.trim(), voice: voice === 'default-male' ? 'default-male' : 'default-female' }),
  })
  if (!r.ok) { const j = await r.json().catch(() => ({})); return answer({ error: j.error?.message || `Sign-Speak answered ${r.status}` }, 502) }
  return new Response(r.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } })
}
