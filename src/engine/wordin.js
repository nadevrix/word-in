// Word In itself, without a screen: signs in, voice out, everybody else's words in text. The panel draws whatever this tells it.
import { Energy } from './energy.js'
import { Signer } from './signer.js'
import { Turn } from './turn.js'
import { Voice } from './voice.js'

export class WordIn extends EventTarget {
  /**
   * session(): secret for one live reading. speech(text, voice): MP3 bytes. request: fetch or a stand-in. camera(): stream with the hands.
   * others(): { track, who() } with the voices of the call, or null. out: audio nodes where Ana's voice goes.
   */
  constructor({ session, speech, request, camera, others = () => null, ctx, out }) {
    super(); Object.assign(this, { session, speech, request, camera, others, ctx })
    this.voice = new Voice(ctx, speech); for (const n of out) this.voice.connect(n)
    this.turn = new Turn({ hold: () => this.#hold(), say: (t, p) => this.#say(t, p), onChange: (e) => this.#tell(e instanceof Error ? { trouble: e.message } : {}) })
    this.state = { status: 'off', draft: [], lines: [], trouble: '', hands: false, floor: false, held: '', name: 'Someone', check: false, seconds: 0 }
  }
  #tell(more = {}) { const t = this.turn; Object.assign(this.state, { hands: t.hands, floor: t.open, held: t.done && !t.hands ? t.held.map((p) => p.text).join(' ') : '', now: t.now?.text || '' }, more); this.dispatchEvent(new CustomEvent('state', { detail: this.state })) }
  #line(who, text, id) { const l = this.state.lines, old = id && l.find((x) => x.id === id); if (old) old.text = text; else l.push({ id, who, text, missed: who !== 'me' && this.turn.hands }); if (l.length > 200) l.shift(); this.#tell() }

  async on() {
    if (this.state.status !== 'off') return; this.#tell({ status: 'opening', trouble: '' })
    try {
      await this.ctx.resume(); this.stream = await this.camera(); const video = this.stream.getVideoTracks()[0], others = this.others()
      const v = (this.eye = document.createElement('video')); v.muted = true; v.srcObject = new MediaStream([video]); v.play().catch(() => {}); this.energy = new Energy(v); this.looking = setInterval(() => v.readyState > 1 && this.energy.look(), 100)
      const s = (this.signer = new Signer(() => this.session(!!others), this.request)), on = (n, f) => s.addEventListener(n, (e) => f(e.detail))
      on('ready', () => this.#tell({ status: 'on' })); on('waiting', () => this.#tell({ status: 'waiting' })); on('signing', () => this.turn.signing()); on('idle', () => this.turn.idle())
      on('words', (d) => this.#read(d)); on('done', (d) => this.#read(d, true)); on('heard', (d) => this.#line(this.#who(d.id, others), d.text, d.id)); on('heardDone', (d) => this.#line(this.#who(d.id, others), d.text, d.id))
      on('used', (d) => this.#tell({ seconds: d.seconds })); on('trouble', (d) => this.#tell({ trouble: d.message })); on('end', () => this.off())
      await s.open(video, others?.track); this.voice.ready(`${this.state.name} is signing.`).catch(() => {})
    } catch (e) { this.off(); this.#tell({ trouble: e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this page and try again.' : e.message }) }
  }
  off() { const s = this.signer; this.signer = null; s?.close(); clearInterval(this.looking); this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.turn.reset(); this.#tell({ status: 'off', draft: [] }) }
  #whos = new Map()
  #who(id, others) { if (!this.#whos.has(id)) this.#whos.set(id, others?.who() || 'Voice 1'); return this.#whos.get(id) }
  #read(d, over) { this.turn.strength = Math.min(1, this.energy.peak); this.state.draft = d.segments.map((s) => ({ text: s.text, sure: over || s.status === 'final' })); this.turn.words(d.id, d.segments, over) }
  async #hold() { await this.voice.say(`${this.state.name} is signing.`, { strength: .6 }) }
  async #say(text, p) { this.#line('me', text); await this.voice.say(text, p) }
  set({ name, check, voice }) { if (name) this.state.name = name; if (check !== undefined) this.state.check = this.turn.check = check; if (voice) this.voice.which = voice; this.#tell() }
  approve(text) { this.turn.approve(text) } discard() { this.turn.discard() }
  /** Typing works too: for a name or a word that signing got wrong. */
  type(text) { this.turn.signing(); this.turn.words(`typed-${Date.now()}`, [{ start: 0, text }], true); this.turn.idle() }
}
