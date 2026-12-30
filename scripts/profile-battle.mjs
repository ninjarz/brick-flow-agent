import { build } from 'esbuild'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = await mkdtemp(join(tmpdir(), 'story-profile-'))
const outfile = join(dir, 'profile.mjs')
try {
  const bundle = await build({
    bundle: true, format: 'esm', platform: 'node', write: false,
    stdin: { resolveDir: process.cwd(), contents: `
      export { createDefaultWorldScenarios } from './src/data/worldScenarios'
      export { startWorldScenario } from './src/lib/worldScenarioImport'
      export { advanceWorldSimulationSteps } from './src/lib/worldSimulationRuntime'
    ` },
  })
  await writeFile(outfile, bundle.outputFiles[0].contents)
  const api = await import(pathToFileURL(outfile))
  const opts = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  const ticks = Number(process.argv[2] ?? 450)
  const runs = Number(process.argv[3] ?? 1)
  if (![ticks, runs].every(n => Number.isSafeInteger(n) && n > 0)) throw Error('Expected positive ticks and runs')
  const scene = api.createDefaultWorldScenarios('zh-CN').find(s => s.id === 'scenario-castle-siege')
  const { plan, world } = api.startWorldScenario(scene)
  for (let run = 1; run <= runs; run++) {
    let seed = run
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647
    Date.now = () => 1700000000000
    const turns = {}, recent = new Map(), blocked = {}, times = [], zones = {}
    let w = { ...world, paused: false }
    let flips = 0, stuck = 0, casts = 0, exhausted = 0, travel = 0
    let firstDamage, firstWallHit, survivors
    for (let i = 0; i < ticks; i++) {
      const start = performance.now()
      const next = api.advanceWorldSimulationSteps(w, plan, 1, opts)
      times.push(performance.now() - start)
      const prev = new Map(w.entities.map(e => [e.id, e]))
      survivors = {}
      for (const u of next.entities) {
        const old = prev.get(u.id)
        if (!old) continue
        if (old.health > u.health) firstDamage ??= next.elapsedSeconds
        if (u.health <= 0) continue
        survivors[u.factionId] = (survivors[u.factionId] ?? 0) + 1
        if (u.stamina?.exhausted && !old.stamina?.exhausted) exhausted++
        if (u.behaviorState === 'blocked') {
          stuck++
          const key = [u.factionId, u.definitionId, u.activeCommand?.type ?? '-', u.navigation.target?.kind, u.transform.y > 0 ? 'high' : 'ground'].join('/')
          blocked[key] = (blocked[key] ?? 0) + 1
          const zone = [Math.floor(u.transform.x / 5), Math.floor(u.transform.z / 5)].join(',')
          zones[zone] = (zones[zone] ?? 0) + 1
        }
        if ((u.combat.castCount ?? 0) > (old.combat.castCount ?? 0)) casts++
        const dx = u.transform.x - old.transform.x, dz = u.transform.z - old.transform.z
        const d = Math.hypot(dx, dz)
        if (d < .08) continue
        travel += d
        const last = recent.get(u.id)
        if (last && i - last.i <= 2 && dx * last.dx + dz * last.dz < -.866 * d * last.d) { flips++; const key = u.factionId + u.definitionId; turns[key] = (turns[key] ?? 0) + 1 }
        recent.set(u.id, { dx, dz, d, i })
      }
      if (next.events.some(e => e.type === 'brick-hit')) firstWallHit ??= next.elapsedSeconds
      w = next
      if (Object.keys(survivors).length === 1) break
    }
    times.sort((a, b) => a - b)
    const pct = p => +times[Math.ceil(times.length * p) - 1].toFixed(3)
    const top = counts => Object.fromEntries(Object.entries(counts).sort((a,b) => b[1] - a[1]).slice(0, 8))
    console.log(JSON.stringify({ run, seconds: w.elapsedSeconds, firstDamage, firstWallHit, survivors,
      turns, flips, stuck, casts, exhausted, travel: Math.round(travel), blocked: top(blocked),
      zones: top(zones), medianMs: pct(.5), p95Ms: pct(.95) }))
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
