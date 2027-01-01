// src/engine/energy.js
var Energy = class {
	constructor(source) {
		this.source = source;
		this.c = new OffscreenCanvas(48, 36);
		this.pen = this.c.getContext("2d", { willReadFrequently: true });
		this.level = 0;
		this.peak = 0;
	}
	look() {
		this.pen.drawImage(this.source, 0, 0, 48, 36);
		const d = this.pen.getImageData(0, 0, 48, 36).data, now = /* @__PURE__ */ new Uint8Array(1728);
		let sum = 0;
		for (let i = 0; i < 1728; i++) {
			now[i] = d[i * 4 + 1];
			if (this.old) {
				const x = Math.abs(now[i] - this.old[i]);
				if (x > 10) sum += x;
			}
		}
		this.old = now;
		this.level += (Math.min(1, sum / 1728 / 7) - this.level) * .35;
		this.peak = Math.max(this.level, this.peak * .985);
		return this.peak;
	}
};
// src/engine/signer.js
var API = "https://api.sign-speak.com/v1/realtime/calls";
/** Browsers begin a call with a blurry picture and improve it over several seconds. Hands cannot wait: ask for a clear one from the start. */
var sharp = (sdp) => sdp.split(/(?=^m=)/m).map((part) => {
	if (!part.startsWith("m=video")) return part;
	const main = part.match(/^m=video \d+ \S+ (\d+)/)?.[1], want = "x-google-start-bitrate=2200;x-google-min-bitrate=1200;x-google-max-bitrate=3500";
	return new RegExp(`^a=fmtp:${main} `, "m").test(part) ? part.replace(new RegExp(`^(a=fmtp:${main} [^\\r\\n]*)`, "m"), `$1;${want}`) : part.replace(new RegExp(`^(a=rtpmap:${main} [^\\r\\n]*)`, "m"), `$1\r\na=fmtp:${main} ${want}`);
}).join("");
var Signer = class extends EventTarget {
	/**
	* session: () => Promise<{ secret, iceServers }>. request: fetch, or a stand-in where the page is not allowed to call out.
	* Events: ready, waiting, signing, idle, words, done, heard, heardDone, used, trouble, end.
	*/
	constructor(session, request = (...a) => fetch(...a)) {
		super();
		this.session = session;
		this.request = request;
		this.state = "off";
	}
	#tell(type, detail) {
		this.dispatchEvent(new CustomEvent(type, { detail }));
	}
	/** video: whoever signs. audio (optional): the other people, to be turned into text. */
	async open(video, audio) {
		this.state = "opening";
		const { secret, iceServers } = await this.session();
		this.secret = secret;
		const pc = this.pc = new RTCPeerConnection({ iceServers }), late = [];
		this.events = pc.createDataChannel("sign-speak-events");
		this.events.onmessage = (e) => this.#hear(JSON.parse(e.data));
		if (audio) pc.addTrack(audio, new MediaStream([audio]));
		else pc.addTransceiver("audio");
		pc.addTrack(video, new MediaStream([video]));
		pc.onicecandidate = ({ candidate }) => {
			late.push(candidate);
			if (this.url) this.#trickle(late);
		};
		pc.onconnectionstatechange = () => {
			if (/failed|closed/.test(pc.connectionState)) this.#over(pc.connectionState);
		};
		await pc.setLocalDescription(await pc.createOffer());
		const r = await this.request(API, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${secret}`,
				"Content-Type": "application/sdp"
			},
			body: pc.localDescription.sdp
		});
		if (r.status !== 201) {
			const e = await r.json().catch(() => ({}));
			this.close();
			throw new Error(e.error?.message || `Sign-Speak answered ${r.status}`);
		}
		this.url = new URL(r.headers.get("Location"), API).href;
		await pc.setRemoteDescription({
			type: "answer",
			sdp: sharp(await r.text())
		});
		this.#trickle(late);
	}
	#trickle(late) {
		if (!late.length) return;
		const by = /* @__PURE__ */ new Map();
		let end = false;
		for (const c of late.splice(0)) {
			if (!c?.candidate) {
				end = true;
				continue;
			}
			by.set(c.sdpMid, [...by.get(c.sdpMid) || [], `a=${c.candidate}`]);
		}
		const lines = [];
		for (const [mid, c] of by) lines.push(`m=${this.pc.getTransceivers().find((t) => t.mid === mid)?.receiver.track.kind ?? "audio"} 9 UDP/TLS/RTP/SAVPF 0`, `a=mid:${mid}`, ...c);
		if (end) lines.push("a=end-of-candidates");
		this.request(this.url, {
			method: "PATCH",
			headers: {
				Authorization: `Bearer ${this.secret}`,
				"Content-Type": "application/trickle-ice-sdpfrag"
			},
			body: lines.join("\r\n") + "\r\n"
		}).catch(() => {});
	}
	#hear(m) {
		switch (m.type) {
			case "session.waiting": return this.#tell("waiting", { place: m.queue_position });
			case "session.admitted":
				this.state = "ready";
				return this.#tell("ready");
			case "sign_activity_detection.activity": return m.state === "signing" ? this.#begin() : this.#rest();
			case "slr.transcript.delta": return this.#tell("words", {
				id: m.item_id,
				text: m.text,
				segments: m.segments || []
			});
			case "slr.transcript.done": return this.#tell("done", {
				id: m.item_id,
				text: m.text,
				segments: m.segments || [],
				confidence: m.confidence
			});
			case "asr.transcript.delta": return this.#tell("heard", {
				id: m.item_id,
				text: m.text
			});
			case "asr.transcript.done": return this.#tell("heardDone", {
				id: m.item_id,
				text: m.text
			});
			case "usage.update": return this.#tell("used", { seconds: m.usage?.input_seconds });
			case "error": return this.#tell("trouble", {
				message: m.error?.message || m.message || "Something went wrong",
				fatal: !!(m.fatal ?? m.error?.fatal)
			});
			case "session.ended": return this.#over(m.reason);
		}
	}
	/** By the time signing is noticed, the first sign is already over. So reading starts a second in the past. */
	#begin() {
		clearTimeout(this.resting);
		if (!this.reading) {
			this.reading = true;
			this.send("slr.start", { preroll_frames: this.back ?? 30 });
			this.#tell("signing");
		}
	}
	#rest() {
		clearTimeout(this.resting);
		this.resting = setTimeout(() => {
			if (!this.reading) return;
			this.reading = false;
			this.send("slr.stop");
			this.#tell("idle");
		}, 350);
	}
	send(type, more = {}) {
		if (this.events?.readyState === "open") this.events.send(JSON.stringify({
			type,
			event_id: crypto.randomUUID(),
			...more
		}));
	}
	#over(reason) {
		if (this.state === "off") return;
		this.state = "off";
		this.#tell("end", { reason });
	}
	close() {
		if (this.url) this.request(this.url, {
			method: "DELETE",
			keepalive: true,
			headers: { Authorization: `Bearer ${this.secret}` }
		}).catch(() => {});
		this.url = null;
		this.#over("closed");
		this.pc?.close();
	}
};
// src/engine/turn.js
var Turn = class {
	/**
	* say(text, { strength, id }) -> Promise, resolved when the phrase has been heard.
	* hold() -> Promise, the short notice. check: wait for approve() before speaking.
	*/
	constructor({ say, hold, onChange = () => {}, check = false, patience = 2200 }) {
		Object.assign(this, {
			say,
			hold,
			onChange,
			check,
			patience
		});
		this.reset();
	}
	reset() {
		this.open = false;
		this.hands = false;
		this.line = [];
		this.spoken = /* @__PURE__ */ new Map();
		this.held = [];
		this.busy = false;
		this.strength = .5;
		this.done = true;
	}
	signing() {
		this.hands = true;
		this.done = false;
		if (!this.open) {
			this.open = true;
			this.#push({ notice: true });
		}
		this.onChange();
	}
	idle() {
		this.hands = false;
		this.onChange();
		this.#rest();
	}
	/** Segments of one utterance, in order. Only the ones marked final are safe to say out loud. */
	words(item, segments, over = false) {
		if (over) this.done = true;
		for (const s of segments) {
			if (!over && s.status !== "final") continue;
			const key = `${item}:${Math.round((s.start ?? 0) * 10)}`, text = s.text?.trim();
			if (!text || this.spoken.has(key)) continue;
			this.spoken.set(key, text);
			const phrase = {
				id: key,
				text,
				strength: this.strength
			};
			if (this.check) this.held.push(phrase);
			else this.#push(phrase);
		}
		if (over) this.#rest();
		this.onChange();
	}
	approve(text) {
		const all = this.held.splice(0);
		if (!all.length) return;
		this.#push({
			id: all[0].id,
			strength: Math.max(...all.map((p) => p.strength)),
			text: text ?? all.map((p) => p.text).join(" ")
		});
	}
	discard() {
		this.held = [];
		this.#rest();
		this.onChange();
	}
	#push(p) {
		this.line.push(p);
		this.#run();
	}
	async #run() {
		if (this.busy) return;
		this.busy = true;
		while (this.line.length) {
			const p = this.line.shift();
			if (!p.notice) {
				for (let t = 0; !this.done && !/[.!?]$/.test(this.line.at(-1)?.text ?? p.text) && t < this.patience; t += 100) await new Promise((r) => setTimeout(r, 100));
				while (this.line.length && !this.line[0].notice) {
					const more = this.line.shift();
					p.text += ` ${more.text}`;
					p.strength = Math.max(p.strength, more.strength);
				}
			}
			this.now = p;
			this.onChange();
			try {
				await (p.notice ? this.hold() : this.say(p.text, p));
			} catch (e) {
				this.onChange(e);
			}
		}
		this.now = null;
		this.busy = false;
		this.#rest();
		this.onChange();
	}
	/** The floor is given back only when hands are down, the text has arrived and everything was said. */
	#rest() {
		if (this.open && !this.hands && this.done && !this.busy && !this.line.length && !this.held.length) {
			this.open = false;
			this.onChange();
		}
	}
};
// src/engine/voice.js
var Voice = class {
	constructor(ctx, fetchSpeech) {
		this.ctx = ctx;
		this.fetchSpeech = fetchSpeech;
		this.out = ctx.createGain();
		this.kept = /* @__PURE__ */ new Map();
		this.which = "default-female";
	}
	connect(node) {
		this.out.connect(node);
		return this;
	}
	async load(key, get) {
		if (!this.kept.has(key)) this.kept.set(key, get().then((b) => this.ctx.decodeAudioData(b)).catch((e) => {
			this.kept.delete(key);
			throw e;
		}));
		return this.kept.get(key);
	}
	ready(text) {
		return this.load(`${this.which}|${text}`, () => this.fetchSpeech(text, this.which));
	}
	/** strength: 0 small quiet signing, .5 normal, 1 big and fast. */
	async say(text, { strength = .5 } = {}) {
		return this.play(await this.ready(text), strength);
	}
	play(buffer, strength = .5) {
		const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
		s.buffer = buffer;
		g.gain.value = this.even(buffer) * (.75 + strength * .7);
		s.playbackRate.value = .96 + strength * .1;
		s.connect(g).connect(this.out);
		this.source = s;
		return new Promise((ok) => {
			s.onended = ok;
			s.start();
		});
	}
	/** Recordings come out at different volumes. Bring them all to the same one first. */
	even(buffer) {
		const d = buffer.getChannelData(0);
		let s = 0, n = 0;
		for (let i = 0; i < d.length; i += 7) if (Math.abs(d[i]) > .01) {
			s += d[i] * d[i];
			n++;
		}
		return n ? Math.min(6, .13 / Math.sqrt(s / n)) : 1;
	}
	stop() {
		try {
			this.source?.stop();
		} catch {}
	}
};
// src/engine/wordin.js
var WordIn = class extends EventTarget {
	/**
	* session(): secret for one live reading. speech(text, voice): MP3 bytes. request: fetch or a stand-in. camera(): stream with the hands.
	* others(): { track, who() } with the voices of the call, or null. out: audio nodes where Ana's voice goes.
	*/
	constructor({ session, speech, request, camera, others = () => null, ctx, out }) {
		super();
		Object.assign(this, {
			session,
			speech,
			request,
			camera,
			others,
			ctx
		});
		this.voice = new Voice(ctx, speech);
		for (const n of out) this.voice.connect(n);
		this.turn = new Turn({
			hold: () => this.#hold(),
			say: (t, p) => this.#say(t, p),
			onChange: (e) => this.#tell(e instanceof Error ? { trouble: e.message } : {})
		});
		this.state = {
			status: "off",
			draft: [],
			lines: [],
			trouble: "",
			hands: false,
			floor: false,
			held: "",
			name: "Someone",
			check: false,
			seconds: 0
		};
	}
	#tell(more = {}) {
		const t = this.turn;
		Object.assign(this.state, {
			hands: t.hands,
			floor: t.open,
			held: t.done && !t.hands ? t.held.map((p) => p.text).join(" ") : "",
			now: t.now?.text || ""
		}, more);
		this.dispatchEvent(new CustomEvent("state", { detail: this.state }));
	}
	#line(who, text, id) {
		const l = this.state.lines, old = id && l.find((x) => x.id === id);
		if (old) old.text = text;
		else l.push({
			id,
			who,
			text,
			missed: who !== "me" && this.turn.hands
		});
		if (l.length > 200) l.shift();
		this.#tell();
	}
	async on() {
		if (this.state.status !== "off") return;
		this.#tell({
			status: "opening",
			trouble: ""
		});
		try {
			await this.ctx.resume();
			this.stream = await this.camera();
			const video = this.stream.getVideoTracks()[0], others = this.others();
			const v = this.eye = document.createElement("video");
			v.muted = true;
			v.srcObject = new MediaStream([video]);
			v.play().catch(() => {});
			this.energy = new Energy(v);
			this.looking = setInterval(() => v.readyState > 1 && this.energy.look(), 100);
			const s = this.signer = new Signer(() => this.session(!!others), this.request), on = (n, f) => s.addEventListener(n, (e) => f(e.detail));
			on("ready", () => this.#tell({ status: "on" }));
			on("waiting", () => this.#tell({ status: "waiting" }));
			on("signing", () => this.turn.signing());
			on("idle", () => this.turn.idle());
			on("words", (d) => this.#read(d));
			on("done", (d) => this.#read(d, true));
			on("heard", (d) => this.#line(this.#who(d.id, others), d.text, d.id));
			on("heardDone", (d) => this.#line(this.#who(d.id, others), d.text, d.id));
			on("used", (d) => this.#tell({ seconds: d.seconds }));
			on("trouble", (d) => this.#tell({ trouble: d.message }));
			on("end", () => this.off());
			await s.open(video, others?.track);
			this.voice.ready(`${this.state.name} is signing.`).catch(() => {});
		} catch (e) {
			this.off();
			this.#tell({ trouble: e.name === "NotAllowedError" ? "The camera is blocked. Allow it for this page and try again." : e.message });
		}
	}
	off() {
		const s = this.signer;
		this.signer = null;
		s?.close();
		clearInterval(this.looking);
		this.stream?.getTracks().forEach((t) => t.stop());
		this.stream = null;
		this.turn.reset();
		this.#tell({
			status: "off",
			draft: []
		});
	}
	#whos = /* @__PURE__ */ new Map();
	#who(id, others) {
		if (!this.#whos.has(id)) this.#whos.set(id, others?.who() || "Voice 1");
		return this.#whos.get(id);
	}
	#read(d, over) {
		this.turn.strength = Math.min(1, this.energy.peak);
		this.state.draft = d.segments.map((s) => ({
			text: s.text,
			sure: over || s.status === "final"
		}));
		this.turn.words(d.id, d.segments, over);
	}
	async #hold() {
		await this.voice.say(`${this.state.name} is signing.`, { strength: .6 });
	}
	async #say(text, p) {
		this.#line("me", text);
		await this.voice.say(text, p);
	}
	set({ name, check, voice }) {
		if (name) this.state.name = name;
		if (check !== void 0) this.state.check = this.turn.check = check;
		if (voice) this.voice.which = voice;
		this.#tell();
	}
	approve(text) {
		this.turn.approve(text);
	}
	discard() {
		this.turn.discard();
	}
	/** Typing works too: for a name or a word that signing got wrong. */
	type(text) {
		this.turn.signing();
		this.turn.words(`typed-${Date.now()}`, [{
			start: 0,
			text
		}], true);
		this.turn.idle();
	}
};
// src/panel/panel.js
var css = (art) => `:host,.p{all:initial}*{box-sizing:border-box}[hidden]{display:none!important}
.p{--foam:#f4efe0;--ink:#12242a;--ink2:#44565a;--lamp:#ffb63f;--brass:linear-gradient(#ffcf6f8c,#f5b23d73),url(${art}brass.webp) 0 0/220px #d99a34;--sail:url(${art}sail.webp) 0 0/420px #efe6d0;--wood:url(${art}wood.webp) 0 0/360px #0e3039;position:fixed;right:18px;bottom:18px;z-index:2147483647;width:384px;max-height:min(640px,94vh);display:flex;flex-direction:column;background:var(--wood);color:var(--foam);border-radius:15px;font:400 16px/1.4 Atkinson,system-ui,sans-serif;box-shadow:inset 0 2px 0 #7fb0b066,0 0 0 3px #04141a,0 16px 44px #000b;overflow:hidden}
.p[data-floor=true]{box-shadow:0 0 0 4px var(--lamp),0 0 34px #ffb63f88}.p.full{position:static;width:100%;height:100vh;max-height:none;border-radius:0}
header{display:flex;align-items:center;gap:9px;padding:10px 12px 6px;cursor:grab;user-select:none}.full header{cursor:default}header img{width:42px;height:42px}header b{flex:1;font:400 18px Bowlby,Atkinson,sans-serif;text-shadow:0 2px 0 #020b0e}
button{font:700 15px Atkinson,system-ui,sans-serif;color:var(--foam);background:#04141a;border:0;border-radius:8px;min-height:42px;padding:0 14px;cursor:pointer;box-shadow:inset 0 1px 0 #7fb0b066,0 3px 0 #020b0e}button:hover{filter:brightness(1.3)}button:active{transform:translateY(2px)}:focus-visible{outline:3px solid var(--lamp);outline-offset:2px}header button{min-height:36px;padding:0 11px}
.gold,.sw[aria-checked=true]{background:var(--brass);color:#2a1703;text-shadow:0 1px 0 #ffe6ad;box-shadow:inset 0 2px 0 #ffe9b8,0 4px 0 #7c4a10}.gold:hover{filter:brightness(1.1)}
.sw{display:flex;align-items:center;gap:13px;margin:8px 12px 14px;min-height:60px;font-size:19px;text-align:left;border-radius:11px;flex:none}.sw i{width:68px;height:40px;border-radius:21px;background:#020b0e;box-shadow:inset 0 3px 7px #000,0 1px 0 #ffffff30;position:relative;flex:none}.sw i::after{content:'';position:absolute;left:4px;top:4px;width:32px;height:32px;border-radius:50%;background:var(--wood);box-shadow:inset 0 2px 0 #9fc4c480;transition:left .16s}.sw[aria-checked=true] i::after{left:32px;background:#fff3cf;box-shadow:0 0 12px 4px #ffcf6b}
.say{flex:none;margin:0 12px 10px;padding:10px 14px 13px;min-height:92px;border-radius:10px;background:var(--sail);color:var(--ink);box-shadow:inset 0 0 18px #8a734066,0 3px 0 #020b0e}.say small{color:#8a4f00;font-weight:750;font-size:15px}.say p{margin:2px 0 0;font-size:22px;line-height:1.24;font-weight:700}.say .soft{color:#6f6a58}.say .hint{font-size:18px;font-weight:600}.row{display:flex;gap:10px;margin-top:10px}
input[type=text],select{width:100%;min-height:44px;border-radius:8px;border:0;background:#fffaf0;color:var(--ink);font:650 16px Atkinson,system-ui,sans-serif;padding:0 12px;box-shadow:inset 0 2px 5px #5a4a2099}
ol{list-style:none;margin:0 12px;padding:10px 14px;overflow-y:auto;flex:1;min-height:110px;display:flex;flex-direction:column;gap:8px;background:var(--sail);color:var(--ink);border-radius:10px;box-shadow:inset 0 0 18px #8a734066,0 3px 0 #020b0e;scrollbar-width:thin;scrollbar-color:#8a7340 #0000}li{font-size:17px;border-bottom:2px dotted #7a6a3f80;padding-bottom:7px}li b{display:block;font-size:14px;color:var(--c)}li.new{background:#ffffff80;border-radius:6px;padding:5px 9px 8px}li.new b::after{content:'New';background:var(--ink);color:#fff;margin-left:8px;padding:0 6px;border-radius:4px;font-size:12px}.quiet{color:var(--ink2);border:0}
.set{flex:1;min-height:0;overflow:auto;margin:0 12px;padding:14px;display:grid;gap:13px;background:var(--sail);color:var(--ink);border-radius:10px;scrollbar-width:thin;scrollbar-color:#8a7340 #0000}.set:not([hidden])~ol{display:none}.set label{display:grid;gap:5px;font-weight:700}.set .c{display:flex;gap:10px;align-items:center;font-weight:600}input[type=checkbox]{width:23px;height:23px;accent-color:#b87413;flex:none}.set p{margin:0;color:var(--ink2);font-size:15px}.set a{color:#08656b}
.bad{background:#a33a1e;color:#fff;font-weight:650;margin:0 12px 10px;padding:9px 13px;border-radius:8px}.type{display:flex;gap:9px;padding:12px;flex:none}`;
var COLOR = [
	"#a33a0e",
	"#08656b",
	"#47630c",
	"#5a3fa0",
	"#a01f63"
], el = (t, p = {}, ...k) => {
	const e = Object.assign(document.createElement(t), p);
	e.append(...k);
	return e;
};
/** host: where to draw. order(name, value): what the person asked for. kept: remembered settings. */
function panel(host, { order, kept = {}, art, full = false, hint = "" }) {
	const root = host.attachShadow({ mode: typeof __SHADOW__ === "undefined" ? "closed" : __SHADOW__ }), p = el("section", { className: `p${full ? " full" : ""}` });
	p.setAttribute("aria-label", "Word In");
	root.append(el("style", { textContent: css(art) }), p);
	const sw = el("button", { className: "sw" }, el("i"), el("span", { textContent: "Word In is off" })), who = el("small"), words = el("p"), fix = el("div", { hidden: true }), fixText = el("input", { type: "text" }), bad = el("p", {
		className: "bad",
		hidden: true
	}), list = el("ol"), set = el("div", {
		className: "set",
		hidden: !!kept.code
	});
	sw.setAttribute("role", "switch");
	sw.setAttribute("aria-checked", "false");
	bad.setAttribute("role", "alert");
	fixText.setAttribute("aria-label", "What will be said");
	const say = el("button", {
		className: "gold",
		textContent: "Say it"
	}), no = el("button", { textContent: "Do not say it" });
	fix.append(fixText, el("div", { className: "row" }, say, no));
	say.onclick = () => order("approve", fixText.value);
	no.onclick = () => order("discard");
	fixText.onkeydown = (e) => {
		e.stopPropagation();
		if (e.key === "Enter") say.click();
	};
	const gear = el("button", { textContent: "Settings" }), hide = el("button", {
		textContent: "Hide",
		hidden: full
	});
	gear.onclick = () => set.hidden = !set.hidden;
	hide.onclick = () => host.hidden = true;
	const head = el("header", {}, el("img", {
		src: `${art}logo.webp`,
		alt: ""
	}), el("b", { textContent: "Word In" }), gear, hide);
	const field = (label, key, more = {}) => {
		const i = el("input", {
			type: "text",
			value: kept[key] || "",
			...more
		});
		i.onkeydown = (e) => e.stopPropagation();
		i.onchange = () => {
			kept[key] = i.value.trim();
			order("keep", kept);
		};
		return el("label", { textContent: label }, i);
	};
	const tick = (label, key) => {
		const i = el("input", {
			type: "checkbox",
			checked: !!kept[key]
		});
		i.onchange = () => {
			kept[key] = i.checked;
			order("keep", kept);
		};
		return el("label", { className: "c" }, i, label);
	};
	const voice = el("select", {}, el("option", {
		value: "default-female",
		textContent: "Higher voice"
	}), el("option", {
		value: "default-male",
		textContent: "Lower voice"
	}));
	voice.value = kept.voice || "default-female";
	voice.onchange = () => {
		kept.voice = voice.value;
		order("keep", kept);
	};
	const law = el("p");
	law.append("Your camera picture and the sound of the call go to Sign-Speak to be read, under its ", el("a", {
		href: "https://www.sign-speak.com/legal/customer",
		target: "_blank",
		textContent: "terms"
	}), " and ", el("a", {
		href: "https://www.sign-speak.com/legal/privacy",
		target: "_blank",
		textContent: "privacy policy"
	}), ". Tell the people in the call.");
	set.append(field("Your name, as the call should hear it", "name", { placeholder: "Ana" }), field("Access code", "code"), el("label", { textContent: "Your voice" }, voice), tick("Let me check my words before they are spoken", "check"), tick("I agree to the text below", "agree"), law, ...hint ? [el("p", { textContent: hint })] : []);
	const typed = el("input", {
		type: "text",
		placeholder: "Or type something to say"
	}), go = el("button", { textContent: "Say" });
	typed.setAttribute("aria-label", "Type something to say");
	typed.onkeydown = (e) => {
		e.stopPropagation();
		if (e.key === "Enter") go.click();
	};
	go.onclick = () => {
		if (typed.value.trim()) order("type", typed.value.trim());
		typed.value = "";
	};
	p.append(head, sw, bad, el("div", { className: "say" }, who, words, fix), set, list, el("div", { className: "type" }, typed, go));
	list.append(el("li", {
		className: "quiet",
		textContent: "What the others say will be written here, so you can sign first and read after."
	}));
	const warn = (t) => {
		bad.textContent = t;
		bad.hidden = !t;
	};
	sw.onclick = () => {
		if (sw.getAttribute("aria-checked") === "true") return order("off");
		if (!kept.code || !kept.agree) {
			set.hidden = false;
			return warn(!kept.code ? "Write your access code first." : "Please read and tick the agreement first.");
		}
		warn("");
		set.hidden = true;
		order("on");
	};
	if (!full) head.onpointerdown = (e) => {
		if (e.target.closest("button")) return;
		const r = p.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
		head.setPointerCapture(e.pointerId);
		head.onpointermove = (m) => Object.assign(p.style, {
			left: `${Math.max(0, Math.min(innerWidth - 120, m.clientX - x))}px`,
			top: `${Math.max(0, Math.min(innerHeight - 60, m.clientY - y))}px`,
			right: "auto",
			bottom: "auto"
		});
		head.onpointerup = () => head.onpointermove = null;
	};
	let seen = "";
	const voices = [];
	return function draw(s) {
		const on = s.status !== "off";
		sw.setAttribute("aria-checked", on);
		sw.lastChild.textContent = {
			off: "Word In is off",
			opening: "Turning on",
			waiting: "Waiting for a free seat",
			on: s.floor ? "You have the floor" : "Word In is on"
		}[s.status];
		p.dataset.floor = s.floor;
		if (s.trouble) warn(s.trouble);
		else if (on) warn("");
		who.textContent = s.hands ? "You are signing" : s.floor ? "Your turn is saved" : "";
		words.replaceChildren(...s.draft.length ? s.draft.map((d) => el("span", {
			className: d.sure ? "" : "soft",
			textContent: `${d.text} `
		})) : [el("span", {
			className: "soft hint",
			textContent: on ? "Sign when you want. The call will hear you." : "Turn it on, then pick “Word In” as your microphone in the call."
		})]);
		if (!!s.held === fix.hidden) {
			fix.hidden = !s.held;
			if (s.held) {
				fixText.value = s.held;
				fixText.focus();
			}
		}
		words.hidden = !!s.held;
		const key = JSON.stringify(s.lines);
		if (key === seen || !s.lines.length) return;
		seen = key;
		list.replaceChildren(...s.lines.map((l) => {
			if (l.who !== "me" && !voices.includes(l.who)) voices.push(l.who);
			const li = el("li", { className: l.missed ? "new" : "" }, el("b", { textContent: l.who === "me" ? "You" : l.who }), l.text);
			li.style.setProperty("--c", l.who === "me" ? "#8a4f00" : COLOR[voices.indexOf(l.who) % COLOR.length]);
			return li;
		}));
		list.scrollTop = 1e6;
	};
}
// src/desktop/app.js
var errand = window.errand, md = navigator.mediaDevices;
var find = async (kind, name) => {
	const look = async () => (await md.enumerateDevices()).find((d) => d.kind === kind && name.test(d.label));
	return await look() || (await md.getUserMedia({ audio: true }).then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {}), look());
};
var kept = await errand("kept"), ctx = new AudioContext(), CABLE = /Word-In-voice|CABLE Input|BlackHole/i;
var core, ear;
var order = async (name, value) => {
	if (name === "keep") {
		await errand("keep", value);
		return core.set({
			name: value.name,
			check: value.check,
			voice: value.voice
		});
	}
	if (name === "on") {
		const out = await find("audiooutput", CABLE);
		if (!out) return draw({
			...core.state,
			trouble: "There is no virtual microphone on this computer yet. On Windows install VB-CABLE, on a Mac install BlackHole, and open Word In again."
		});
		await ctx.setSinkId(out.deviceId);
		const i = await find("audioinput", /Word-In-hears/i);
		if (i) ear = (await md.getUserMedia({ audio: {
			deviceId: { exact: i.deviceId },
			echoCancellation: false,
			noiseSuppression: false,
			autoGainControl: false
		} })).getAudioTracks()[0];
		return core.on();
	}
	if (name === "off") {
		core.off();
		ear?.stop();
		ear = null;
	}
	if (name === "approve") core.approve(value);
	if (name === "discard") core.discard();
	if (name === "type") {
		await ctx.resume();
		core.type(value);
	}
};
var draw = panel(document.getElementById("word-in"), {
	order,
	kept,
	art: "art/",
	full: true,
	hint: "In your call app, choose “Word-In” as the microphone. What the others say is read from the sound of this computer."
});
core = new WordIn({
	ctx,
	out: [ctx.destination],
	others: () => ear && {
		track: ear,
		who: () => "The call"
	},
	camera: () => md.getUserMedia({ video: {
		width: 640,
		height: 480,
		frameRate: 30
	} }),
	session: (hear) => errand("session", { hear }),
	speech: (text, voice) => errand("speech", {
		text,
		voice
	}),
	request: async (url, o = {}) => {
		const r = await errand("signal", {
			url: String(url),
			method: o.method,
			headers: o.headers,
			body: o.body
		});
		return {
			status: r.status,
			ok: r.status < 300,
			headers: { get: () => r.location },
			text: async () => r.body,
			json: async () => JSON.parse(r.body || "{}")
		};
	}
});
core.addEventListener("state", (e) => draw(e.detail));
core.set({
	name: kept.name,
	check: kept.check,
	voice: kept.voice
});
window.wordIn = {
	core,
	order
};
