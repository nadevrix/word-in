// Call pages are not allowed to talk to other servers, so the extension does it for them. Only these four errands exist.
const HOME = __HOME__, SIGNAL = /^https:\/\/api\.sign-speak\.com\/v1\/realtime\/calls(\/[\w-]+)?$/
const base64 = (b) => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }
const code = async () => (await chrome.storage.local.get('kept')).kept?.code || ''
const ERRANDS = {
  async session({ hear }) { const r = await fetch(`${HOME}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Word-In-Code': await code() }, body: JSON.stringify({ hear }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j },
  async speech({ text, voice }) { const r = await fetch(`${HOME}/api/speech`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Word-In-Code': await code() }, body: JSON.stringify({ text, voice }) }); if (!r.ok) throw new Error((await r.json()).error); return base64(await r.arrayBuffer()) },
  async signal({ url, method, headers, body }) { if (!SIGNAL.test(url) || !/^(POST|PATCH|DELETE)$/.test(method)) throw new Error('Not allowed'); const r = await fetch(url, { method, headers, body }); return { status: r.status, location: r.headers.get('Location'), body: await r.text() } },
  async face({ n }) { return base64(await (await fetch(chrome.runtime.getURL(`face/${n | 0}.webp`))).arrayBuffer()) },
}
chrome.runtime.onMessage.addListener((m, from, reply) => { if (typeof m.errand !== 'string' || !Object.hasOwn(ERRANDS, m.errand)) return; ERRANDS[m.errand](m.data || {}).then((ok) => reply({ ok }), (e) => reply({ bad: e.message })); return true })
chrome.action.onClicked.addListener((tab) => chrome.tabs.sendMessage(tab.id, { show: true }, { frameId: 0 }).catch(() => {}))
