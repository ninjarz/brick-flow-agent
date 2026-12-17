import { expect as playwrightExpect, test, type Page } from '@playwright/test'
import type { WorldState } from '../../src/types/world'

test.describe.configure({ timeout: 180_000 })
const expect = playwrightExpect.configure({ timeout: 15_000 })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const action = (page: Page, name: string) => page.locator('.world-story-actions').getByRole('button', { name, exact: true })
const hud = (page: Page) => page.locator('.third-person-hud')
const pointerLocked = (page: Page) => page.evaluate(() => !!document.pointerLockElement)
const mode = (page: Page, value: string) => page.locator(`.first-person-mode-switch button[data-mode="${value}"]`)

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    performance.setResourceTimingBufferSize(4096)
    Reflect.set(window, 'handActions', 0)
    window.addEventListener('brick-flow-fp-hand-action', () => {
      Reflect.set(window, 'handActions', Reflect.get(window, 'handActions') + 1)
    })
  })
})

const start = async (page: Page, id: string) => {
  await page.goto('./?scenario=' + id)
  await button(page, '开始试演').click({ timeout: 45_000 })
  await expect(button(page, '游玩')).toHaveAttribute('aria-pressed', 'true')
}

const watch = async (page: Page, role: string) => {
  const roster = button(page, '单位名册')
  if (await roster.getAttribute('aria-expanded') !== 'true') await roster.click()
  await page.locator('.world-entity-roster-list button').filter({ hasText: role }).click()
  await expect(page.locator('.world-entity-editor')).toContainText(role)
  await page.locator('.world-entity-editor .first-person-watch-button').click()
  await expect(hud(page)).toHaveAttribute('data-mode', 'watch')
  await expect(mode(page, 'watch')).toHaveAttribute('aria-pressed', 'true')
  await expect(hud(page)).toHaveAttribute('data-actor-id', /.+/)
  await expect.poll(() => pointerLocked(page)).toBe(false)
  return (await hud(page).getAttribute('data-actor-id'))!
}

// Inspect the actual R3F camera and moving mesh, not the HUD's textual position.
const view = (page: Page) => page.evaluate(async () => {
  const entry = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))
  const canvas = document.querySelector('.viewer canvas')
  if (!entry || !canvas) return
  const { _roots } = await import(entry.name)
  const state = _roots.get(canvas)?.store.getState()
  if (!state) return
  const { position, fov } = state.camera
  const weapon = state.scene.getObjectByName('first-person-weapon')?.getObjectByName('weapon')
  const grip = weapon?.getWorldPosition(position.clone()).project(state.camera)
  const ship = state.scene.getObjectByName('world-voyage')
  return {
    x: position.x, y: position.y, z: position.z, fov, yaw: state.camera.rotation.y,
    pitch: state.camera.rotation.x,
    weaponInFrame: !!grip && Math.abs(grip.x) < 1 && Math.abs(grip.y) < 1 && Math.abs(grip.z) < 1,
    ship: ship && { x: ship.position.x, z: ship.position.z, bricks: ship.userData.brickIds?.length },
  }
})

const saved = (page: Page, actorId: string) => page.evaluate(async id => {
  const marker = JSON.parse(sessionStorage.getItem('brick-flow-agent:tab-play-run:v1') ?? 'null')
  if (!marker) return
  const path = new URL('./src/lib/browserStorage.ts', location.href).href
  const { readLargeStoredValue }: typeof import('../../src/lib/browserStorage') = await import(path)
  const run = await readLargeStoredValue<{ base: { world: WorldState }; live: { world: WorldState } }>(`play-run:v1:${marker.id}`)
  const world = run?.live.world
  const actor = world?.entities.find(candidate => candidate.id === id)
  if (!world || !actor) return
  return {
    paused: world.paused, x: actor.transform.x, y: actor.transform.y, z: actor.transform.z,
    facing: actor.transform.rotationRadians, phase: world.voyage?.phase,
    seconds: world.voyage?.elapsedSeconds, basePhase: run?.base.world.voyage?.phase,
    destination: world.voyage?.displacement,
    bricks: world.voyage?.brickIds.length, passenger: world.voyage?.passengerIds.includes(actor.id),
  }
}, actorId)

const settle = (page: Page) => page.evaluate(async () => {
  for (let i = 0; i < 6; i++) await new Promise(resolve => requestAnimationFrame(resolve))
})

test('first-person watching keeps the same eyes, ignores manual controls and follows a clicked story branch', async ({ page }) => {
  await start(page, 'scenario-border-tavern')
  await expect(action(page, '询问北路斥候')).toBeVisible({ timeout: 30_000 })
  const id = await watch(page, '罗兰')
  await expect.poll(async () => (await view(page))?.weaponInFrame).toBe(true)
  await expect.poll(async () => (await view(page))?.fov).toBe(76)
  const eyes = (await view(page))!
  await mode(page, 'control').click()
  await expect(hud(page)).toHaveAttribute('data-mode', 'control')
  await expect(hud(page)).toHaveAttribute('data-actor-id', id)
  await expect(page.locator('.third-person-hotbar')).toBeVisible()
  // The story prompt must remain clickable after changing modes.
  await expect.poll(() => pointerLocked(page)).toBe(false)
  await mode(page, 'watch').click()
  await expect(hud(page)).toHaveAttribute('data-mode', 'watch')
  await expect(hud(page)).toHaveAttribute('data-actor-id', id)
  await expect(page.locator('.third-person-hotbar, .third-person-relock-banner')).toHaveCount(0)
  await expect.poll(() => view(page)).toMatchObject({
    weaponInFrame: true,
    x: expect.closeTo(eyes.x, 2), y: expect.closeTo(eyes.y, 2), z: expect.closeTo(eyes.z, 2),
    yaw: expect.closeTo(eyes.yaw, 2), fov: 76,
  })

  await page.locator('.viewer canvas').click()
  await page.keyboard.down('w')
  await page.keyboard.down('d')
  await settle(page)
  await page.keyboard.up('w')
  await page.keyboard.up('d')
  await expect.poll(() => pointerLocked(page)).toBe(false)
  expect(await view(page)).toMatchObject({ x: expect.closeTo(eyes.x, 2), z: expect.closeTo(eyes.z, 2) })
  await expect.poll(() => saved(page, id)).toMatchObject({
    paused: false, x: expect.closeTo(eyes.x, 2), z: expect.closeTo(eyes.z, 2),
  })

  await action(page, '询问北路斥候').click()
  await expect(action(page, '下一句')).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => pointerLocked(page)).toBe(false)
  await action(page, '下一句').click()
  // Reclaim the mouse during the conversation. When the branching prompt
  // appears, the app must free it without an injected exitPointerLock().
  await mode(page, 'control').click()
  await page.locator('.third-person-relock-banner').click()
  await expect.poll(() => pointerLocked(page)).toBe(true)
  await expect(action(page, '邀请艾琳同行')).toBeVisible({ timeout: 45_000 })
  await expect.poll(() => pointerLocked(page)).toBe(false)
  await mode(page, 'watch').click()
  await expect(hud(page)).toHaveAttribute('data-mode', 'watch')
  await expect(action(page, '前往采石场查证')).toBeVisible()
  const before = (await view(page))!
  await action(page, '前往采石场查证').click()
  await expect(action(page, '对质黑岩使者')).toBeVisible({ timeout: 45_000 })
  await expect(hud(page)).toHaveAttribute('data-actor-id', id)
  await expect(hud(page)).toHaveAttribute('data-mode', 'watch')
  await expect.poll(() => pointerLocked(page)).toBe(false)
  await expect.poll(async () => {
    const after = await view(page)
    const body = await saved(page, id)
    if (!after || !body) return false
    return Math.hypot(after.x - before.x, after.z - before.z) > 1
      && Math.hypot(after.x - body.x, after.z - body.z) < .1
  }, { timeout: 15_000 }).toBe(true)
  expect(await page.evaluate(() => Reflect.get(window, 'handActions'))).toBe(0)
})

test('the Odyssey hero and hull sail together, resume the same passage on reload and reach the cave', async ({ page }, testInfo) => {
  test.slow() // Two full WebGL initializations and a live crossing on software-rendered CI.
  await start(page, 'scenario-odyssey-nostos')
  const status = page.getByTestId('world-voyage-status')
  const progress = status.locator('progress')
  const id = await watch(page, '奥德修斯')
  await action(page, '特洛伊整军出航').click()
  await expect(action(page, '下一句')).toBeVisible({ timeout: 30_000 })
  await testInfo.attach('departure', { body: JSON.stringify({ eyes: await view(page), actor: await saved(page, id) }), contentType: 'application/json' })
  await expect(status).toHaveAttribute('data-voyage-phase', 'boarding', { timeout: 90_000 })
  await expect(status).toHaveAttribute('data-voyage-phase', 'sailing', { timeout: 60_000 })
  await expect.poll(() => progress.evaluate((p: HTMLProgressElement) => p.position), { timeout: 30_000 }).toBeGreaterThan(.22)
  await button(page, '暂停世界').click()
  await expect.poll(() => saved(page, id)).toMatchObject({
    paused: true, phase: 'sailing', basePhase: 'idle', passenger: true,
  })
  const mid = (await saved(page, id))!
  expect(mid.bricks!).toBeGreaterThan(1)
  await expect.poll(() => view(page), { timeout: 15_000 }).toMatchObject({
    x: expect.closeTo(mid.x, 1), z: expect.closeTo(mid.z, 1), fov: 76, ship: { bricks: mid.bricks },
  })
  const offset = (await view(page))!.ship!
  await testInfo.attach('crossing', { body: JSON.stringify({ eyes: await view(page), actor: mid }), contentType: 'application/json' })
  expect(Math.hypot(offset.x, offset.z)).toBeGreaterThan(1)

  // A real reload: no event injection, test state or fast-forward.
  await page.reload()
  await expect(button(page, '游玩')).toHaveAttribute('aria-pressed', 'true', { timeout: 45_000 })
  await expect(status).toHaveAttribute('data-voyage-phase', 'sailing')
  await expect.poll(() => saved(page, id)).toEqual(mid)
  expect(await watch(page, '奥德修斯')).toBe(id)
  await expect.poll(() => view(page), { timeout: 15_000 }).toMatchObject({
    x: expect.closeTo(mid.x, 1), z: expect.closeTo(mid.z, 1), ship: offset,
  })
  await button(page, '开始试演').click()
  await expect(page.locator('.viewer [data-voyage-phase]')).toHaveAttribute('data-voyage-phase', 'docked', { timeout: 60_000 })
  await expect.poll(() => view(page), { timeout: 15_000 }).toMatchObject({
    ship: { x: expect.closeTo(mid.destination!.x, 1), z: expect.closeTo(mid.destination!.z, 1) },
  })
  const end = (await view(page))!.ship!
  expect(Math.hypot(end.x - offset.x, end.z - offset.z)).toBeGreaterThan(1)
  await expect(page.locator('.world-story-actions')).toContainText('献酒', { timeout: 150_000 })
  await expect(hud(page)).toHaveAttribute('data-actor-id', id)
  await expect(hud(page)).toHaveAttribute('data-mode', 'watch')
  await expect(status).toHaveCount(0)
  await expect.poll(() => pointerLocked(page)).toBe(false)
  await expect.poll(() => saved(page, id)).toMatchObject({ phase: 'docked', basePhase: 'idle' })
  await testInfo.attach('ashore', { body: JSON.stringify({ eyes: await view(page), actor: await saved(page, id) }), contentType: 'application/json' })
})
