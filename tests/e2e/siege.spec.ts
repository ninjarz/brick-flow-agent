import { expect, test } from '@playwright/test'

test('shows common roster stats and restores the entire scenario for a replay', async ({ browser, baseURL, page }, testInfo) => {
  const fixturePage = await browser.newPage()
  await fixturePage.goto(new URL('?preset=robot', baseURL).href)
  const draft = await fixturePage.evaluate(async (root) => {
    const { createDefaultWorldScenarios } = await import(root + 'src/data/worldScenarios.ts')
    const { startWorldScenario } = await import(root + 'src/lib/worldScenarioImport.ts')
    const asset = createDefaultWorldScenarios('zh-CN').find((item: { id: string }) => item.id === 'scenario-castle-siege')
    const { plan, world } = startWorldScenario(asset)
    world.paused = true
    world.elapsedSeconds = 98
    world.entities[0].health = 0
    world.entities[0].combat.totals = { damage: 99, healing: 0, defeats: 1 }
    world.entities[1].combat.totals = { damage: 42, healing: 20, defeats: 0 }
    return { plan: { ...plan, bricks: plan.bricks.slice(1) }, world, prompt: plan.prompt }
  }, baseURL)
  await fixturePage.close()
  const redCount = draft.world.entities.filter(({ factionId }: { factionId: string }) => factionId === 'red').length
  const blueCount = draft.world.entities.filter(({ factionId }: { factionId: string }) => factionId === 'blue').length
  await page.addInitScript(draft => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    if (!localStorage.getItem('brick-flow-agent:workspace-draft:v1')) {
      localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(draft))
    }
  }, draft)
  await page.goto('./?preset=robot')
  await expect(page.getByRole('region', { name: '城堡攻防', exact: true })).toHaveCount(0)
  const fullscreen = page.getByRole('button', { name: '全屏观战', exact: true })
  await expect(fullscreen.locator('xpath=following-sibling::*')).toHaveCount(0)
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  const roster = page.getByRole('region', { name: '单位名册', exact: true })
  const list = roster.getByRole('list', { name: '单位名册', exact: true })
  const rows = list.getByRole('listitem')
  const faction = roster.getByRole('combobox', { name: '阵营', exact: true })
  const sort = roster.getByRole('combobox', { name: '排序指标', exact: true })
  await expect(roster.getByText('存活 117 / 118', { exact: true })).toBeVisible()
  await expect(rows).toHaveCount(118)
  await expect(rows.first().locator('.world-roster-score')).toHaveText('99')
  await expect(rows.first().locator('.world-roster-unit-info')).toContainText('生命 0/')
  await expect(rows.first().locator('.world-roster-score-fill')).toHaveCSS('width', await rows.first().getByRole('button').evaluate(button => `${button.clientWidth}px`))
  await expect(rows.nth(1).locator('.world-roster-score')).toHaveText('42')
  await expect(rows.last().locator('.world-roster-score')).toHaveText('0')
  await page.screenshot({ path: testInfo.outputPath('unit-roster.png') })
  await faction.selectOption('red')
  await expect(rows).toHaveCount(redCount)
  await expect(roster.getByText(`存活 ${redCount} / ${redCount}`, { exact: true })).toBeVisible()
  await faction.selectOption('neutral')
  await expect(roster.getByText('此阵营没有单位', { exact: true })).toBeVisible()
  await faction.selectOption('blue')
  await expect(rows).toHaveCount(blueCount)
  await expect(roster.getByText(`存活 ${blueCount - 1} / ${blueCount}`, { exact: true })).toBeVisible()
  await sort.selectOption('healing')
  await expect(rows.first().locator('.world-roster-score')).toHaveText('20')
  await expect(rows).toHaveCount(blueCount)
  await sort.selectOption('defeats')
  await expect(rows.first().locator('.world-roster-score')).toHaveText('1')
  await rows.first().getByRole('button').click()
  const editor = page.locator('.world-entity-editor')
  await expect(editor).toBeVisible()
  await expect(roster).toBeVisible()
  await expect(faction).toHaveValue('blue')
  await expect(sort).toHaveValue('defeats')
  const rosterBounds = (await roster.boundingBox())!
  const detailBounds = (await editor.boundingBox())!
  expect(detailBounds.x + detailBounds.width).toBeLessThan(rosterBounds.x)
  await rows.nth(1).getByRole('button').click()
  await expect(rows.nth(1).getByRole('button')).toHaveClass('active')
  await expect(roster).toBeVisible()
  await roster.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(editor).toBeVisible()
  expect((await editor.boundingBox())!.x).toBeGreaterThan(detailBounds.x)
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '重置世界与建筑', exact: true }).click()
  await expect(page.getByText('118 个活动单位', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  await expect(roster.getByText('存活 118 / 118', { exact: true })).toBeVisible()
  await expect(rows.first().locator('.world-roster-score')).toHaveText('0')
  await roster.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '全屏观战', exact: true }).click()
  await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))
    const canvas = document.querySelector('.viewer canvas')
    if (!(canvas instanceof HTMLCanvasElement) || !entry) return 0
    const { _roots } = await import(entry.name)
    const scene = _roots.get(canvas)?.store.getState().scene
    const ids = new Set<string>()
    scene?.traverse((object: { userData: { entityIds?: string[] } }) => {
      for (const id of object.userData.entityIds ?? []) ids.add(id)
    })
    return ids.size
  })).toBe(118)
  const target = await page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { scene, camera, raycaster, pointer } = _roots.get(canvas).store.getState()
    const { x, y, width, height } = canvas.getBoundingClientRect()
    const sample = pointer.clone()
    for (let v = .82; v > .38; v -= .025) {
      for (let u = .83; u > .59; u -= .025) {
        raycaster.setFromCamera(sample.set(u * 2 - 1, 1 - v * 2), camera)
        const nearest = raycaster.intersectObjects(scene.children).find(
          (hit: { object: { isMesh?: boolean; visible: boolean } }) => hit.object.isMesh && hit.object.visible,
        )
        if (nearest?.instanceId !== undefined && nearest.object.userData.entityIds) {
          return { x: x + u * width, y: y + v * height }
        }
      }
    }
    return undefined
  })
  expect(target).toBeDefined()
  await page.mouse.click(target!.x, target!.y)
  await expect(editor).toBeVisible()
  const hasSelectionBounds = () => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { scene } = _roots.get(canvas).store.getState()
    const outline = scene.getObjectByName('world-unit-selection-bounds')
    return Boolean(outline?.scale.y > 0 && outline?.children.length)
  })
  await expect.poll(hasSelectionBounds).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('siege-battle.png') })
  await editor.getByRole('combobox', { name: '控制方式', exact: true }).selectOption('player')
  await editor.getByLabel('指令类型', { exact: true }).selectOption({ label: '战斗推进' })
  await editor.getByLabel('指令目标', { exact: true }).selectOption({ index: 1 })
  await editor.getByRole('button', { name: '下达指令', exact: true }).click()
  await expect(editor.getByText('当前：战斗推进', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await expect.poll(hasSelectionBounds).toBe(false)
  await page.getByRole('button', { name: '退出全屏', exact: true }).click()
  await expect(page.getByRole('button', { name: '全屏观战', exact: true })).toBeVisible()
})
