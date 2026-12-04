import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('profiles the 118-unit castle siege after the first breaches', async ({ browser, baseURL, page }, testInfo) => {
  test.setTimeout(90_000)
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
  expect(draft.world.entities).toHaveLength(118)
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
  await page.getByRole('button', { name: '继续世界', exact: true }).click()
  await expect(page.getByRole('button', { name: '暂停世界', exact: true })).toBeVisible()
  const metrics = await page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { gl, scene } = _roots.get(canvas)!.store.getState()
    const projectiles = scene.getObjectByName('combat-projectile-batch')
    const frames: number[] = []
    const calls: number[] = []
    let peakProjectileLayers = 0
    const percentile = (values: number[], percentile: number) => values.sort((a, b) => a - b)[Math.ceil(values.length * percentile) - 1]
    await new Promise<void>(resolve => {
      let start = 0, previous = 0
      const sample = (now: number) => {
        if (!start) start = now
        if (now - start >= 1500 && previous > 0) {
          frames.push(now - previous)
          calls.push(gl.info.render.calls)
          const layers = projectiles?.children.filter((layer: { visible: boolean }) => layer.visible).length ?? 0
          peakProjectileLayers = Math.max(peakProjectileLayers, layers)
        }
        previous = now
        if (now - start < 8500) requestAnimationFrame(sample)
        else resolve()
      }
      requestAnimationFrame(sample)
    })
    return {
      samples: frames.length, peakProjectileLayers,
      medianFrameMs: percentile(frames, .5), p95FrameMs: percentile(frames, .95),
      medianDrawCalls: percentile(calls, .5), p95DrawCalls: percentile(calls, .95),
    }
  })
  expect(metrics.samples).toBeGreaterThan(5)
  expect(metrics.medianDrawCalls).toBeGreaterThan(0)
  expect(metrics.peakProjectileLayers).toBeGreaterThan(0)
  expect(metrics.peakProjectileLayers).toBeLessThanOrEqual(12)
  expect(errors).toEqual([])
  await writeFile(testInfo.outputPath('battle-profile.json'), JSON.stringify({ ...metrics, elapsed: draft.elapsed, removed: draft.removed }, null, 2))
  await page.screenshot({ path: testInfo.outputPath('castle-mid-battle.png') })
  // Replay a real breach cue independently of the moment at which the browser receives a new breach.
  expect(draft.masonryCue).toBeDefined()
  await page.evaluate(async cue => {
    const root = new URL('./src/', location.href).href
    const { firstPersonHudStore } = await import(root + 'stores/firstPersonHudStore.ts')
    firstPersonHudStore.emitDebrisBurst({ ...cue, destroyedIds: new Set(cue.destroyedIds) })
  }, draft.masonryCue!)
  await expect.poll(() => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(resource => resource.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    return Boolean(_roots.get(canvas)?.store.getState().scene.getObjectByName('siege-masonry-dust'))
  }), { intervals: [30] }).toBe(true)

  // Give the animation monitor repeatable slow frame timestamps to verify both transitions.
  const pixelRatio = () => page.locator('.viewer canvas').evaluate(canvas => {
    const element = canvas as HTMLCanvasElement
    return element.width / element.getBoundingClientRect().width
  })
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await expect.poll(pixelRatio).toBeGreaterThanOrEqual(0.99)
  const initialRatio = await pixelRatio()
  await page.getByRole('button', { name: '继续世界', exact: true }).click()
  await page.evaluate(() => {
    const request = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = callback => request(now => callback(now * 2))
  })
  await expect.poll(pixelRatio, { timeout: 12_000 }).toBeLessThan(initialRatio * .94)
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await expect.poll(pixelRatio).toBeGreaterThanOrEqual(initialRatio - 0.01)
  expect(errors).toEqual([])

})
