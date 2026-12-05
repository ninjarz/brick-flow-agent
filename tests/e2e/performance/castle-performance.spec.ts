import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('profiles the 200-unit castle siege after the first breaches', async ({ browser, baseURL, page }, testInfo) => {
  test.setTimeout(90_000)
  const cpuSlowdown = Number(process.env.CASTLE_PROFILE_CPU_RATE ?? 1)
  const closeView = process.env.CASTLE_PROFILE_CLOSE_VIEW === '1'
  if (!Number.isFinite(cpuSlowdown) || cpuSlowdown < 1) throw new Error('CASTLE_PROFILE_CPU_RATE must be at least 1')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && /WebGLProgram|Shader Error/.test(message.text())) errors.push(message.text())
  })
  const fixturePage = await browser.newPage()
  await fixturePage.goto(new URL('?preset=robot', baseURL).href)
  const draft = await fixturePage.evaluate(async () => {
    const root = new URL('./src/', location.href).href
    const { createDefaultWorldScenarios } = await import(root + 'data/worldScenarios.ts')
    const { startWorldScenario } = await import(root + 'lib/worldScenarioImport.ts')
    const { stepWorldSimulation } = await import(root + 'lib/worldSimulation.ts')
    const { resolveStructuralHitDestruction } = await import(root + 'lib/worldDestruction.ts')
    const scenario = createDefaultWorldScenarios('zh-CN').find((asset: { id: string }) => asset.id === 'scenario-castle-siege')
    let id = 0
    const { plan, world } = startWorldScenario(scenario, (prefix: string) => `${prefix}-castle-profile-${id++}`)
    let battle = world
    let bricks = plan.bricks
    const processed = new Set<string>()
    const wear = new WeakMap()
    let masonryCue
    for (let step = 0; step < 240; step += 1) {
      battle = stepWorldSimulation(battle, bricks, 0.1, plan.structures)
      const { destroyedIds, bursts } = resolveStructuralHitDestruction(bricks, plan.structures, battle.events, processed, battle.elapsedSeconds, wear)
      const burst = bursts.find((item: { masonry?: boolean; bricks: unknown[] }) => item.masonry && item.bricks.length >= 3)
      if (burst) masonryCue = { ...burst, destroyedIds: [...burst.destroyedIds] }
      if (destroyedIds.size) bricks = bricks.filter((brick: { id: string }) => !destroyedIds.has(brick.id))
    }
    return { plan: { ...plan, bricks }, world: { ...battle, paused: true }, prompt: plan.prompt, masonryCue, elapsed: battle.elapsedSeconds, removed: plan.bricks.length - bricks.length }
  })
  await fixturePage.close()
  expect(draft.world.entities).toHaveLength(200)
  expect(draft.removed).toBeGreaterThan(0)
  await page.addInitScript(snapshot => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    if (!localStorage.getItem('brick-flow-agent:workspace-draft:v1')) {
      localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(snapshot))
    }
  }, draft)
  await page.goto('./?preset=robot')
  await expect(page.getByRole('button', { name: '继续世界', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '全屏观战', exact: true }).click()
  let wideCamera: { position: number[]; target: number[] } | undefined
  if (closeView) {
    await expect(page.locator('.viewer [data-geometry-ready="true"]')).toBeAttached({ timeout: 20_000 })
    wideCamera = await page.evaluate(async impact => {
      const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
      const { _roots } = await import(entry.name)
      const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
      const { camera, controls, invalidate } = _roots.get(canvas)!.store.getState()
      const wide = { position: camera.position.toArray(), target: controls.target.toArray() }
      const heading = camera.position.clone().sub(controls.target)
      heading.y = 0
      heading.setLength(11)
      heading.y = 15
      controls.target.set(impact.x, impact.y + 1.5, impact.z)
      camera.position.copy(controls.target).add(heading)
      controls.update()
      invalidate()
      return wide
    }, draft.masonryCue!.impact)
  }
  const collectCpuProfile = process.env.CASTLE_PROFILE_TRACE === '1'
  const cpuSession = cpuSlowdown > 1 || collectCpuProfile ? await page.context().newCDPSession(page) : undefined
  await cpuSession?.send('Emulation.setCPUThrottlingRate', { rate: cpuSlowdown })
  if (collectCpuProfile) {
    await cpuSession!.send('Profiler.enable')
    await cpuSession!.send('Profiler.start')
  }
  await page.getByRole('button', { name: '继续世界', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停世界', exact: true })).toBeVisible()
  const metrics = await page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { gl, scene } = _roots.get(canvas)!.store.getState()
    const projectiles = scene.getObjectByName('combat-projectile-batch')
    const combatNumbers = scene.getObjectByName('world-combat-numbers')
    const actorBatch = scene.getObjectByName('world-unit-model-batch')
    const speechOverlay = document.querySelector('.world-entity-speech-overlay')
    const frames: number[] = []
    const calls: number[] = []
    const triangles: number[] = []
    let peakProjectileLayers = 0
    let peakCombatNumbers = 0
    let peakCombatNumberPages = 0
    let peakDistantUnits = 0
    let peakCulledUnits = 0
    let peakActionSpeechBubbles = 0
    let measureStorage = false
    let projectWrites = 0
    let compatibilityWrites = 0
    const put = IDBObjectStore.prototype.put
    const setItem = Storage.prototype.setItem
    IDBObjectStore.prototype.put = function (value, key) {
      if (measureStorage && this.name === 'project-content') projectWrites += 1
      if (measureStorage && key === 'workspace-draft:v1') compatibilityWrites += 1
      return put.call(this, value, key)
    }
    Storage.prototype.setItem = function (key, value) {
      if (measureStorage && key === 'brick-flow-agent:workspace-draft:v1') compatibilityWrites += 1
      return setItem.call(this, key, value)
    }
    const percentile = (values: number[], percentile: number) => values.sort((a, b) => a - b)[Math.ceil(values.length * percentile) - 1]
    await new Promise<void>(resolve => {
      let start = 0, previous = 0
      const sample = (now: number) => {
        if (!start) start = now
        if (now - start >= 1500 && previous > 0) {
          measureStorage = true
          frames.push(now - previous)
          calls.push(gl.info.render.calls)
          triangles.push(gl.info.render.triangles)
          const layers = projectiles?.children.filter((layer: { visible: boolean }) => layer.visible).length ?? 0
          peakProjectileLayers = Math.max(peakProjectileLayers, layers)
          const labelPages = combatNumbers?.children.filter((layer: { visible: boolean }) => layer.visible) ?? []
          peakCombatNumberPages = Math.max(peakCombatNumberPages, labelPages.length)
          peakCombatNumbers = Math.max(peakCombatNumbers, labelPages.reduce((sum: number, layer: { geometry: { instanceCount: number } }) =>
            sum + layer.geometry.instanceCount, 0))
          peakDistantUnits = Math.max(peakDistantUnits, actorBatch?.userData.distantUnits ?? 0)
          peakCulledUnits = Math.max(peakCulledUnits, actorBatch?.userData.culledUnits ?? 0)
          peakActionSpeechBubbles = Math.max(peakActionSpeechBubbles,
            speechOverlay?.querySelectorAll('[data-action-speech]').length ?? 0)
        }
        previous = now
        if (now - start < 8500) requestAnimationFrame(sample)
        else resolve()
      }
      requestAnimationFrame(sample)
    })
    IDBObjectStore.prototype.put = put
    Storage.prototype.setItem = setItem
    return {
      samples: frames.length, peakProjectileLayers, peakCombatNumbers, peakCombatNumberPages, peakDistantUnits, peakCulledUnits, peakActionSpeechBubbles,
      projectWrites, compatibilityWrites,
      medianFrameMs: percentile(frames, .5), p95FrameMs: percentile(frames, .95),
      medianDrawCalls: percentile(calls, .5), p95DrawCalls: percentile(calls, .95),
      medianTriangles: percentile(triangles, .5),
    }
  })
  if (collectCpuProfile) {
    const { profile } = await cpuSession!.send('Profiler.stop')
    await writeFile(testInfo.outputPath('battle-profile.cpuprofile'), JSON.stringify(profile))
  }
  await cpuSession?.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await cpuSession?.detach()
  expect(metrics.samples).toBeGreaterThan(5)
  expect(metrics.medianDrawCalls).toBeGreaterThan(0)
  expect(metrics.peakProjectileLayers).toBeGreaterThan(0)
  expect(metrics.peakProjectileLayers).toBeLessThanOrEqual(12)
  expect(metrics.peakCombatNumbers).toBeGreaterThan(10)
  expect(metrics.peakCombatNumberPages).toBeLessThan(metrics.peakCombatNumbers)
  expect(metrics.peakActionSpeechBubbles).toBeLessThanOrEqual(closeView ? 1 : 0)
  expect(metrics.projectWrites).toBeGreaterThan(0)
  expect(metrics.compatibilityWrites).toBe(0)
  expect(errors).toEqual([])
  await writeFile(testInfo.outputPath('battle-profile.json'), JSON.stringify({
    ...metrics, cpuSlowdown, closeView, elapsed: draft.elapsed, removed: draft.removed,
  }, null, 2))
  await page.screenshot({ path: testInfo.outputPath('castle-mid-battle.png') })
  if (wideCamera) {
    expect(metrics.peakCulledUnits).toBeGreaterThan(0)
    await page.getByRole('button', { name: '暂停世界', exact: true }).click()
    await page.evaluate(async wide => {
      const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
      const { _roots } = await import(entry.name)
      const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
      const { camera, controls, invalidate } = _roots.get(canvas)!.store.getState()
      camera.position.fromArray(wide.position)
      controls.target.fromArray(wide.target)
      controls.update()
      invalidate()
    }, wideCamera)
    await expect.poll(() => page.evaluate(async () => {
      const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
      const { _roots } = await import(entry.name)
      const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
      const actorBatch = _roots.get(canvas)?.store.getState().scene.getObjectByName('world-unit-model-batch')
      const ids = new Set<string>()
      actorBatch?.traverse((object: { userData: { entityIds?: string[] } }) => {
        for (const id of object.userData.entityIds ?? []) ids.add(id)
      })
      return { rendered: ids.size, culled: actorBatch?.userData.culledUnits }
    })).toEqual({ rendered: 200, culled: 0 })
    return
  }
  // Replay a real breach cue independently of the moment at which the browser receives a new breach.
  expect(draft.masonryCue).toBeDefined()
  await page.evaluate(async cue => {
    const root = new URL('./src/', location.href).href
    const { firstPersonHudStore } = await import(root + 'stores/firstPersonHudStore.ts')
    const burst = { ...cue, destroyedIds: new Set(cue.destroyedIds) }
    firstPersonHudStore.emitDebrisBurst(burst)
    firstPersonHudStore.emitDebrisBurst({ ...burst, impact: { ...burst.impact, x: burst.impact.x + 2 } })
  }, draft.masonryCue!)
  await expect.poll(() => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const dust = _roots.get(canvas)?.store.getState().scene.getObjectByName('siege-masonry-dust')
    if (!dust?.isInstancedMesh || dust.count < 4) return false
    const profile = dust.geometry.getAttribute('puffMasonryProfile')
    const animation = dust.geometry.getAttribute('puffAgeSeed')
    const activeRows = Array.from({ length: dust.count }, (_, index) => ({
      rise: profile.getZ(index), lift: profile.getW(index), age: animation.getX(index),
    })).filter(row => row.age >= .19 && row.age <= .6)
    return activeRows.filter(row => row.rise > 0 && row.lift === 0).length >= 2
      && activeRows.filter(row => row.rise > 0 && row.lift === 1).length >= 2
  }), { intervals: [30] }).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('castle-masonry-break.png') })

  // One long frame in eight should trigger adaptation even with a good average.
  const pixelRatio = () => page.locator('.viewer canvas').evaluate(canvas => {
    const element = canvas as HTMLCanvasElement
    return element.width / element.getBoundingClientRect().width
  })
  const distantUnits = () => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    return _roots.get(canvas)?.store.getState().scene.getObjectByName('world-unit-model-batch')?.userData.distantUnits
  })
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await expect.poll(pixelRatio).toBeGreaterThanOrEqual(0.99)
  const initialRatio = await pixelRatio()
  await page.getByRole('button', { name: '继续世界', exact: true }).click()
  await page.evaluate(() => {
    const request = window.requestAnimationFrame.bind(window)
    let frame = 0
    let previous = -1
    let sampledTime = performance.now()
    window.requestAnimationFrame = callback => request(now => {
      if (now !== previous) {
        previous = now
        sampledTime += ++frame % 8 === 0 ? 47 : 17
      }
      callback(sampledTime)
    })
  })
  await expect.poll(pixelRatio, { timeout: 12_000 }).toBeLessThan(initialRatio * .94)
  await expect.poll(distantUnits).toBeGreaterThan(0)
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await expect.poll(pixelRatio).toBeGreaterThanOrEqual(initialRatio - 0.01)
  await expect.poll(distantUnits).toBe(0)
  expect(errors).toEqual([])

  await expect.poll(() => page.evaluate(async ({ elapsed, brickCount }) => {
    const modulePath = new URL('./src/lib/projectStore.ts', location.href).href
    const { projectStore } = await import(/* @vite-ignore */ modulePath)
    const [index] = await projectStore.list()
    const { snapshot } = await projectStore.read(index.id)
    return {
      paused: snapshot.world.paused,
      advanced: snapshot.world.elapsedSeconds > elapsed,
      entities: snapshot.world.entities.length,
      damageRetained: snapshot.plan.bricks.length <= brickCount,
    }
  }, { elapsed: draft.elapsed, brickCount: draft.plan.bricks.length })).toEqual({
    paused: true, advanced: true, entities: 200, damageRetained: true,
  })
  await page.reload()
  await expect(page.getByRole('button', { name: '继续世界', exact: true })).toBeVisible()
  await expect(page.getByText('200 个活动单位', { exact: true })).toBeVisible()
})
