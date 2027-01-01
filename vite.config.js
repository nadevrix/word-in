import fs from 'node:fs'
import { defineConfig } from 'vite'

/** While developing, runs the functions in functions/api as the host would, with the keys in .dev.vars. */
const api = { name: 'api', configureServer(server) {
  const env = Object.fromEntries((fs.existsSync('.dev.vars') ? fs.readFileSync('.dev.vars', 'utf8') : '').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  server.middlewares.use('/api', async (req, res) => {
    const read = () => new Promise((ok) => { const b = []; req.on('data', (d) => b.push(d)).on('end', () => ok(Buffer.concat(b))) })
    const name = req.url.split('?')[0].slice(1); if (!/^[a-z]+$/.test(name) || !fs.existsSync(`functions/api/${name}.js`)) { res.statusCode = 404; return res.end() }
    const body = await read()
    const mod = await server.ssrLoadModule(`/functions/api/${name}.js`), r = await mod.onRequestPost({ env, request: new Request('http://localhost' + req.url, { method: 'POST', headers: req.headers, body }) })
    res.statusCode = r.status; r.headers.forEach((v, k) => res.setHeader(k, v)); res.end(Buffer.from(await r.arrayBuffer()))
  })
} }

export default defineConfig({ plugins: [api], server: { port: 5195, strictPort: true }, build: { chunkSizeWarningLimit: 1200, assetsInlineLimit: 0 } })
