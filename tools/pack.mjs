// Builds the browser extension and its zip.  node tools/pack.mjs   (HOME_URL=http://localhost:5195 to try it at home)
import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const home = process.env.HOME_URL || 'https://word-in.pages.dev', out = process.env.OUT || 'build/word-in-chrome'; fs.rmSync(out, { recursive: true, force: true }); fs.cpSync('extension', out, { recursive: true })
for (const dir of [`${out}/art`, 'desktop/app/art']) { fs.mkdirSync(dir, { recursive: true }); for (const f of ['brass', 'sail', 'wood']) fs.copyFileSync(`public/art/${f}-s.webp`, `${dir}/${f}.webp`); fs.copyFileSync('public/art/logo-s.webp', `${dir}/logo.webp`); for (const f of ['atkinson', 'bowlby']) fs.copyFileSync(`public/fonts/${f}.woff2`, `${dir}/${f}.woff2`) }
for (const name of ['gate', 'bridge', 'background']) await build({ configFile: false, logLevel: 'warn', publicDir: false, define: { __HOME__: JSON.stringify(home), ...(process.env.HOME_URL && { __SHADOW__: '"open"' }) }, build: { outDir: out, emptyOutDir: false, minify: false, target: 'chrome120', lib: { entry: `src/extension/${name}.js`, formats: ['iife'], name: `wordIn_${name}`, fileName: () => `${name}.js` } } })
const m = JSON.parse(fs.readFileSync(`${out}/manifest.json`)); m.web_accessible_resources = [{ resources: ['art/*'], matches: ['<all_urls>'] }]; if (process.env.HOME_URL) m.host_permissions.push(`${home}/*`); fs.writeFileSync(`${out}/manifest.json`, JSON.stringify(m, null, 2))
if (!process.env.HOME_URL) { fs.rmSync('public/word-in-chrome.zip', { force: true }); execFileSync('python3', ['-c', "import shutil; shutil.make_archive('public/word-in-chrome', 'zip', 'build', 'word-in-chrome')"]) }
console.log('ready:', out, fs.readdirSync(out).join(' '))
await build({ configFile: false, logLevel: 'warn', publicDir: false, build: { outDir: 'desktop/app', emptyOutDir: false, minify: false, target: 'chrome130', rollupOptions: { input: 'src/desktop/app.js', output: { format: 'es', entryFileNames: 'app.js' } } } })
