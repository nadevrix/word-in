export const SIGN_SPEAK = 'https://api.sign-speak.com/v1'
export const answer = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

const today = () => new Date().toISOString().slice(0, 10)
/** Who is asking. An IPv6 home gets a whole block of addresses, so only its first half counts. */
const visitor = (r) => { const ip = r.headers.get('CF-Connecting-IP') || 'local'; if (!ip.includes(':')) return ip; const [a, b] = ip.split('::').map((x) => x.split(':').filter(Boolean)); return [...a, ...Array(b ? 8 - a.length - b.length : 0).fill('0'), ...(b || [])].slice(0, 4).join(':') }

/** Judges and testers come in with a code. Each visitor, and everybody together, has a daily allowance, so nobody can use up the credit. */
export async function allowed(context, kind, most, all) {
  const { request, env } = context
  if (!env.SIGN_SPEAK_API_KEY) return answer({ error: 'The sign language service is not connected yet.' }, 503)
  const who = visitor(request), tired = answer({ error: 'You have reached today\'s limit for this demo.' }, 429)
  const full = async (key, top) => {
    if (!env.USES) return false
    const n = Number(await env.USES.get(key).catch(() => 0)) || 0; if (n >= top) return true
    // The counter is a brake, not a bank: if it cannot be written, the person can still talk.
    const save = env.USES.put(key, String(n + 1), { expirationTtl: 172800 }).catch(() => {}); context.waitUntil ? context.waitUntil(save) : await save; return false
  }
  const code = request.headers.get('X-Word-In-Code') || ''
  if (!env.ACCESS_CODE || code.trim().toLowerCase() !== env.ACCESS_CODE.toLowerCase()) return (await full(`bad:${today()}:${who}`, 30)) ? tired : answer({ error: 'That code does not work.' }, 401)
  if (Number(await env.USES?.get(`bad:${today()}:${who}`).catch(() => 0)) >= 30) return tired
  if (await full(`${kind}:${today()}:${who}`, most) || (all && await full(`${kind}:${today()}:everybody`, all))) return tired
  return null
}
