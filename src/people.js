// The hearing friends. Bodies and movements: Microsoft Rocketbox (MIT). Rooms: Poly Haven (CC0). See CREDITS.md.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'

const clean = T.PropertyBinding.sanitizeNodeName, V = (...a) => new T.Vector3(...a)
const LOW = /Thigh|Calf|Foot|Toe/

/** One renderer draws everybody in turn, and each picture is copied to its own canvas: like separate webcams. */
export class Studio {
  constructor(size = [640, 400]) {
    this.size = size; this.gl = new T.WebGLRenderer({ antialias: true, powerPreference: 'low-power' }); this.gl.setSize(...size, false); this.gl.setPixelRatio(1)
    this.gl.toneMapping = T.ACESFilmicToneMapping; this.pm = new T.PMREMGenerator(this.gl); this.people = []; this.clock = new T.Timer()
  }
  async moves() {
    this.clips ??= (async () => {
      const [names, bytes] = await Promise.all([fetch('/people/moves.json').then((r) => r.json()), fetch('/people/moves.bin').then((r) => r.arrayBuffer())]), out = {}
      for (const [n, m] of Object.entries(names)) { if (!/idle_(neutral|waiting|look)|gestic_talk|wave/.test(n)) continue
        const times = Float32Array.from({ length: m.n }, (_, i) => i * m.d / Math.max(1, m.n - 1)), tracks = []
        for (const [bone, kind, at, k] of m.k) { if (/Nub$|MotionExtraction/.test(bone) || LOW.test(bone)) continue
          const t = k === 1 ? times.slice(0, 1) : times
          if (kind === 'q') { const q = new Int16Array(bytes, at, k * 4), v = new Float32Array(k * 4); for (let i = 0; i < v.length; i++) v[i] = q[i] / 32767; tracks.push(new T.QuaternionKeyframeTrack(`${clean(bone)}.quaternion`, t, v)) }
          else tracks.push(new T.VectorKeyframeTrack(`${clean(bone)}.position`, t, new Float32Array(bytes, at, k * 3).slice())) }
        out[n] = new T.AnimationClip(n, m.d, tracks) }
      return out
    })(); return this.clips
  }
  async add(canvas, { body, room, turn = 0, near = .62, light = 1, side = 0 }) {
    const [clips, g, sky] = await Promise.all([this.moves(), new GLTFLoader().loadAsync(`/people/${body}.glb`), new HDRLoader().loadAsync(`/rooms/${room}.hdr`)])
    sky.mapping = T.EquirectangularReflectionMapping; canvas.width = this.size[0]; canvas.height = this.size[1]
    const p = { canvas, pen: canvas.getContext('2d'), scene: new T.Scene(), sex: body.startsWith('female') ? 'f' : 'm', clips, mouth: 0, want: 0, live: true, bones: {}, acts: {}, side, near }
    p.scene.background = sky; p.scene.backgroundBlurriness = .07; p.scene.environment = this.pm.fromEquirectangular(sky).texture; p.scene.environmentIntensity = light; p.scene.backgroundRotation.y = p.scene.environmentRotation.y = turn
    const key = new T.DirectionalLight('#fff1dc', 1.5 * light); key.position.set(.6, 2.6, 1.6); p.scene.add(key)
    g.scene.traverse((o) => { if (/^Bip01/.test(o.name)) p.bones[o.name] = o; if (!o.isMesh) return; o.frustumCulled = false; const s = o.material; s.metalness = 0; s.roughness = .72; if (s.map) s.map.anisotropy = 4; if (/opacity/.test(s.name)) { s.transparent = false; s.alphaTest = .35; s.side = T.DoubleSide } })
    p.scene.add(g.scene); p.mixer = new T.AnimationMixer(g.scene); p.cam = new T.PerspectiveCamera(36, this.size[0] / this.size[1], .05, 60)
    this.play(p, 'idle_neutral_01', 0); p.mixer.update(Math.random() * 6); g.scene.updateMatrixWorld(true)
    const h = p.bones.Bip01_Head.getWorldPosition(V()); p.eye = h; p.cam.position.set(h.x + side, h.y + .05, h.z + near + .32); p.cam.lookAt(h.x, h.y - .06, h.z)
    p.rest = Object.fromEntries(Object.entries(p.bones).filter(([n]) => /Jaw|Blink/.test(n)).map(([n, b]) => [n, b.quaternion.clone()])); p.blink = 2 + Math.random() * 3
    this.people.push(p); return p
  }
  play(p, name, fade = .35) { const c = p.clips[`${p.sex}_${name}`]; if (!c || p.on === c.name) return; const a = (p.acts[c.name] ??= p.mixer.clipAction(c)); a.reset().setEffectiveWeight(1).play(); const old = p.acts[p.on]; if (old && fade) { old.fadeOut(fade); a.fadeIn(fade) } else old?.stop(); p.on = c.name }
  /** Talking is a gesture, not only a mouth. */
  talk(p, on) { this.play(p, on ? 'gestic_talk_neutral_02' : 'idle_neutral_01') }

  draw() {
    this.clock.update(); const dt = Math.min(.1, this.clock.getDelta()); const q = new T.Quaternion(), x = V(0, 0, 1)
    for (const p of this.people) { if (!p.live) continue
      p.mixer.update(dt); p.mouth += (p.want - p.mouth) * Math.min(1, dt * 26)
      const jaw = p.bones.Bip01_MJaw; if (jaw) jaw.quaternion.copy(p.rest.Bip01_MJaw).multiply(q.setFromAxisAngle(x, p.mouth * (window.JAW ?? .2)))
      p.blink -= dt; if (p.blink < -.16) p.blink = 2 + Math.random() * 4
      const shut = p.blink < 0 ? Math.sin(Math.min(1, -p.blink / .16) * Math.PI) : 0
      for (const n of ['Bip01_LEyeBlinkTop', 'Bip01_REyeBlinkTop']) if (p.bones[n]) p.bones[n].quaternion.copy(p.rest[n]).multiply(q.setFromAxisAngle(x, shut * (window.LID ?? -.5)))
      this.gl.render(p.scene, p.cam); p.pen.drawImage(this.gl.domElement, 0, 0) }
  }
}
