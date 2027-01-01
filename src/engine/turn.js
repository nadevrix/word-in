// Holds the floor. Translation takes a couple of seconds, and in a loud call that is enough to lose your turn.
// So the moment hands go up the call hears "Ana is signing", and each phrase is spoken as soon as it will not change.
export class Turn {
  /**
   * say(text, { strength, id }) -> Promise, resolved when the phrase has been heard.
   * hold() -> Promise, the short notice. check: wait for approve() before speaking.
   */
  constructor({ say, hold, onChange = () => {}, check = false, patience = 2200 }) { Object.assign(this, { say, hold, onChange, check, patience }); this.reset() }
  reset() { this.open = false; this.hands = false; this.line = []; this.spoken = new Map(); this.held = []; this.busy = false; this.strength = 0.5; this.done = true }

  signing() { this.hands = true; this.done = false; if (!this.open) { this.open = true; this.#push({ notice: true }) } this.onChange() }
  idle() { this.hands = false; this.onChange(); this.#rest() }

  /** Segments of one utterance, in order. Only the ones marked final are safe to say out loud. */
  words(item, segments, over = false) {
    if (over) this.done = true
    for (const s of segments) {
      if (!over && s.status !== 'final') continue
      const key = `${item}:${Math.round((s.start ?? 0) * 10)}`, text = s.text?.trim(); if (!text || this.spoken.has(key)) continue
      this.spoken.set(key, text); const phrase = { id: key, text, strength: this.strength }
      if (this.check) this.held.push(phrase); else this.#push(phrase)
    }
    if (over) this.#rest(); this.onChange()
  }
  approve(text) { const all = this.held.splice(0); if (!all.length) return; this.#push({ id: all[0].id, strength: Math.max(...all.map((p) => p.strength)), text: text ?? all.map((p) => p.text).join(' ') }) }
  discard() { this.held = []; this.#rest(); this.onChange() }

  #push(p) { this.line.push(p); this.#run() }
  async #run() {
    if (this.busy) return; this.busy = true
    while (this.line.length) { const p = this.line.shift()
      if (!p.notice) { for (let t = 0; !this.done && !/[.!?]$/.test(this.line.at(-1)?.text ?? p.text) && t < this.patience; t += 100) await new Promise((r) => setTimeout(r, 100)) // a phrase cut in half sounds worse than a short wait
        while (this.line.length && !this.line[0].notice) { const more = this.line.shift(); p.text += ` ${more.text}`; p.strength = Math.max(p.strength, more.strength) } }
      this.now = p; this.onChange(); try { await (p.notice ? this.hold() : this.say(p.text, p)) } catch (e) { this.onChange(e) } }
    this.now = null; this.busy = false; this.#rest(); this.onChange()
  }
  /** The floor is given back only when hands are down, the text has arrived and everything was said. */
  #rest() { if (this.open && !this.hands && this.done && !this.busy && !this.line.length && !this.held.length) { this.open = false; this.onChange() } }
}
