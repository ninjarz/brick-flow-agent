import { expect, test } from '@playwright/test'

test('keeps worker snapshots for direct control, but not story and watch ticks', async ({ page, baseURL }) => {
  test.setTimeout(75_000)
  await page.route('**/worker-control-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.goto('./worker-control-fixture')
  const draft = await page.evaluate(async root => {
    const { createEmptyWorldState, createWorldEntity }: typeof import('../../src/lib/worldEntity') = await import(root + 'src/lib/worldEntity.ts')
    const { worldEntityDefinitionById }: typeof import('../../src/data/worldEntityDefinitions') = await import(root + 'src/data/worldEntityDefinitions.ts')
    const { makeBrick }: typeof import('../../src/lib/planUtils') = await import(root + 'src/lib/planUtils.ts')
    const brick = makeBrick('brick-2x4', 'gray', 5, 0, -8)
    const player = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'pilot', name: '测试主角', controller: 'player', factionId: 'blue' })
    const plan = { id: 'worker-control', title: '模拟传输验证', prompt: '', source: 'template-local', bricks: [brick],
      steps: [{ id: 'start', title: 'Start', description: '', brickIds: [brick.id] }] }
    return { plan, world: { ...createEmptyWorldState(plan.id), entities: [player] }, prompt: '' }
  }, baseURL)
  await page.addInitScript(state => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(state))
    const original = Worker.prototype.postMessage
    const sends: Array<{ id: number; previous?: number; x?: number; z?: number }> = []
    Reflect.set(window, 'simulationSends', sends)
    Worker.prototype.postMessage = function(message, options) {
      if (message?.world && message?.stepCount && message.requestId) {
        const player = message.world.snapshot?.entities.find((actor: { id: string }) => actor.id === 'pilot')
        sends.push({ id: message.requestId, previous: message.world.previousRequestId, x: player?.transform.x, z: player?.transform.z })
      }
      return original.call(this, message, options ?? [])
    }
  }, draft)
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const records = () => page.evaluate(() => Reflect.get(window, 'simulationSends') as Array<{ id: number; previous?: number; x?: number; z?: number }>)
  const offset = async () => (await records()).length
  const reusedAfter = async (cut: number) => (await records()).slice(cut).filter(row => row.previous === row.id - 1).length
  await page.goto('./?preset=robot&visual=lightweight')
  await button('游玩').click()
  await expect.poll(() => reusedAfter(0)).toBeGreaterThanOrEqual(3)
  const select = async () => {
    const roster = button('单位名册')
    if (await roster.getAttribute('aria-expanded') !== 'true') await roster.click()
    await page.locator('.world-entity-roster-list button').filter({ hasText: '测试主角' }).click()
  }
  await select()
  await button('第一人称观看').click()
  await expect(page.locator('.third-person-hud')).toHaveAttribute('data-mode', 'watch')
  let cut = await offset()
  await expect.poll(() => reusedAfter(cut)).toBeGreaterThanOrEqual(3)
  await page.locator('.first-person-mode-switch button[data-mode="control"]').click()
  await expect(page.locator('.third-person-hud')).toHaveAttribute('data-mode', 'control')
  const pointerLocked = () => page.evaluate(() => !!document.pointerLockElement)
  // Control may render after the mode click's transient activation. The real
  // canvas has an explicit click-to-lock fallback in that case.
  if (!await pointerLocked()) {
    const canvas = page.locator('.viewer canvas')
    const uncovered = await canvas.evaluate((el) => {
      const r = el.getBoundingClientRect()
      for (const [u, v] of [[.45,.55],[.55,.65],[.65,.45],[.35,.45]]) {
        const x = r.x + r.width * u, y = r.y + r.height * v
        if (document.elementFromPoint(x, y) === el) return { x, y }
      }
    })
    if (uncovered) await page.mouse.click(uncovered.x, uncovered.y)
  }
  await expect.poll(pointerLocked).toBe(true)
  cut = await offset()
  await page.keyboard.down('w')
  try {
    await expect.poll(async () => {
      const positions = (await records()).slice(cut).filter(row => row.x !== undefined)
      return new Set(positions.map(row => row.x!.toFixed(2) + ':' + row.z!.toFixed(2))).size
    }).toBeGreaterThan(2)
  } finally {
    await page.keyboard.up('w')
  }
  expect(await reusedAfter(cut)).toBe(0)
  await button('退出操控 (Esc)').evaluate((el: HTMLElement) => el.click())
  await expect(page.locator('.third-person-hud')).toHaveCount(0)
  await select()
  await button('第一人称观看').click()
  await expect(page.locator('.third-person-hud')).toHaveAttribute('data-mode', 'watch')
  cut = await offset()
  await expect.poll(() => reusedAfter(cut)).toBeGreaterThanOrEqual(3)
})
