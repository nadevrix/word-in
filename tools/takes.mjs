// Keeps what IRIS 5 answered in a real session, with its timing, and asks Sign-Speak for the voice.  node --env-file=.dev.vars tools/takes.mjs <session.json> two=4 stop=0
import fs from 'node:fs'
const [file, ...picks] = process.argv.slice(2), all = JSON.parse(fs.readFileSync(file)).filter((x) => x.clip), takes = {}, voice = {}
const speak = async (input, out) => { const r = await fetch('https://api.sign-speak.com/v1/audio/speech', { method: 'POST', headers: { Authorization: `Bearer ${process.env.SIGN_SPEAK_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'tts.1', input, voice: 'default-female' }) }); if (!r.ok) throw new Error(await r.text()); fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())) }
for (const p of picks) { const [name, i] = p.split('='), t = all[i]; if (t.clip !== name) throw new Error(`take ${i} is ${t.clip}`)
  takes[name] = t.ev.map(([at, type, d]) => [at, type, d && { id: d.id, text: d.text, segments: d.segments.map(({ start, status, text }) => ({ start, status, text })) }])
  // She may be heard phrase by phrase or all at once, so both are kept.
  const parts = takes[name].filter((e) => e[1] === 'done').at(-1)[2].segments.map((s) => s.text.trim()), texts = [...new Set([...parts, parts.join(' ')])]
  for (const [k, text] of texts.entries()) { const f = `voice-${name}-${k}.mp3`; voice[text] = f; await speak(text, `public/ana/${f}`) } console.log(name, texts) }
await speak('Ana is signing.', 'public/voices/t0.mp3')
fs.writeFileSync('public/ana/read.json', JSON.stringify({ note: 'Real answers of IRIS 5 to this video in a live session, with their timing.', model: 'iris.5.glance', takes, voice }))
