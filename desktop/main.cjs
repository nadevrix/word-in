// A small window that stays on top of any call app. On Linux it also creates the "Word In" microphone, and removes it when it closes.
const { app, BrowserWindow, ipcMain, session, net, shell } = require('electron'), { execFileSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path')
const HOME = process.env.WORD_IN_HOME || 'https://word-in.pages.dev', SIGNAL = /^https:\/\/api\.sign-speak\.com\/v1\/realtime\/calls(\/[\w-]+)?$/, FILE = () => path.join(app.getPath('userData'), 'settings.json')
const made = [], pactl = (...a) => execFileSync('pactl', a, { encoding: 'utf8' }).trim()
function microphone() {
  if (process.platform !== 'linux') return
  try {
    const ear = process.env.WORD_IN_EAR || `${pactl('get-default-sink')}.monitor` // what the computer plays, or another source if you name one
    made.push(pactl('load-module', 'module-null-sink', 'sink_name=word_in_out', 'sink_properties=device.description=Word-In-voice'))
    made.push(pactl('load-module', 'module-remap-source', 'master=word_in_out.monitor', 'source_name=word_in_mic', 'source_properties=device.description=Word-In'))
    made.push(pactl('load-module', 'module-remap-source', `master=${ear}`, 'source_name=word_in_ear', 'source_properties=device.description=Word-In-hears-the-call'))
  } catch (e) { console.error('No virtual microphone:', e.message) }
}
const clean = () => { for (const id of made.splice(0).reverse()) try { pactl('unload-module', id) } catch {} }
const kept = () => { try { return JSON.parse(fs.readFileSync(FILE(), 'utf8')) } catch { return {} } }
const ERRANDS = {
  kept, keep: (v) => fs.writeFileSync(FILE(), JSON.stringify(v), { mode: 0o600 }),
  async session({ hear }) { const r = await net.fetch(`${HOME}/api/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Word-In-Code': kept().code || '' }, body: JSON.stringify({ hear }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j },
  async speech({ text, voice }) { const r = await net.fetch(`${HOME}/api/speech`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Word-In-Code': kept().code || '' }, body: JSON.stringify({ text, voice }) }); if (!r.ok) throw new Error((await r.json()).error); return r.arrayBuffer() },
  async signal({ url, method, headers, body }) { if (!SIGNAL.test(url) || !/^(POST|PATCH|DELETE)$/.test(method)) throw new Error('Not allowed'); const r = await net.fetch(url, { method, headers, body }); return { status: r.status, location: r.headers.get('Location'), body: await r.text() } },
}
ipcMain.handle('errand', async (e, name, data) => { if (!Object.hasOwn(ERRANDS, name)) throw new Error('Not allowed'); try { return { ok: await ERRANDS[name](data || {}) } } catch (x) { return { bad: x.message } } })
app.whenReady().then(() => {
  microphone(); session.defaultSession.setPermissionRequestHandler((_, what, ok) => ok(['media', 'speaker-selection'].includes(what))); session.defaultSession.setPermissionCheckHandler((_, what) => ['media', 'speaker-selection'].includes(what))
  const w = new BrowserWindow({ width: 400, height: 700, minWidth: 340, minHeight: 480, alwaysOnTop: true, title: 'Word In', icon: path.join(__dirname, 'app/logo.png'), backgroundColor: '#04151b', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true } })
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/www\.sign-speak\.com\//.test(url)) shell.openExternal(url); return { action: 'deny' } }); w.webContents.on('will-navigate', (e) => e.preventDefault()); w.loadFile(path.join(__dirname, 'app/index.html'))
  if (process.env.WORD_IN_TEST) require(process.env.WORD_IN_TEST)(w, app)
})
app.on('window-all-closed', () => app.quit()); app.on('will-quit', clean); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.quit())
