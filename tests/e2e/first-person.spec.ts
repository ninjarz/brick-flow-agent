import { expect, test } from '@playwright/test'

test.beforeEach(async ({ baseURL, page }) => {
  await page.route('**/first-person-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.goto('./first-person-fixture')
  const draft = await page.evaluate(async (root) => {
    const { createEmptyWorldState, createWorldEntity } = await import(root + 'src/lib/worldEntity.ts')
    const { worldEntityDefinitionById } = await import(root + 'src/data/worldEntityDefinitions.ts')
    const { makeBrick } = await import(root + 'src/lib/planUtils.ts')
    const knight = worldEntityDefinitionById.get('knight')
    const archer = worldEntityDefinitionById.get('archer')
    const marker = makeBrick('brick-2x4', 'gray', 5, 0, -8)
    const plan = {
      id: 'first-person-framing', title: '近战视野验证', prompt: '', source: 'template-local', bricks: [marker],
      steps: [{ id: 'marker-step', title: 'Marker', description: '', brickIds: [marker.id] }],
    }
    const guard = { type: 'guard', target: { kind: 'waypoint', id: 'point:0,0,0' } }
    const guardKnight = createWorldEntity(knight, { id: 'player', name: '蓝方试跑', factionId: 'blue', transform: { x: 0, z: 0, rotationRadians: 0 } })
    const guardArcher = createWorldEntity(archer, { id: 'archer', name: '蓝方弓手', factionId: 'blue', transform: { x: -5, z: 0, rotationRadians: 0 } })
    const world = {
      ...createEmptyWorldState(plan.id), paused: true,
      entities: [
        { ...guardKnight, activeCommand: guard },
        { ...guardArcher, commandQueue: [guard] },
        ...['priest', 'mage', 'catapult'].map((role, index) => createWorldEntity(worldEntityDefinitionById.get(role), {
          id: role, name: role, controller: 'player', factionId: 'blue', transform: { x: -6 - index * 6, z: -7, rotationRadians: 0 },
        })),
        createWorldEntity(knight, { id: 'spell-direct', name: '闪电首目标', controller: 'player', factionId: 'red', transform: { x: -12, z: -2 } }),
        createWorldEntity(knight, { id: 'spell-splash', name: '闪电一跳', controller: 'player', factionId: 'red', transform: { x: -10, z: -2 } }),
        createWorldEntity(knight, { id: 'spell-second-hop', name: '闪电二跳', controller: 'player', factionId: 'red', transform: { x: -8, z: -2 } }),
        createWorldEntity(archer, { id: 'distant-target', name: '远距离靶标', controller: 'player', factionId: 'red', transform: { x: -5, z: 14 } }),
        createWorldEntity(knight, { id: 'opponent', name: '红方近敌', controller: 'player', factionId: 'red', transform: { x: 0, z: 1.85, rotationRadians: Math.PI } }),
      ],
    }
    return { plan, world, prompt: '' }
  }, baseURL)
  await page.addInitScript(initial => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    performance.setResourceTimingBufferSize(4096)
    Reflect.set(window, 'handsPlayed', 0)
    window.addEventListener('brick-flow-fp-hand-action', () => {
      Reflect.set(window, 'handsPlayed', Reflect.get(window, 'handsPlayed') + 1)
    })
    localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(initial))
  }, draft)
  await page.goto('./?preset=robot')

})

test('equips priest abilities under pointer lock without casting on selection', async ({ page }) => {
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  await page.locator('#world-entity-roster').getByRole('button', { name: /priest/ }).click()
  await page.getByRole('button', { name: /进入第一人称操控/ }).click()
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true)
  await expect(page.locator('.fp-equipped')).toHaveText('恢复')
  await expect(page.locator('[data-hotbar-skill="weapon"] .hotbar-index')).toHaveText('1')
  await page.keyboard.press('Digit3')
  await expect(page.locator('.fp-equipped')).toHaveText('复活')
  expect(await page.evaluate(() => Reflect.get(window, 'handsPlayed'))).toBe(0)
  await page.mouse.click(200, 200)
  await expect(page.locator('.fp-equipped')).toContainText('瞄准')
  await expect(page.locator('.hotbar-cooldown-sweep')).toHaveCount(0)
  await page.keyboard.press('Digit1')
  await expect(page.locator('.fp-equipped')).toHaveText('圣光法杖')
  await page.mouse.click(200, 200)
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'handsPlayed'))).toBe(1)
  await expect(page.locator('[data-hotbar-skill="weapon"] .hotbar-skill-cd')).toBeVisible()
  await expect(page.locator('[data-hotbar-skill="weapon"] .hotbar-skill-cd')).toHaveCount(0)
  await page.keyboard.press('Digit4')
  await expect(page.locator('.fp-equipped')).toHaveText('群体祈福')
  await page.mouse.click(200, 200)
  await expect(page.locator('[data-hotbar-skill="blessing"] .hotbar-skill-cd')).toBeVisible()
  await page.keyboard.down('Tab')
  await expect(page.locator('.fp-wheel')).toBeVisible()
  await expect(page.locator('.fp-choice')).toHaveCount(2)
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mousemove', { movementY: -70 })))
  await page.keyboard.up('Tab')
  await expect(page.locator('.fp-wheel')).toHaveCount(0)
  await expect(page.locator('.third-person-hotbar')).toHaveAttribute('data-mode', 'build')
  await page.keyboard.down('Tab')
  await page.evaluate(() => window.dispatchEvent(new MouseEvent('mousemove', { movementY: -70 })))
  await page.keyboard.up('Tab')
  await expect(page.locator('.third-person-hotbar')).toHaveAttribute('data-mode', 'combat')
})

test('frames first-person weapons and only animates attacks that deal damage', async ({ page }, testInfo) => {
  // Five rendered roles plus a full spectator/first-person round trip.
  test.setTimeout(90_000)
  const shaderErrors: string[] = []
  page.on('console', message => {
    if (message.type() === 'error' && /WebGLProgram|Shader Error/.test(message.text())) shaderErrors.push(message.text())
  })
  const framing = () => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')
    if (!entry || !canvas) return undefined
    const { _roots } = await import(entry.name)
    const camera = _roots.get(canvas)?.store.getState().camera
    if (!camera) return undefined
    camera.updateMatrixWorld()
    const projectY = (y: number, z: number) => camera.position.clone().set(0, y, z).project(camera).y
    return { fov: camera.fov, head: projectY(5.15, 1.85), weapon: projectY(3.2, 1.85), groundAhead: projectY(0, 5.8) }
  })
  const spectatorView = (move = false) => page.evaluate(async shouldMove => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { camera, controls } = _roots.get(canvas)!.store.getState()
    if (shouldMove) {
      controls.target.set(2, 3, -7)
      camera.position.set(16, 14, 8)
      controls.update()
    }
    const tuple = (vector: { toArray: () => number[] }) => vector.toArray().map(value => Math.round(value * 1000) / 1000)
    return { position: tuple(camera.position), target: tuple(controls.target), rotation: tuple(camera.quaternion) }
  }, move)
  const selectedRange = () => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const scene = _roots.get(canvas)?.store.getState().scene
    return {
      min: scene?.getObjectByName('world-unit-min-attack-range')?.geometry.parameters.outerRadius ?? null,
      max: scene?.getObjectByName('world-unit-attack-range')?.geometry.parameters.outerRadius ?? null,
    }
  })
  await expect.poll(async () => (await framing())?.fov).toBe(42)
  // First-person entry lives in Play. Pause at the opening pose so only the
  // controller under test can act, not autonomous units between clicks.
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  await page.getByRole('button', { name: '单位名册', exact: true }).click()
  await page.getByRole('button', { name: /蓝方试跑/ }).click()
  const viewBeforeControl = await spectatorView(true)
  await page.getByRole('button', { name: /进入第一人称操控/ }).click()
  const exit = page.getByRole('button', { name: '退出操控 (Esc)', exact: true })
  await expect(exit).toBeVisible()
  await expect.poll(async () => (await framing())?.fov).toBe(76)
  const combatView = await framing()
  expect(Math.abs(combatView!.head)).toBeLessThan(1)
  expect(Math.abs(combatView!.weapon)).toBeLessThan(1)
  expect(Math.abs(combatView!.groundAhead)).toBeLessThan(1)
  const equipment = () => page.evaluate(async () => {
    const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(entry.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { camera, scene } = _roots.get(canvas)!.store.getState()
    const viewmodel = scene.getObjectByName('first-person-weapon')
    if (!viewmodel) return undefined
    const names: string[] = []
    viewmodel.traverse((object: { name: string }) => names.push(object.name))
    const project = (name: string) => {
      const object = viewmodel.getObjectByName(name)
      if (!object) return undefined
      const origin = object.getWorldPosition(camera.position.clone()).project(camera)
      return { x: origin.x, y: origin.y }
    }
    return {
      hasBodyParts: names.some(name => /-(hand|sleeve|wrist)$/.test(name)),
      yaw: viewmodel.getObjectByName('weapon')?.rotation.y,
      weapon: project('weapon'),
      shield: project('shield'),
      controls: project('crew-handle'),
    }
  })
  await expect.poll(equipment).toMatchObject({
    hasBodyParts: false,
    weapon: { x: expect.closeTo(0.82, 1), y: expect.closeTo(-0.91, 1) },
    shield: { x: expect.closeTo(-0.82, 1), y: expect.closeTo(-0.87, 1) },
  })
  await page.screenshot({ path: testInfo.outputPath('first-person-combat.png') })

  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true)
  const attack = () => page.evaluate(() => {
    document.querySelector('.viewer canvas')?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
  })
  const swingCount = () => page.evaluate(() => Reflect.get(window, 'handsPlayed'))
  await attack()
  await expect.poll(swingCount).toBe(1)
  await expect(page.locator('.hotbar-cooldown-sweep')).toHaveCSS('animation-duration', '1.3s')
  await page.evaluate(async () => {
    for (let click = 0; click < 6; click += 1) {
      document.querySelector('.viewer canvas')?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
  })
  expect(await swingCount()).toBe(1)
  await page.waitForTimeout(1350)
  await attack()
  await expect.poll(swingCount).toBe(2)

  await page.evaluate(() => document.exitPointerLock?.())
  await exit.click()
  await expect.poll(async () => (await framing())?.fov).toBe(42)
  await expect.poll(spectatorView).toEqual(viewBeforeControl)
  await expect(page.getByRole('region', { name: '单位名册', exact: true })).toBeVisible()
  const opponent = page.getByRole('button', { name: /红方近敌/ })
  await expect(opponent).toContainText('生命 137/165')
  await page.getByRole('button', { name: /蓝方试跑/ }).click()
  const editor = page.locator('.world-entity-editor')
  await expect(editor).toContainText('当前：守卫')
  await expect(editor.locator('.world-entity-stats')).toContainText('规则自动控制')

  // Free look must rotate only the camera: this NPC stays on its guard order.
  await editor.getByRole('button', { name: '第一人称观看' }).click()
  await expect.poll(async () => (await framing())?.fov).toBe(76)
  const observed = await spectatorView()
  const canvas = (await page.locator('.viewer canvas').boundingBox())!
  const x = canvas.x + canvas.width / 2
  const y = canvas.y + canvas.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 80, y - 25, { steps: 4 })
  await page.mouse.up()
  const looked = await spectatorView()
  expect(looked.position).toEqual(observed.position)
  expect(looked.rotation).not.toEqual(observed.rotation)
  expect(await page.evaluate(() => !!document.pointerLockElement)).toBe(false)
  // Watching keeps the actor's equipment visible without accepting attacks.
  expect(await equipment()).toMatchObject({ hasBodyParts: false, weapon: { x: expect.any(Number) }, shield: { x: expect.any(Number) } })
  expect(await swingCount()).toBe(2)
  await page.keyboard.press('Escape')
  await expect.poll(spectatorView).toEqual(viewBeforeControl)
  await page.getByRole('button', { name: /蓝方试跑/ }).click()
  await expect(editor).toContainText('当前：守卫')
  await expect(editor.locator('.world-entity-stats')).toContainText('规则自动控制')
  await page.getByRole('button', { name: /蓝方弓手/ }).click()
  await expect.poll(selectedRange).toEqual({ min: null, max: 16 })
  await page.getByRole('button', { name: /进入第一人称操控/ }).click()
  await expect.poll(equipment).toMatchObject({
    hasBodyParts: false, yaw: Math.PI / 2, weapon: { y: expect.closeTo(-0.76, 1) },
  })
  await expect.poll(selectedRange).toEqual({ min: null, max: null })
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true)
  const archerSwings = await swingCount()
  await attack()
  await expect.poll(swingCount).toBe(archerSwings + 1)
  await expect(page.locator('#world-entity-roster button').filter({ hasText: '远距离靶标' })).toContainText('生命 100/110')
  await page.screenshot({ path: testInfo.outputPath('first-person-bow.png') })
  await page.keyboard.down('Tab')
  await expect(page.locator('.fp-wheel')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.keyboard.up('Tab')
  await expect(page.locator('.fp-wheel')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true)
  await expect.poll(equipment).toMatchObject({ weapon: { y: expect.closeTo(-0.74, 1) } })
  for (const role of ['priest', 'mage', 'catapult']) {
    await page.evaluate(() => document.exitPointerLock?.())
    await exit.click()
    const roster = page.locator('#world-entity-roster')
    if (role === 'priest') {
      await roster.getByRole('button', { name: /蓝方弓手/ }).click()
      await expect(editor).toContainText('当前：守卫')
      await expect(editor.locator('.world-entity-stats')).toContainText('规则自动控制')
    }
    await roster.getByRole('button', { name: new RegExp(role) }).click()
    if (role === 'mage') await expect.poll(selectedRange).toEqual({ min: null, max: 12 })
    if (role === 'catapult') {
      await expect.poll(selectedRange).toEqual({ min: 7.5, max: 18 })
      await expect(page.locator('.world-entity-editor')).toContainText('射程 7.5–18 格')
    }
    await page.getByRole('button', { name: /进入第一人称操控/ }).click()
    await expect.poll(equipment).toMatchObject({
      hasBodyParts: false,
      ...(role === 'catapult'
        ? { controls: { y: expect.closeTo(-0.91, 1) } }
        : { weapon: { y: expect.closeTo(-0.74, 1) } }),
    })
    await page.screenshot({ path: testInfo.outputPath(`first-person-${role}.png`) })
    if (role === 'mage') {
      const relock = page.locator('.third-person-relock-banner')
      if (await relock.isVisible()) await relock.click()
      await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true)
      const previousSwings = await swingCount()
      const arcCount = await page.evaluate(async () => {
        const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
        const { _roots } = await import(entry.name)
        const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
        const scene = _roots.get(canvas)!.store.getState().scene
        canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
        let highestCount = 0
        const deadline = performance.now() + 700
        while (highestCount < 3 && performance.now() < deadline) {
          await new Promise(resolve => requestAnimationFrame(resolve))
          scene.traverse((object: { name: string; userData: { arcCount?: number }; children: Array<{ name: string; count?: number }> }) => {
            if (object.name === 'lightning-batch' && object.userData.arcCount === 3) {
              if (object.children.length !== 3) throw new Error('Expected three instanced lightning layers')
              if (object.children.find(layer => layer.name === 'lightning-impact-sparks')?.count !== 15) {
                throw new Error('Expected five impact sparks per lightning arc')
              }
              highestCount = 3
            }
          })
        }
        return highestCount
      })
      expect(arcCount).toBe(3)
      await expect.poll(swingCount).toBe(previousSwings + 1)
      await expect(roster.locator('button').filter({ hasText: '闪电首目标' })).toContainText('生命 153/165')
      await expect(roster.locator('button').filter({ hasText: '闪电一跳' })).toContainText('生命 157/165')
      await expect(roster.locator('button').filter({ hasText: '闪电二跳' })).toContainText('生命 159/165')
    }
  }
  await page.evaluate(() => document.exitPointerLock?.())
  await exit.click()
  await expect.poll(spectatorView).toEqual(viewBeforeControl)
  expect(shaderErrors).toEqual([])
})

test('spends stamina only in motion, then recovers and preserves energy across control changes', async ({ page }, testInfo) => {
  test.setTimeout(60000)
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await page.getByRole('button', { name: '暂停世界', exact: true }).click()
  const enter = async () => {
    const roster = page.locator('#world-entity-roster')
    if (!await roster.isVisible()) await page.getByRole('button', { name: '单位名册', exact: true }).click()
    await roster.getByRole('button', { name: /priest/ }).click()
    await page.getByRole('button', { name: /进入第一人称操控/ }).click()
    await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(true)
  }
  await enter()
  const meter = page.getByRole('meter', { name: '体力' })
  const energy = async () => Number(await meter.getAttribute('aria-valuenow'))
  await page.keyboard.down('Shift')
  await expect(meter).toHaveAttribute('aria-valuenow', '100')
  await page.keyboard.down('s')
  await expect.poll(energy).toBeLessThan(65)
  await page.screenshot({ path: testInfo.outputPath('sprint.png') })
  await page.keyboard.up('s')
  await page.keyboard.up('Shift')
  const low = await energy()
  await expect.poll(energy).toBeGreaterThan(low + 2)
  await page.evaluate(() => document.exitPointerLock())
  await expect.poll(() => page.evaluate(() => !!document.pointerLockElement)).toBe(false)
  await page.keyboard.press('Escape')
  await expect(meter).toHaveCount(0)
  await enter()
  await expect.poll(energy).toBeLessThan(100)
})
