export const SIGN_SPEAK = 'https://api.sign-speak.com/v1'
export const answer = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Judges and testers come in with a code; each code and each visitor has a daily allowance, so nobody can use up the credit. */
export async function allowed({ request, env }, kind, most) {
  if (!env.SIGN_SPEAK_API_KEY) return answer({ error: 'The sign language service is not connected yet.' }, 503)
  const code = request.headers.get('X-Word-In-Code') || ''
  if (!env.ACCESS_CODE || code.trim().toLowerCase() !== env.ACCESS_CODE.toLowerCase()) return answer({ error: 'That code does not work.' }, 401)
  if (env.USES) {
    const day = new Date().toISOString().slice(0, 10), who = request.headers.get('CF-Connecting-IP') || 'local', key = `${kind}:${day}:${who}`
    const n = Number(await env.USES.get(key)) || 0; if (n >= most) return answer({ error: 'You have reached today\'s limit for this demo.' }, 429)
    await env.USES.put(key, String(n + 1), { expirationTtl: 172800 })
  }
  return null
}
