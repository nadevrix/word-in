// The call: three friends who never stop talking, and Ana. The lighthouse in the middle shines on whoever is being heard.
import { Energy } from './engine/energy.js'
import { Signer } from './engine/signer.js'
import { Turn } from './engine/turn.js'
import { Voice } from './engine/voice.js'

const $ = (s) => document.querySelector(s), nap = (ms) => new Promise((r) => setTimeout(r, ms))
export const NAMES = { leo: 'Leo', mia: 'Mia', sam: 'Sam', ana: 'Ana', turn: 'Word In' }
const CAST = { leo: { body: 'male_adult_06', room: 'lythwood_room' }, mia: { body: 'female_adult_05', room: 'hotel_room' }, sam: { body: 'male_adult_12', room: 'anniversary_lounge' } }

export class Call {
  constructor() {
    this.stage = $('#stage'); this.tiles = Object.fromEntries([...document.querySelectorAll('.tile')].map((t) => [t.dataset.who, t])); this.ana = $('#ana')
    this.on = false; this.now = null; this.talking = new Set(); this.unread = false; this.#light()
  }

  /** People, voices and pictures. Once. */
  load() {
    return (this.loading ??= (async () => {
      const ctx = (this.ctx = new AudioContext()); this.master = ctx.createGain(); this.master.connect(ctx.destination)
      this.record = ctx.createMediaStreamDestination(); this.master.connect(this.record)
      const get = async (u) => ctx.decodeAudioData(await (await fetch(u)).arrayBuffer())
      const [lines, read] = await Promise.all(['/voices/lines.json', '/ana/read.json'].map((u) => fetch(u).then((r) => r.json()))); this.lines = lines; this.read = read
      this.sounds = Object.fromEntries(await Promise.all(Object.keys(lines).map(async (k) => [k, await get(`/voices/${k}.mp3`)])))
      this.clips = Object.fromEntries(await Promise.all(['idle', 'early', 'two', 'stop'].map(async (k) => [k, URL.createObjectURL(await (await fetch(`/ana/${k}.mp4`)).blob())])))
      this.voice = new Voice(ctx, (text, which) => this.speech(text, which)).connect(this.master)
      for (const [text, file] of Object.entries(read.voice)) this.voice.kept.set(`default-female|${text}`, get(`/ana/${file}`))
      this.turn = new Turn({ hold: () => this.#notice(), say: (t, p) => this.#speak(t, p), onChange: (e) => this.#turnChanged(e) })
      this.#idle(); this.energy = new Energy(this.ana)
      import('./people.js').then(async ({ Studio }) => { const s = (this.studio = new Studio([640, 384])); this.people = {}; for (const [who, c] of Object.entries(CAST)) this.people[who] = await s.add(this.tiles[who].querySelector('canvas'), c); let last = 0; s.gl.setAnimationLoop((t) => { if (t - last < 30 || document.hidden) return; last = t; s.draw() }) }).catch((e) => console.error('people', e))
    })())
  }
  async speech(text, voice) {
    const r = await fetch('/api/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Word-In-Code': this.code || '' }, body: JSON.stringify({ text, voice }) })
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The voice did not arrive.'); return r.arrayBuffer()
  }

  // ---- Hearing friends
  /** One line of the script: voice, mouth, caption, light. Stops when Ana takes the floor. */
  async line(id, { late = 0, force = false } = {}) {
    if (late) await nap(late); if (this.stopped || (this.hushed && !force)) return
    const l = this.lines[id], who = l.who, src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = this.sounds[id]; src.connect(g).connect(this.master); src.start()
    const t0 = this.ctx.currentTime, p = this.people?.[who], me = { who, src, g }; this.talking.add(me); p && this.studio.talk(p, true); this.#shine(who); this.caption(who, l.text); this.#write(who, l.text)
    const tick = setInterval(() => { if (p) p.want = l.mouth[Math.floor((this.ctx.currentTime - t0) * 25)] || 0 }, 33)
    await new Promise((ok) => (src.onended = ok)); clearInterval(tick); this.talking.delete(me); if (p) { p.want = 0; this.studio.talk(p, false) }
  }
  #hush() { this.hushed = true; for (const t of this.talking) { t.g.gain.setTargetAtTime(0, this.ctx.currentTime + .25, .12); t.src.stop(this.ctx.currentTime + .8) } }

  // ---- Ana
  #idle() { if (this.me) return; this.ana.loop = true; this.ana.src = this.clips.idle; this.ana.playbackRate = 1; this.ana.play().catch(() => {}) }
  async #clip(name) { const v = this.ana; v.loop = false; v.src = this.clips[name]; v.playbackRate = .75; await v.play().catch(() => {}); return new Promise((ok) => { v.onended = () => { v.onended = null; this.#idle(); ok() }; setTimeout(ok, 16000) }) }
  /** Ana signs. heard: false shows what a call does to her today. */
  async sign(name, { heard = true } = {}) {
    if (!heard) { this.#tag('Ana is signing. Nobody hears it.'); await this.#clip(name); return this.#tag('') }
    const end = this.#clip(name); if (!this.signer) this.#replay(name); await end
  }
  /** What IRIS 5 answered in a real session, at the same moments. */
  #replay(name) { for (const [at, type, d] of this.read.takes[name]) setTimeout(() => !this.stopped && this.#heard(type, d), at * 1000) }
  #heard(type, d) {
    if (!this.on) return
    if (type === 'signing') { this.turn.signing(); this.unread = true; if (!this.hushed) setTimeout(() => this.#hush(), 250) }
    if (type === 'idle') this.turn.idle()
    if (type === 'words' || type === 'done') { this.turn.strength = Math.min(1, this.energy.peak); this.#draft(d.segments); this.turn.words(d.id, d.segments, type === 'done') }
  }
  async #notice() { this.#shine('ana', true); this.#tag('Ana has the floor', true); this.caption('ana', 'Ana is signing.', true); const g = this.ctx.createGain(), s = this.ctx.createBufferSource(); s.buffer = this.sounds.t0; s.connect(g).connect(this.master); g.gain.value = 1.25; s.start(); return new Promise((ok) => (s.onended = ok)) }
  async #speak(text, p) { this.caption('ana', text); this.#write('ana', text); await this.voice.say(text, p) }
  #draft(segments) { if (this.turn.now && !this.turn.now.notice) return; const el = $('#says'); el.style.setProperty('--c', 'var(--ana)'); el.querySelector('b').textContent = 'Ana'; if (el.querySelector('input')) return; el.querySelector('p').replaceChildren(...segments.map((s) => Object.assign(document.createElement('span'), { className: s.status === 'final' ? '' : 'soft', textContent: `${s.text} ` }))) }
  #turnChanged(err) {
    const t = this.turn, held = t.held.length && !t.hands; if (err instanceof Error) this.onTrouble?.(err.message); this.stage.dataset.floor = t.open
    const box = $('#says').querySelector('.acts'); if (held && t.done && !box) this.#askFirst(); if (!held && box) { box.previousElementSibling.remove(); box.remove() }
    if (!t.open) { this.#tag(''); this.hushed = false; this.floorFree?.(); this.floorFree = null; this.unread = false }
  }
  #askFirst() {
    const t = this.turn, el = $('#says'), i = document.createElement('input'), acts = document.createElement('div'), say = Object.assign(document.createElement('button'), { className: 'btn gold small', textContent: 'Say it' }), no = Object.assign(document.createElement('button'), { className: 'btn wood small', textContent: 'Do not say it' })
    i.value = t.held.map((p) => p.text).join(' '); i.setAttribute('aria-label', 'What will be said'); acts.className = 'acts'; acts.append(say, no); el.querySelector('p').textContent = ''; el.append(i, acts); i.focus()
    say.onclick = () => t.approve(i.value.trim()); i.onkeydown = (e) => e.key === 'Enter' && say.click(); no.onclick = () => t.discard()
  }
  /** Resolves when Ana has said everything. */
  async floor() { if (this.turn.open) await new Promise((ok) => (this.floorFree = ok)) }

  // ---- What you see
  caption(who, text, soft) { const el = $('#says'), p = el.querySelector('p'); el.style.setProperty('--c', `var(--${who})`); el.querySelector('b').textContent = NAMES[who]; p.textContent = text; p.classList.toggle('soft', !!soft) }
  #write(who, text) { $('#logempty').hidden = true; const li = document.createElement('li'); li.style.setProperty('--c', `var(--${who})`); if (who !== 'ana' && this.turn?.hands) li.className = 'new'; li.append(Object.assign(document.createElement('b'), { textContent: NAMES[who] }), text); const ol = $('#log'); ol.append(li); ol.scrollTop = 1e6 }
  #tag(text, good) { const t = $('#anatag'); t.hidden = !text; t.textContent = text; t.classList.toggle('good', !!good) }
  #shine(who, hold) { if (this.turn?.open && who !== 'ana') return; this.now = who; for (const [k, t] of Object.entries(this.tiles)) t.classList.toggle('lit', k === who); this.strong = !!hold }
  #light() {
    const c = $('#beam'), pen = c.getContext('2d'); let angle = -2.4, long = 0, wide = 0; const AT = { leo: [.25, .25], mia: [.75, .25], sam: [.25, .75], ana: [.75, .75] }
    const draw = () => { requestAnimationFrame(draw); const w = (c.width = c.clientWidth), h = (c.height = c.clientHeight); if (!w) return; const [x, y] = AT[this.now] || [.5, .5], goal = Math.atan2((y - .5) * h, (x - .5) * w); let d = ((goal - angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      if (this.now) angle += d * .16; long += ((this.now ? 1 : 0) - long) * .1; wide += ((this.strong ? .3 : .19) - wide) * .1; if (long < .02) return
      const r = Math.hypot(w, h) * .56 * long, k = this.strong ? .5 : .3; pen.translate(w / 2, h / 2); pen.rotate(angle); pen.filter = 'blur(9px)'
      for (const [s, a] of [[1, .45], [.62, .6], [.3, .8]]) { const f = pen.createLinearGradient(0, 0, r, 0); f.addColorStop(0, `rgba(255,205,120,${k * a})`); f.addColorStop(1, 'rgba(255,190,90,0)'); pen.fillStyle = f; pen.beginPath(); pen.moveTo(0, -4); pen.lineTo(r, -r * wide * s); pen.lineTo(r, r * wide * s); pen.lineTo(0, 4); pen.fill() } }
    draw()
  }
  setOn(on) { this.on = on; this.stage.dataset.on = on; const s = $('#switch'); s.setAttribute('aria-checked', on); s.querySelector('span').textContent = on ? 'Word In is on' : 'Word In is off'; s.classList.remove('call') }
  clear() { $('#log').replaceChildren(); $('#logempty').hidden = false; this.caption('turn', ''); $('#says b').textContent = ''; this.turn?.reset(); this.hushed = false; this.stopped = false; this.#tag('') }
  stop() { this.stopped = true; this.#hush(); this.voice?.stop() }

  // ---- The story
  async story(wantsOn) {
    await this.load(); await this.ctx.resume(); this.clear(); this.setOn(false); const L = (id, late) => this.line(id, { late })
    await L('l1'); const a = nap(700).then(() => this.sign('early', { heard: false })); await L('m1', 80); await L('s1', 60); await L('l2', 40); await a; await L('m2', 20); if (this.stopped) return
    this.#shine(null); this.caption('ana', ''); $('#says b').textContent = ''; $('#says p').textContent = 'Ana had the answer. The call never knew.'; $('#switch').classList.add('call'); await wantsOn(); if (this.stopped) return
    this.setOn(true); await nap(500); await this.second()
  }
  async second() {
    const S = (id, late) => this.line(id, { late, force: true }); this.line('s2').then(() => this.line('l3')).then(() => this.line('m3')).then(() => this.line('s3')); await nap(2600)
    const signed = this.sign('two'); await nap(2600); await S('s4'); await signed; await this.floor(); if (this.stopped) return
    await S('m4', 200); await S('l4', 250); await nap(300); await this.sign('stop'); await this.floor(); if (this.stopped) return
    await S('m5', 350); this.#shine('ana', true); this.onEnd?.()
  }

  // ---- For real
  /** Opens IRIS 5 on a picture: the camera of whoever sits in Ana's seat, or Ana herself. */
  async live(stream) {
    await this.load(); await this.ctx.resume(); this.clear(); this.setOn(true); let track
    if (stream) { this.me = true; this.ana.removeAttribute('src'); this.ana.srcObject = stream; this.ana.classList.add('me'); this.ana.play(); track = stream.getVideoTracks()[0] }
    else { const c = document.createElement('canvas'); c.width = 688; c.height = 512; const p = c.getContext('2d'); this.painter = setInterval(() => p.drawImage(this.ana, 0, 0, 688, 512), 33); track = c.captureStream(30).getVideoTracks()[0] }
    const s = (this.signer = new Signer(async () => { const r = await fetch('/api/session', { method: 'POST', headers: { 'X-Word-In-Code': this.code || '' } }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'IRIS 5 is not answering.'); return j }))
    setInterval(() => this.energy.look(), 100)
    for (const n of ['signing', 'idle', 'words', 'done']) s.addEventListener(n, (e) => this.#heard(n, e.detail))
    s.addEventListener('waiting', () => this.#tag('Waiting for a free seat')); s.addEventListener('trouble', (e) => this.onTrouble?.(e.detail.message)); s.addEventListener('end', () => { this.signer = null; clearInterval(this.painter); this.onLiveEnd?.() })
    this.caption('ana', 'Connecting to IRIS 5', true); const ready = new Promise((ok) => s.addEventListener('ready', ok, { once: true })); await s.open(track); await ready
  }
  /** Friends keep chatting until hands go up. */
  async chatter() { const ids = ['l1', 'm1', 's1', 'l2', 'm2', 's2', 'l3', 'm3', 's3']; for (let i = 0; this.signer && !this.stopped; i = (i + 1) % ids.length) { if (this.turn.open) { await this.floor(); await nap(900); await this.line(i % 2 ? 'm4' : 's1', { force: true }); await nap(1600) } else await this.line(ids[i]); await nap(500) } }
}
