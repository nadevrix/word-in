// Mints a secret that opens one live session. The browser gets that, never the key.
import { SIGN_SPEAK, allowed, answer } from './_shared.js'

export async function onRequestPost(context) {
  const no = await allowed(context, 'session', 40, 250); if (no) return no
  const { hear } = await context.request.json().catch(() => ({})) // hear: also turn the other people's speech into text
  const r = await fetch(`${SIGN_SPEAK}/realtime/client_secrets`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${context.env.SIGN_SPEAK_API_KEY}`, 'Content-Type': 'application/json', 'Sign-Speak-Beta': 'slr-continuous, sign-activity-detection' },
    body: JSON.stringify({ session: { modalities: hear ? ['slr', 'asr'] : ['slr'], ...(hear && { asr: { model: 'asr.1' } }), slr: { model: 'iris.5.glance', fps: 30, continuous: true, eagerness: 'eager', sign_activity_detection: { enabled: true } } } }),
  })
  const j = await r.json().catch(() => ({})); if (!r.ok) return answer({ error: j.error?.message || `Sign-Speak answered ${r.status}` }, 502)
  return answer({ secret: j.client_secret.value, iceServers: j.ice_servers || [] })
}
