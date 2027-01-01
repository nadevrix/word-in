// Reads American Sign Language from a camera track with Sign-Speak's IRIS 5, live, phrase by phrase.
// The page never sees the secret key: /api/session hands out a secret that opens one call.
const API = 'https://api.sign-speak.com/v1/realtime/calls'

/** Browsers begin a call with a blurry picture and improve it over several seconds. Hands cannot wait: ask for a clear one from the start. */
const sharp = (sdp) => sdp.split(/(?=^m=)/m).map((part) => { if (!part.startsWith('m=video')) return part; const main = part.match(/^m=video \d+ \S+ (\d+)/)?.[1], want = 'x-google-start-bitrate=2200;x-google-min-bitrate=1200;x-google-max-bitrate=3500'
  return new RegExp(`^a=fmtp:${main} `, 'm').test(part) ? part.replace(new RegExp(`^(a=fmtp:${main} [^\\r\\n]*)`, 'm'), `$1;${want}`) : part.replace(new RegExp(`^(a=rtpmap:${main} [^\\r\\n]*)`, 'm'), `$1\r\na=fmtp:${main} ${want}`) }).join('')

export class Signer extends EventTarget {
  /**
   * session: () => Promise<{ secret, iceServers }>. request: fetch, or a stand-in where the page is not allowed to call out.
   * Events: ready, waiting, signing, idle, words, done, heard, heardDone, used, trouble, end.
   */
  constructor(session, request = (...a) => fetch(...a)) { super(); this.session = session; this.request = request; this.state = 'off' }
  #tell(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })) }

  /** video: whoever signs. audio (optional): the other people, to be turned into text. */
  async open(video, audio) {
    this.state = 'opening'
    const { secret, iceServers } = await this.session(); this.secret = secret
    const pc = (this.pc = new RTCPeerConnection({ iceServers })), late = []
    this.events = pc.createDataChannel('sign-speak-events'); this.events.onmessage = (e) => this.#hear(JSON.parse(e.data))
    if (audio) pc.addTrack(audio, new MediaStream([audio])); else pc.addTransceiver('audio')
    pc.addTrack(video, new MediaStream([video])) // the server reads audio first, then video
    pc.onicecandidate = ({ candidate }) => { late.push(candidate); if (this.url) this.#trickle(late) }
    pc.onconnectionstatechange = () => { if (/failed|closed/.test(pc.connectionState)) this.#over(pc.connectionState) }
    await pc.setLocalDescription(await pc.createOffer())
    const r = await this.request(API, { method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/sdp' }, body: pc.localDescription.sdp })
    if (r.status !== 201) { const e = await r.json().catch(() => ({})); this.close(); throw new Error(e.error?.message || `Sign-Speak answered ${r.status}`) }
    this.url = new URL(r.headers.get('Location'), API).href
    await pc.setRemoteDescription({ type: 'answer', sdp: sharp(await r.text()) }); this.#trickle(late)
  }

  #trickle(late) {
    if (!late.length) return
    const by = new Map(); let end = false
    for (const c of late.splice(0)) { if (!c?.candidate) { end = true; continue } by.set(c.sdpMid, [...(by.get(c.sdpMid) || []), `a=${c.candidate}`]) }
    const lines = []; for (const [mid, c] of by) lines.push(`m=${this.pc.getTransceivers().find((t) => t.mid === mid)?.receiver.track.kind ?? 'audio'} 9 UDP/TLS/RTP/SAVPF 0`, `a=mid:${mid}`, ...c)
    if (end) lines.push('a=end-of-candidates')
    this.request(this.url, { method: 'PATCH', headers: { Authorization: `Bearer ${this.secret}`, 'Content-Type': 'application/trickle-ice-sdpfrag' }, body: lines.join('\r\n') + '\r\n' }).catch(() => {})
  }

  #hear(m) {
    switch (m.type) {
      case 'session.waiting': return this.#tell('waiting', { place: m.queue_position })
      case 'session.admitted': this.state = 'ready'; return this.#tell('ready')
      case 'sign_activity_detection.activity': return m.state === 'signing' ? this.#begin() : this.#rest()
      case 'slr.transcript.delta': return this.#tell('words', { id: m.item_id, text: m.text, segments: m.segments || [] })
      case 'slr.transcript.done': return this.#tell('done', { id: m.item_id, text: m.text, segments: m.segments || [], confidence: m.confidence })
      case 'asr.transcript.delta': return this.#tell('heard', { id: m.item_id, text: m.text })
      case 'asr.transcript.done': return this.#tell('heardDone', { id: m.item_id, text: m.text })
      case 'usage.update': return this.#tell('used', { seconds: m.usage?.input_seconds })
      case 'error': return this.#tell('trouble', { message: m.error?.message || m.message || 'Something went wrong', fatal: !!(m.fatal ?? m.error?.fatal) })
      case 'session.ended': return this.#over(m.reason)
    }
  }
  /** By the time signing is noticed, the first sign is already over. So reading starts a second in the past. */
  #begin() { clearTimeout(this.resting); if (!this.reading) { this.reading = true; this.send('slr.start', { preroll_frames: this.back ?? 30 }); this.#tell('signing') } }
  #rest() { clearTimeout(this.resting); this.resting = setTimeout(() => { if (!this.reading) return; this.reading = false; this.send('slr.stop'); this.#tell('idle') }, 350) }
  send(type, more = {}) { if (this.events?.readyState === 'open') this.events.send(JSON.stringify({ type, event_id: crypto.randomUUID(), ...more })) }
  #over(reason) { if (this.state === 'off') return; this.state = 'off'; this.#tell('end', { reason }) }
  close() { if (this.url) this.request(this.url, { method: 'DELETE', keepalive: true, headers: { Authorization: `Bearer ${this.secret}` } }).catch(() => {}); this.url = null; this.#over('closed'); this.pc?.close() }
}
