import { expect, test } from '@playwright/test'
import type { createWorkspaceSession } from '../../src/lib/workspaceSession'
import type { WorldEntity } from '../../src/types/world'

test('shows common roster stats and restores the entire scenario for a replay', async ({ browser, baseURL, page }, testInfo) => {
  test.setTimeout(90000)
  const fixturePage = await browser.newPage()
  await fixturePage.goto(new URL('?preset=robot', baseURL).href)
  const draft = await fixturePage.evaluate(async (root) => {
    const { createDefaultWorldScenarios } = await import(root + 'src/data/worldScenarios.ts')
    const { startWorldScenario } = await import(root + 'src/lib/worldScenarioImport.ts')
    const asset = createDefaultWorldScenarios('zh-CN').find((item: { id: string }) => item.id === 'scenario-castle-siege')
    const { plan, world } = startWorldScenario(asset)
    world.paused = true
    world.elapsedSeconds = 98
    world.events = [{
      id: 'spectator-breach', timeSeconds: 97, type: 'brick-hit',
      actorId: world.entities[1].id, targetId: plan.bricks[1].id, impactPoint: { x: -25, y: 4, z: 14 },
    }]
    world.events.push(
      { id: 'spectator-heal', timeSeconds: 97.75, type: 'heal', actorId: world.entities[1].id, targetId: world.entities[2].id,
        impactPoint: { x: -24, y: 4, z: 15 } },
      { id: 'spectator-revive', timeSeconds: 97.8, type: 'revive', actorId: world.entities[1].id, targetId: world.entities[3].id,
        impactPoint: { x: -23, y: 4, z: 14 } },
      { id: 'spectator-lightning', timeSeconds: 97.9, type: 'attack', actorId: world.entities[1].id, targetId: world.entities[3].id,
        projectileKind: 'spell', origin: { x: 55, y: 9, z: 27 }, impactPoint: { x: 43, y: 12, z: 39 } },
    )
    world.events.push(...Array.from({ length: 8 }, (_, i) => ({
      id: `spectator-second-front-${i}`, timeSeconds: 100.6, type: 'structure-hit' as const,
      actorId: world.entities[1].id, projectileKind: 'stone' as const, impactPoint: { x: 30, y: 4, z: 14 },
    })))
    world.entities[0].health = 0
    world.entities[0].combat.totals = { damage: 99, healing: 0, defeats: 1 }
    world.entities[1].combat.totals = { damage: 42, healing: 20, defeats: 0 }
    const speechFixtures = [
      { message: 'combat-attack', text: '常规攻击喊话', expiresAtSeconds: 98.25 },
      { message: 'combat-victory', text: '击倒确认', expiresAtSeconds: 98.25 },
      { message: 'revive-success', text: '救援成功', expiresAtSeconds: 98.25 },
      { message: 'scenario-dialogue', text: '守住这条通道。', expiresAtSeconds: 98.25 },
    ] as const
    const speakers = world.entities.slice(12, 16) as WorldEntity[]
    speakers.forEach((entity, index) => {
      entity.transform = { ...entity.transform, x: -29 + index * 2.5, y: 4, z: 14 }
    })
    return {
      plan: { ...plan, bricks: plan.bricks.slice(1) }, world, prompt: plan.prompt,
      routineSpeaker: speakers[0].name,
      speechById: Object.fromEntries(speakers.map((entity, index) => [entity.id, speechFixtures[index]])),
    }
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
  // Speech is transient and intentionally discarded while hydrating a project.
  await page.addInitScript(() => performance.setResourceTimingBufferSize(5000))
  await page.route(/\/src\/hooks\/useWorkspace\.ts(?:\?.*)?$/, async route => {
    const response = await route.fetch()
    const source = await response.text()
    const anchor = 'const snapshot = useSyncExternalStore'
    expect(source).toContain(anchor)
    await route.fulfill({ response, body: source.replace(anchor, `window.siegeTestSession = session; ${anchor}`) })
  })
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
  await expect(roster.getByText('存活 199 / 200', { exact: true })).toBeVisible()
  await expect(rows).toHaveCount(200)
  await expect(rows.first().locator('.world-roster-score')).toHaveText('99')
  await expect(rows.first().locator('.world-roster-unit-info')).toContainText('生命 0/')
  await expect(rows.first().locator('.world-roster-score-fill')).toHaveCSS('width', await rows.first().getByRole('button', {name: /生命/}).evaluate(button => `${button.clientWidth}px`))
  await expect(rows.nth(1).locator('.world-roster-score')).toHaveText('42')
  await expect(rows.last().locator('.world-roster-score')).toHaveText('0')
  await page.screenshot({ path: testInfo.outputPath('unit-roster.png') })
  const teams = roster.getByRole('group', { name: '双方战况', exact: true })
  const blueTeam = teams.getByRole('button', { name: `蓝方 · 存活 ${blueCount - 1} / ${blueCount}`, exact: true })
  const redTeam = teams.getByRole('button', { name: `红方 · 存活 ${redCount} / ${redCount}`, exact: true })
  await expect(blueTeam).toBeVisible()
  await redTeam.click()
  await expect(faction).toHaveValue('red')
  await expect(redTeam).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(redCount)
  await expect(roster.getByText(`存活 ${redCount} / ${redCount}`, { exact: true })).toBeVisible()
  await faction.selectOption('neutral')
  await expect(roster.getByText('此阵营没有单位', { exact: true })).toBeVisible()
  await faction.selectOption('blue')
  await expect(blueTeam).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(blueCount)
  await expect(roster.getByText(`存活 ${blueCount - 1} / ${blueCount}`, { exact: true })).toBeVisible()
  await sort.selectOption('healing')
  await expect(rows.first().locator('.world-roster-score')).toHaveText('20')
  await expect(rows).toHaveCount(blueCount)
  await sort.selectOption('defeats')
  await expect(rows.first().locator('.world-roster-score')).toHaveText('1')
  await rows.first().getByRole('button', {name: /生命/}).click()
  const editor = page.locator('.world-entity-editor')
  await expect(editor).toBeVisible()
  await expect(roster).toBeVisible()
  await expect(faction).toHaveValue('blue')
  await expect(sort).toHaveValue('defeats')
  const rosterBounds = (await roster.boundingBox())!
  const detailBounds = (await editor.boundingBox())!
  expect(detailBounds.x + detailBounds.width).toBeLessThan(rosterBounds.x)
  await rows.nth(1).getByRole('button', {name: /生命/}).click()
  await expect(rows.nth(1).getByRole('button', {name: /生命/})).toHaveClass('active')
  await expect(roster).toBeVisible()
  await roster.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(editor).toBeVisible()
  expect((await editor.boundingBox())!.x).toBeGreaterThan(detailBounds.x)
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await fullscreen.click()
  await expect.poll(() => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const scene = _roots.get(canvas)?.store.getState().scene
    const sparks = scene?.getObjectByName('combat-spark-instances')
    const lightning = scene?.getObjectByName('lightning-impact-sparks')
    const lightningCore = scene?.getObjectByName('lightning-core')
    const firstSegment = lightningCore?.instanceMatrix.array
    return {
      supportEffects: scene?.getObjectByName('combat-ring-instances')?.count === 2
        && scene?.getObjectByName('combat-beam-instances')?.count === 1,
      sparkInstances: sparks?.isInstancedMesh ? sparks.count : 0,
      lightningSparks: lightning?.isInstancedMesh ? lightning.count : 0,
      lightningScaledForDistance: Boolean(firstSegment && Math.hypot(firstSegment[0], firstSegment[1], firstSegment[2]) > 0.05),
    }
  })).toEqual({ supportEffects: true, sparkInstances: 12, lightningSparks: 5, lightningScaledForDistance: true })
  await page.screenshot({ path: testInfo.outputPath('siege-skill-effects.png') })
  const battleFocus = page.getByRole('button', { name: '交战焦点', exact: true })
  await expect(battleFocus).toBeEnabled()
  await battleFocus.click()
  await expect(battleFocus).toHaveAttribute('aria-pressed', 'true')
  const orbitView = () => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { camera, controls } = _roots.get(canvas)!.store.getState()
    return {
      target: controls.target.toArray().map((value: number) => Math.round(value * 10) / 10),
      distance: Math.round(camera.position.distanceTo(controls.target) * 10) / 10,
    }
  })
  await expect.poll(orbitView).toEqual({ target: [-25, 5.5, 14], distance: 27 })
  await page.evaluate(speechById => {
    const { siegeTestSession } = window as Window & { siegeTestSession: ReturnType<typeof createWorkspaceSession> }
    siegeTestSession.setWorld(world => ({
      ...world,
      entities: world.entities.map(entity => speechById[entity.id] ? { ...entity, speech: speechById[entity.id] } : entity),
    }))
  }, draft.speechById)
  const speech = page.locator('.world-entity-speech-overlay')
  const milestone = speech.locator('[data-battle-milestone]')
  await expect(milestone).toHaveCount(1)
  await expect(milestone).toBeVisible()
  await expect(speech.getByText('守住这条通道。', { exact: true })).toBeVisible()
  await expect(speech.getByText('常规攻击喊话', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('siege-milestone-speech.png') })
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  await roster.getByRole('listitem').filter({ hasText: draft.routineSpeaker }).getByRole('button').first().click()
  await expect(speech.getByText('常规攻击喊话', { exact: true })).toBeVisible()
  await roster.getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('.world-entity-editor').getByRole('button', { name: '关闭', exact: true }).click()
  // Play reset restores the exact entry snapshot. Start with a full roster,
  // then inflict a casualty after entering play to exercise restoration.
  await page.evaluate(() => {
    const { siegeTestSession } = window as Window & { siegeTestSession: ReturnType<typeof createWorkspaceSession> }
    siegeTestSession.setWorld(world => ({ ...world, entities: world.entities.map(e => ({
      ...e, health: e.maxHealth, combat: { ...e.combat, totals: undefined },
    })) }))
  })
  await expect(page.getByText('200 个活动单位', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await page.evaluate(() => {
    const { siegeTestSession } = window as Window & { siegeTestSession: ReturnType<typeof createWorkspaceSession> }
    siegeTestSession.setWorld(world => ({ ...world, entities: world.entities.map((e,i) => i ? e : { ...e, health: 0 }) }))
  })
  await expect.poll(async () => (await orbitView()).target[0], { timeout: 15_000 }).toBeGreaterThan(25)
  await page.screenshot({ path: testInfo.outputPath('siege-follow-camera.png') })
  await page.locator('.viewer canvas').hover({ position: { x: 200, y: 250 } })
  await page.mouse.wheel(0, 120)
  await expect(battleFocus).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: '退出全屏', exact: true }).click()
  await page.getByRole('button', { name: '重置世界与建筑', exact: true }).click()
  await expect(page.getByText('200 个活动单位', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '继续', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  await expect(roster.getByText('存活 200 / 200', { exact: true })).toBeVisible()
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
  })).toBe(200)
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(page.getByRole('button', { name: '编辑', exact: true })).toHaveAttribute('aria-pressed', 'true')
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
  await editor.getByRole('button', { name: '高级设置' }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await page.getByRole('combobox', { name: '控制方式', exact: true }).selectOption('player')
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
  const unitName = await editor.locator('strong').first().innerText()
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await page.getByRole('button', { name: /^暂停(世界)?$/ }).click()
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  await rows.getByRole('button', { name: unitName + ' 生命', exact: false }).click()
  await roster.getByRole('button', { name: '关闭', exact: true }).click()
  await editor.getByLabel('指令类型', { exact: true }).selectOption({ label: '战斗推进' })
  await editor.getByLabel('指令目标', { exact: true }).selectOption({ index: 1 })
  await editor.getByRole('button', { name: '下达指令', exact: true }).click()
  await expect(editor.getByText('当前：战斗推进', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: '关闭', exact: true }).click()
  await expect.poll(hasSelectionBounds).toBe(false)
  await expect(page.getByRole('button', { name: '全屏观战', exact: true })).toBeVisible()
})

test('reports when all units on one team are down without altering the world', async ({ browser, baseURL, page }) => {
  const fixture = await browser.newPage()
  await fixture.goto(new URL('?preset=robot', baseURL).href)
  const draft = await fixture.evaluate(async (root) => {
    const { createEmptyWorldState, createWorldEntity } = await import(root + 'src/lib/worldEntity.ts')
    const { worldEntityDefinitionById } = await import(root + 'src/data/worldEntityDefinitions.ts')
    const { makeBrick } = await import(root + 'src/lib/planUtils.ts')
    const brick = makeBrick('brick-2x4', 'gray', 4, 0, 5)
    const plan = {
      id: 'roster-team-status', title: '双方战况', prompt: '', source: 'template-local', bricks: [brick],
      steps: [{ id: 'marker', title: 'Marker', description: '', brickIds: [brick.id] }],
    }
    const knight = worldEntityDefinitionById.get('knight')
    const blue = createWorldEntity(knight, { id: 'blue', factionId: 'blue', transform: { x: 0, z: 0 } })
    const red = createWorldEntity(knight, { id: 'red', factionId: 'red', transform: { x: 4, z: 0 } })
    return { plan, prompt: '', world: { ...createEmptyWorldState(plan.id), paused: true, entities: [blue, { ...red, health: 0 }] } }
  }, baseURL)
  await fixture.close()
  await page.addInitScript(data => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(data))
  }, draft)
  await page.goto('./?preset=robot')
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  const roster = page.getByRole('region', { name: '单位名册', exact: true })
  await expect(roster.getByRole('status')).toHaveText('红方已全员倒下')
  await expect(roster.getByRole('button', { name: '再战一场', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '游玩', exact: true })).toBeVisible()
})

test('announces a battle result in the common roster and replays from the opening snapshot', async ({ browser, baseURL, page }) => {
  const fixture = await browser.newPage()
  await fixture.goto(new URL('?preset=robot', baseURL).href)
  const draft = await fixture.evaluate(async (root) => {
    const { createEmptyWorldState, createWorldEntity } = await import(root + 'src/lib/worldEntity.ts')
    const { worldEntityDefinitionById } = await import(root + 'src/data/worldEntityDefinitions.ts')
    const plan = { id: 'battle-result-test', title: 'Battle', prompt: '', source: 'template-local', bricks: [], steps: [] }
    const knight = worldEntityDefinitionById.get('knight')
    const blue = createWorldEntity(knight, { id: 'blue', factionId: 'blue', transform: { x: 1, z: 2, rotationRadians: Math.PI / 2 } })
    const red = createWorldEntity(knight, { id: 'red', factionId: 'red', controller: 'player', transform: { x: 3.5, z: 2 } })
    blue.activeCommand = { type: 'attack', target: { kind: 'entity', id: red.id } }
    red.health = 1
    return { plan, prompt: '', world: { ...createEmptyWorldState(plan.id), paused: true, entities: [blue, red] } }
  }, baseURL)
  await fixture.close()
  await page.addInitScript(data => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(data))
  }, draft)
  await page.goto('./?preset=robot')
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  const rosterButton = page.getByRole('button', { name: '单位名册', exact: true })
  await expect(rosterButton).toHaveText('蓝方获胜', { timeout: 15000 })
  await rosterButton.click()
  const roster = page.getByRole('region', { name: '单位名册', exact: true })
  await expect(roster.getByRole('status')).toHaveText('蓝方获胜')
  await roster.getByRole('button', { name: '再战一场', exact: true }).click()
  await expect(roster.getByText('存活 2 / 2', { exact: true })).toBeVisible()
  await expect(rosterButton).toHaveText('单位名册')
})
