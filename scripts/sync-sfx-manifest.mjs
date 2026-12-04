#!/usr/bin/env node
/**
 * Scans `public/sfx/` for audio files matching `<category>-*.{mp3,ogg,wav,m4a}` or `<category>.{mp3,ogg,wav,m4a}`
 * and writes `public/sfx/manifest.json` so `src/lib/soundEffects.ts` preloads them with zero 404s.
 */
import { readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const CATEGORIES = [
  'brick-place',
  'brick-break',
  'sword',
  'shield',
  'arrow',
  'spell',
  'heal',
  'catapult',
  'explosion',
]

const sfxDir = fileURLToPath(new URL('../public/sfx/', import.meta.url))
const files = readdirSync(sfxDir)
  .filter((name) => /\.(mp3|ogg|wav|m4a)$/i.test(name))
  .sort()

const manifest = Object.fromEntries(CATEGORIES.map((cat) => [cat, []]))

for (const file of files) {
  const lower = file.toLowerCase()
  const matched = CATEGORIES.find((cat) => lower === `${cat}${path.extname(lower)}` || lower.startsWith(`${cat}-`) || lower.startsWith(`${cat}_`))
  if (matched) {
    manifest[matched].push(file)
  }
}

const manifestPath = path.join(sfxDir, 'manifest.json')
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

const total = Object.values(manifest).reduce((sum, list) => sum + list.length, 0)
console.log(`Updated ${manifestPath}: ${total} audio sample(s) across ${CATEGORIES.length} categories.`)
for (const [cat, list] of Object.entries(manifest)) {
  if (list.length > 0) console.log(`  - ${cat}: ${list.join(', ')}`)
}
