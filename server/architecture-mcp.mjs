import { createRequire } from 'node:module'
import { URL, fileURLToPath } from 'node:url'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'

// Bundle the same TS compiler and structural caches as the editor, entirely
// in memory. A client can launch us with an absolute path from any directory.
const entry = fileURLToPath(new URL('./architectureMcp.ts', import.meta.url))
const bundle = await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', target: 'node20', write: false,
})
// Avoid a second base64 copy of the embedded caches. Only the fixed local
// bundle is compiled, before reading any messages from the client.
const load = compileFunction(bundle.outputFiles[0].text, ['module', 'require'], { filename: entry })
const server = { exports: {} }
load(server, createRequire(import.meta.url))
await server.exports.serve()
