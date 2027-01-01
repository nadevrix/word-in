// Lives inside the call page, before the call app starts. It adds one microphone and one camera to the list the app sees.
// The app believes it is using a normal microphone; what comes out of it is Word In's voice. No call service needs to cooperate.
import { WordIn } from '../engine/wordin.js'
(() => {
  const md = navigator.mediaDevices; if (!md?.getUserMedia || window.__wordIn) return; window.__wordIn = true
  const MIC = 'word-in-voice', CAM = 'word-in-avatar', KEY = 'word-in', real = { get: md.getUserMedia.bind(md), list: md.enumerateDevices.bind(md) }, waiting = new Map(), heard = []
  let ctx, mic, core, n = 0
  const post = (m) => window.postMessage({ [KEY]: 'bridge', ...m }, location.origin === 'null' ? '*' : location.origin)
  const errand = (name, data) => new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); post({ id, errand: name, data }) })
  const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
  const sound = () => { if (!ctx) { ctx = new AudioContext(); mic = ctx.createMediaStreamDestination(); const hush = ctx.createConstantSource(), g = ctx.createGain(); g.gain.value = 0; hush.connect(g).connect(mic); hush.start() } return ctx }

  /** The voices of the call, mixed for reading, also those who join later. Whoever was loudest in the last moments said it. */
  let room; const d = new Float32Array(1024), listen = (h) => { if (h.ear || !room) return; h.src = ctx.createMediaStreamSource(new MediaStream([h.track])); h.ear = ctx.createAnalyser(); h.ear.fftSize = 1024; h.level = 0; h.src.connect(h.ear); h.src.connect(room) }
  const others = () => {
    if (!room) { room = ctx.createMediaStreamDestination(); setInterval(() => { for (const h of heard) if (h.ear) { h.ear.getFloatTimeDomainData(d); let s = 0; for (const x of d) s += x * x; h.level = Math.max(h.level * .975, s) } }, 60) }
    heard.forEach(listen); return { track: room.stream.getAudioTracks()[0].clone(), who: () => `Voice ${heard.reduce((top, h, i) => ((h.level || 0) > (heard[top]?.level || 0) ? i : top), 0) + 1}` }
  }
  const start = () => (core ??= (() => {
    const c = new WordIn({ ctx: sound(), out: [mic], others, camera: () => real.get({ video: { width: 640, height: 480, frameRate: 30 } }),
      session: (hear) => errand('session', { hear }), speech: async (text, voice) => bytes(await errand('speech', { text, voice })).buffer,
      request: async (url, o = {}) => { const r = await errand('signal', { url: String(url), method: o.method, headers: o.headers, body: o.body }); return { status: r.status, ok: r.status < 300, headers: { get: (k) => (k === 'Location' ? r.location : null) }, text: async () => r.body, json: async () => JSON.parse(r.body || '{}') } } })
    c.addEventListener('state', (e) => post({ state: JSON.parse(JSON.stringify(e.detail)) })); return c })())

  // A picture of a signer, for people who would rather not show their face. It lights up when they have the floor.
  let face; const avatar = () => {
    if (!face) { const c = document.createElement('canvas'); c.width = 640; c.height = 480; const pen = c.getContext('2d'), shots = []; let t = 0
      Promise.all(Array.from({ length: 24 }, (_, i) => errand('face', { n: i }).then((b) => createImageBitmap(new Blob([bytes(b)], { type: 'image/webp' }))).then((x) => (shots[i] = x)).catch(() => {})))
      setInterval(() => { t++; const s = core?.state, k = t % 46, i = k < 24 ? k : 46 - k; pen.fillStyle = '#0a2730'; pen.fillRect(0, 0, 640, 480); if (shots[i]) pen.drawImage(shots[i], 0, 0, 640, 480)
        pen.font = '600 17px system-ui, sans-serif'; pen.fillStyle = '#020b0ecc'; pen.fillRect(16, 16, 74, 30); pen.fillStyle = '#fff'; pen.fillText('Avatar', 26, 37)
        if (s?.floor) { pen.strokeStyle = '#ffb63f'; pen.lineWidth = 14; pen.strokeRect(7, 7, 626, 466) }
        const text = s?.now || ''; if (text) { pen.font = '700 27px system-ui, sans-serif'; const rows = ['']; for (const w of text.split(' ')) { if (pen.measureText(`${rows.at(-1)} ${w}`).width > 570) rows.push(w); else rows[rows.length - 1] += ` ${w}` } const show = rows.slice(-3); pen.fillStyle = '#020b0eee'; pen.fillRect(14, 456 - show.length * 35, 612, show.length * 35 + 10); pen.fillStyle = '#fff'; show.forEach((r, j) => pen.fillText(r.trim(), 30, 484 - (show.length - j) * 35)) } }, 125); face = c }
    return face.captureStream(8).getVideoTracks()[0]
  }

  const info = (deviceId, kind, label) => { const o = { deviceId, groupId: 'word-in', kind, label, toJSON: () => ({ deviceId, groupId: 'word-in', kind, label }) }; try { Object.setPrototypeOf(o, MediaDeviceInfo.prototype); for (const k of ['deviceId', 'groupId', 'kind', 'label']) Object.defineProperty(o, k, { value: o[k] }) } catch {} return o }
  md.enumerateDevices = async () => [...(await real.list()), info(MIC, 'audioinput', 'Word In (your signing voice)'), info(CAM, 'videoinput', 'Word In avatar')]
  const asked = (c) => { const d = c && typeof c === 'object' && c.deviceId; return [].concat(d?.exact ?? d?.ideal ?? d ?? [])[0] }
  md.getUserMedia = async (want = {}) => {
    post({ call: true }); const voice = asked(want.audio) === MIC, pic = asked(want.video) === CAM; if (!voice && !pic) return real.get(want)
    const tracks = [], rest = { audio: voice ? false : want.audio, video: pic ? false : want.video }
    if (rest.audio || rest.video) tracks.push(...(await real.get(rest)).getTracks())
    if (voice) { sound().resume(); tracks.push(tagged(mic.stream.getAudioTracks()[0].clone(), MIC, 'Word In (your signing voice)')) } if (pic) tracks.push(tagged(avatar(), CAM, 'Word In avatar'))
    return new MediaStream(tracks)
  }
  const tagged = (t, id, label) => { const s = t.getSettings.bind(t); t.getSettings = () => ({ ...s(), deviceId: id, groupId: 'word-in' }); Object.defineProperty(t, 'label', { value: label }); return t }

  const PC = window.RTCPeerConnection
  if (PC) { const set = PC.prototype.setRemoteDescription; PC.prototype.setRemoteDescription = function (...a) { if (!this.__wordIn) { this.__wordIn = true; this.addEventListener('track', (e) => { if (e.track.kind === 'audio' && !heard.some((h) => h.track === e.track) && !(core?.signer && core.signer.pc === this)) { const h = { track: e.track }; heard.push(h); listen(h) } }) } return set.apply(this, a) } }

  addEventListener('message', (e) => {
    const m = e.data; if (e.source !== window || m?.[KEY] !== 'page') return
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); return m.bad ? w?.no(new Error(m.bad)) : w?.ok(m.ok) }
    const c = start(); if (m.order === 'on') c.on(); if (m.order === 'off') c.off(); if (m.order === 'keep') c.set(m.value); if (m.order === 'approve') c.approve(m.value); if (m.order === 'discard') c.discard(); if (m.order === 'type') { sound().resume(); c.type(m.value) } if (m.order === 'hello') c.set({})
  })
})()
