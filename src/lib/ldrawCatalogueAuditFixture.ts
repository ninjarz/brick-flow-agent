import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { decodeLDrawBinary } from './ldrawBinaryFormat'

// Used by the full-catalogue Vitest audits only. Feed the real asset decoder
// from disk instead of retaining Vite transforms of every large fallback
// module. The asset generator reads the original geometry and keeps Float64
// coordinates lossless; callers prepare it even on a fresh npm install.
export const loadBinaryLDrawVisualChunk = async (url: string) =>
  decodeLDrawBinary(Uint8Array.from(gunzipSync(await readFile(new URL(url)))).buffer)
