import { expect, test, type Locator } from '@playwright/test'

const bounds = (dock: Locator) => dock.evaluate(node => {
  const rect = node.getBoundingClientRect()
  const viewer = node.closest('.viewer')!.getBoundingClientRect()
  return {
    x: rect.x, y: rect.y, width: rect.width,
    inside: rect.left >= viewer.left && rect.top >= viewer.top
      && rect.right <= viewer.right && rect.bottom <= viewer.bottom,
  }
})

test('dragging the story title keeps the actual dialogue, controls and reset usable', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1600, height: 960 })
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  // Exercise the actual dock and its grid in isolation: a running scenario
  // can advance past a choice while a slow GPU handles a synthetic drag.
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'application/javascript',
    body: "import './index.css'; import './App.css'",
  }))
  await page.goto('./')
  await page.evaluate(async () => {
    const fixturePath = '/brick-flow-agent/tests/e2e/fixtures/storyDockModules.ts'
    const { React, createRoot, WorldStoryDock, I18nProvider, createDefaultWorldScenarios } = await import(fixturePath)
    const hudPath = '/brick-flow-agent/src/components/FirstPersonHudOverlay.tsx'
    const { FirstPersonHudOverlay } = await import(hudPath)
    const asset = createDefaultWorldScenarios('zh-CN')[0]
    const host = document.createElement('div')
    host.className = 'viewer'
    host.style.cssText = 'position:fixed;inset:0'
    document.body.append(host)
    const root = createRoot(host)
    const render = (step: number, mode?: string) => root.render(React.createElement(I18nProvider, null,
      React.createElement(WorldStoryDock, {
        world: asset.world, bricks: [], structures: [], openRequest: 0,
        activeControlledEntityId: mode ? asset.world.entities[0].id : undefined,
        firstPersonWatching: mode === 'watch',
        storyActions: step ? [] : [{ id: 'start', label: '古寺启程', actorId: asset.world.entities[0].id, targetName: '唐三藏', command: { type: 'interact', target: { kind: 'entity', id: asset.world.entities[1].id } } }],
        dialogueEntry: step ? { scenario: asset.scenario, active: {
          generatedDialogue: [{ text: '一' }, { text: '二' }], lineIndex: step - 1,
        } } : undefined,
        onSelectReference: () => {},
        onStoryAction: () => { render(1); return true },
        onAdvanceDialogue: () => render(2),
      }),
      mode && React.createElement(FirstPersonHudOverlay, {
        controlledEntity: asset.world.entities[0], entities: asset.world.entities,
        watching: mode === 'watch', canControl: true, elapsedSeconds: 0,
        isPointerLocked: false, hotbar: [], hotbarIndex: 0,
      })))
    window.addEventListener('dock-mode', event => render(1, (event as CustomEvent).detail))
    render(0)
  })
  const dock = page.locator('.world-story-dock')
  const grip = dock.getByRole('button', { name: '移动剧情对话框' })
  const action = dock.getByRole('button', { name: /古寺启程/ })
  await expect(action).toBeVisible({ timeout: 30_000 })
  const origin = await bounds(dock)
  const drag = async (dx: number, dy: number) => {
    const rect = (await grip.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 3 })
    await page.mouse.up()
  }
  await drag(65, -80)
  const moved = await bounds(dock)
  expect(moved.x - origin.x).toBeCloseTo(65, 0)
  expect(moved.y - origin.y).toBeCloseTo(-80, 0)
  await action.click()
  await expect(dock.getByRole('button', { name: '下一句', exact: true })).toBeVisible({ timeout: 25_000 })
  expect((await bounds(dock)).y).toBeCloseTo(moved.y, 0)
  await dock.getByRole('button', { name: '折叠', exact: true }).click()
  await drag(-1800, -1100)
  expect((await bounds(dock)).inside).toBe(true)
  await dock.getByRole('button', { name: '展开', exact: true }).click()
  await drag(1800, 1100)
  expect((await bounds(dock)).inside).toBe(true)
  await grip.dblclick()
  await expect(dock).not.toHaveAttribute('data-moved')
  expect((await bounds(dock)).x).toBeCloseTo(origin.x, 0)
  await grip.press('ArrowUp')
  expect((await bounds(dock)).y).toBeCloseTo(origin.y - 16, 0)
  await grip.press('Home')
  for (const mode of ['watch', 'control']) {
    await page.evaluate(mode => window.dispatchEvent(new CustomEvent('dock-mode', { detail: mode })), mode)
    await expect(dock).toHaveAttribute('data-first-person')
    await expect.poll(async () => (await bounds(dock)).x).toBeLessThan(20)
    const left = await bounds(dock)
    expect(left.width).toBeLessThan(origin.width)
    await drag(85, -30)
    expect((await bounds(dock)).x - left.x).toBeCloseTo(85, 0)
    await grip.press('Home')
    expect((await bounds(dock)).x).toBeCloseTo(left.x, 0)
  }
  const status = page.locator('.first-person-status-bar')
  const hotbar = page.locator('.third-person-hotbar')
  const relock = page.locator('.third-person-relock-banner')
  const checkHud = async () => {
    await expect(status).toBeVisible()
    await expect(hotbar).toBeVisible()
    const bar = (await hotbar.boundingBox())!
    const prompt = (await relock.boundingBox())!
    expect(bar.y + bar.height).toBeLessThan(prompt.y)
    expect(prompt.y + prompt.height).toBeLessThan((await bounds(dock)).y)
  }
  await drag(500, -1300)
  await checkHud()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await bounds(dock)).inside).toBe(true)
  await checkHud()
  await page.setViewportSize({ width: 390, height: 430 })
  await expect(status).toBeHidden()
  await expect(hotbar).toBeHidden()
  await expect(grip).toBeVisible()
  await grip.press('Home')
  await expect(dock).not.toHaveAttribute('data-moved')
  await dock.getByRole('button', { name: '下一句', exact: true }).click()
  await expect(dock.getByText('对话 2/2')).toBeVisible()
})
