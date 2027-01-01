// The same Word In, for call apps that are not in a browser: it speaks into the virtual microphone and hears what the computer plays.
import { WordIn } from '../engine/wordin.js'
import { panel } from '../panel/panel.js'
const errand = window.errand, md = navigator.mediaDevices
const find = async (kind, name) => { const look = async () => (await md.enumerateDevices()).find((d) => d.kind === kind && name.test(d.label)); return (await look()) || (await md.getUserMedia({ audio: true }).then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {}), look()) }
const kept = await errand('kept'), ctx = new AudioContext(), CABLE = /Word-In-voice|CABLE Input|BlackHole/i; let core, ear
const order = async (name, value) => {
  if (name === 'keep') { await errand('keep', value); return core.set({ name: value.name, check: value.check, voice: value.voice }) }
  if (name === 'on') {
    const out = await find('audiooutput', CABLE); if (!out) return draw({ ...core.state, trouble: 'There is no virtual microphone on this computer yet. On Windows install VB-CABLE, on a Mac install BlackHole, and open Word In again.' })
    await ctx.setSinkId(out.deviceId); const i = await find('audioinput', /Word-In-hears/i)
    if (i) ear = (await md.getUserMedia({ audio: { deviceId: { exact: i.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } })).getAudioTracks()[0]; return core.on()
  }
  if (name === 'off') { core.off(); ear?.stop(); ear = null } if (name === 'approve') core.approve(value); if (name === 'discard') core.discard(); if (name === 'type') { await ctx.resume(); core.type(value) }
}
const draw = panel(document.getElementById('word-in'), { order, kept, art: 'art/', full: true, hint: 'In your call app, choose “Word-In” as the microphone. What the others say is read from the sound of this computer.' })
core = new WordIn({ ctx, out: [ctx.destination], others: () => ear && { track: ear, who: () => 'The call' }, camera: () => md.getUserMedia({ video: { width: 640, height: 480, frameRate: 30 } }), session: (hear) => errand('session', { hear }), speech: (text, voice) => errand('speech', { text, voice }),
  request: async (url, o = {}) => { const r = await errand('signal', { url: String(url), method: o.method, headers: o.headers, body: o.body }); return { status: r.status, ok: r.status < 300, headers: { get: () => r.location }, text: async () => r.body, json: async () => JSON.parse(r.body || '{}') } } })
core.addEventListener('state', (e) => draw(e.detail)); core.set({ name: kept.name, check: kept.check, voice: kept.voice }); window.wordIn = { core, order }
