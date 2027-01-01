// A voice that goes wherever it is connected: the call in this page, a tab, or a virtual microphone.
// Sign-Speak's text to speech has no volume or feeling, so the size of the signing sets both here.
export class Voice {
  constructor(ctx, fetchSpeech) { this.ctx = ctx; this.fetchSpeech = fetchSpeech; this.out = ctx.createGain(); this.kept = new Map(); this.which = 'default-female' }
  connect(node) { this.out.connect(node); return this }
  async load(key, get) { if (!this.kept.has(key)) this.kept.set(key, get().then((b) => this.ctx.decodeAudioData(b)).catch((e) => { this.kept.delete(key); throw e })); return this.kept.get(key) }
  ready(text) { return this.load(`${this.which}|${text}`, () => this.fetchSpeech(text, this.which)) }

  /** strength: 0 small quiet signing, .5 normal, 1 big and fast. */
  async say(text, { strength = .5 } = {}) { return this.play(await this.ready(text), strength) }
  play(buffer, strength = .5) {
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(); s.buffer = buffer
    g.gain.value = this.even(buffer) * (.75 + strength * .7); s.playbackRate.value = .96 + strength * .1; s.connect(g).connect(this.out); this.source = s
    return new Promise((ok) => { s.onended = ok; s.start() })
  }
  /** Recordings come out at different volumes. Bring them all to the same one first. */
  even(buffer) { const d = buffer.getChannelData(0); let s = 0, n = 0; for (let i = 0; i < d.length; i += 7) if (Math.abs(d[i]) > .01) { s += d[i] * d[i]; n++ } return n ? Math.min(6, .13 / Math.sqrt(s / n)) : 1 }
  stop() { try { this.source?.stop() } catch {} }
}
