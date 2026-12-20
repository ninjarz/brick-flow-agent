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
      export { getWorldStoryActions } from './src/lib/worldStoryActions'
      export { brickById } from './src/data/basicBricks'
      export { loadLDrawGeneratedVisual } from './src/lib/ldrawGeneratedVisualLoader'
      export { buildLDrawSceneBatches, getPickupLDrawSceneBatches } from './src/lib/ldrawSceneBatches'
    ` },
  })
  await writeFile(outfile, bundle.outputFiles[0].contents)
  const api = await import(pathToFileURL(outfile))
  function samples(n, fn) {
    const times = []
    for (let i = 0; i < n; i++) {
      const t = performance.now()
      fn()
      times.push(performance.now() - t)
    }
    times.sort((a,b) => a-b)
    return { median: +times[Math.ceil(n/2)-1].toFixed(3), p95: +times[Math.ceil(n*.95)-1].toFixed(3) }
  }
  const opts = { enableAi: false, directorPlaybackActive: false, directorSimulationStarted: false }
  for (const scene of api.createDefaultWorldScenarios('zh-CN')) {
    const {plan, world} = api.startWorldScenario(scene)
    let current = { ...world, paused: false }
    const tick = () => { current = api.advanceWorldSimulationSteps(current, plan, 1, opts) }
    tick()
    const simulation = samples(100, tick)
    const actions = samples(50, () => api.getWorldStoryActions(current, plan.structures))
    console.log(JSON.stringify({scene: scene.id, entities: world.entities.length, seconds: current.elapsedSeconds, simulation, actions}))
    if (plan.bricks.length < 30000) continue
    const parts = [...new Set(plan.bricks.map(b => api.brickById.get(b.brickId)?.partNumber).filter(Boolean))]
    await api.loadLDrawGeneratedVisual(parts)
    for (const large of [false,true]) {
      const building = plan.structures.filter(s => (s.brickIds.length >= 800) === large)
        .sort((a,b) => b.brickIds.length-a.brickIds.length)[0]
      if (!building) continue
      const ids = new Set(building.brickIds)
      const options = { selectedId: building.brickIds[0], highlightedIds: ids, excludedIds: new Set(),
        supportedByBrickId: new Map(), showEdges: true, keepSelectionInBaseBatches: true, spatialBodies: true, streamInk: true }
      const base = api.buildLDrawSceneBatches(plan.bricks, options)
      const remaining = plan.bricks.filter(b => !ids.has(b.id))
      const pickup = samples(10, () => {
        if (!api.getPickupLDrawSceneBatches(remaining, options, base)) throw Error('pickup fast path missed')
      })
      const rebuild = samples(5, () => api.buildLDrawSceneBatches(remaining, options, base))
      console.log(JSON.stringify({ building: building.name, parts: ids.size, pickup, rebuild }))
    }
  }
} finally {
  await rm(dir, {recursive:true, force:true})
}
