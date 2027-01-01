// Between the page and the extension: shows the panel, keeps the settings, and carries errands while Word In is being used.
import { panel } from '../panel/panel.js'
const KEY = 'word-in', toPage = (m) => window.postMessage({ [KEY]: 'page', ...m }, location.origin === 'null' ? '*' : location.origin)
let draw, host, kept = {}, using = false, typed = 0 // only the panel can change these: the page cannot reach inside it
const open = async () => {
  if (host) return void (host.hidden = false)
  kept = (await chrome.storage.local.get('kept')).kept || {}; host = document.createElement('div'); host.id = 'word-in'; document.documentElement.append(host)
  for (const [name, file, weight] of [['Atkinson', 'atkinson', '200 800'], ['Bowlby', 'bowlby', '400']]) new FontFace(name, `url(${chrome.runtime.getURL(`art/${file}.woff2`)})`, { weight }).load().then((f) => document.fonts.add(f)).catch(() => {})
  draw = panel(host, { kept, art: chrome.runtime.getURL('art/'), hint: 'In the call, choose “Word In” as your microphone. If you prefer not to show your face, choose “Word In avatar” as your camera.',
    order(name, value) { if (name === 'on' || name === 'off') using = name === 'on'; if (name === 'type' || name === 'approve') typed = Date.now() + 20000; if (name === 'keep') { kept = value; chrome.storage.local.set({ kept }) } toPage({ order: name, value: name === 'keep' ? { name: value.name, check: value.check, voice: value.voice } : value }) } })
  toPage({ order: 'keep', value: { name: kept.name, check: kept.check, voice: kept.voice } }); toPage({ order: 'hello' })
}
addEventListener('message', async (e) => {
  const m = e.data; if (e.source !== window || m?.[KEY] !== 'bridge') return
  if (m.call) return open(); if (m.state) return draw?.(m.state)
  if (typeof m.errand === 'string' && host) { // only plain text: anything else could slip past the check below
    if (!using && (m.errand === 'session' || (m.errand === 'speech' && Date.now() > typed))) return toPage({ id: m.id, bad: 'Turn Word In on first.' }) // these two spend the person's minutes
    const r = await chrome.runtime.sendMessage({ errand: m.errand, data: m.data }).catch((x) => ({ bad: x.message })); toPage({ id: m.id, ...r }) }
})
chrome.runtime.onMessage.addListener((m) => { if (m.show) open() })
