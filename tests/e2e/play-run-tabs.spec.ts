import { expect, test, type Page } from '@playwright/test'
import type { WorkspaceSnapshot } from '../../src/lib/workspaceSession'

test.describe.configure({ timeout: 150_000 })

type Marker = { scope: string; id: string }
const marker = (page: Page) => page.evaluate((): Marker | null =>
  JSON.parse(sessionStorage.getItem('brick-flow-agent:tab-play-run:v1') ?? 'null'))

const progress = (page: Page, id: string) => page.evaluate(async key => {
  const path = '/brick-flow-agent/src/lib/browserStorage.ts'
  const { readLargeStoredValue }: typeof import('../../src/lib/browserStorage') = await import(path)
  const run = await readLargeStoredValue<{
    scope: string; base: WorkspaceSnapshot; live: Pick<WorkspaceSnapshot, 'world'>
  }>(`play-run:v1:${key}`)
  if (!run) return null
  return {
    scope: run.scope, paused: run.live.world.paused, elapsed: run.live.world.elapsedSeconds,
    baseline: run.base.world.elapsedSeconds, planId: run.base.plan.id, livePlanId: run.live.world.planId,
  }
}, id)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('a duplicated preview can resume and exit without overwriting the paused original', async ({ page, context }) => {
  await context.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?scenario=scenario-border-tavern')
  await button(page, '开始试演').click()
  await expect(button(page, '询问北路斥候')).toBeVisible({ timeout: 30_000 })
  await button(page, '暂停世界').click()
  const source = (await marker(page))!
  expect(source.scope).toBe('linked:scenario-border-tavern')
  await expect.poll(() => progress(page, source.id)).toMatchObject({ scope: source.scope, paused: true })
  const original = (await progress(page, source.id))!
  expect(original.livePlanId).toBe(original.planId)

  // An opener copies sessionStorage. Check the inherited marker before loading
  // the app: a plain context.newPage() would never exercise the contested ID.
  const [clone] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate(() => { window.open('about:blank', '_blank') }),
  ])
  expect(await marker(clone)).toEqual(source)
  await clone.goto(page.url())
  await expect(button(clone, '游玩')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await expect.poll(async () => {
    const id = (await marker(clone))?.id
    return Boolean(id && id !== source.id)
  }, { timeout: 15_000 }).toBe(true)
  const fork = (await marker(clone))!
  expect(fork.scope).toBe(source.scope)
  await expect.poll(() => progress(clone, fork.id), { timeout: 15_000 }).toEqual(original)
  await button(clone, '开始试演').click()
  await expect.poll(async () => (await progress(clone, fork.id))?.elapsed, { timeout: 20_000 }).toBeGreaterThan(original.elapsed)
  await button(clone, '退出并还原').click()
  await expect(button(clone, '退出并还原')).toHaveCount(0, { timeout: 30_000 })
  await expect.poll(() => marker(clone)).toBeNull()
  await expect.poll(() => progress(clone, fork.id)).toBeNull()
  await clone.close()

  expect(await marker(page)).toEqual(source)
  expect(await progress(page, source.id)).toEqual(original)
  await page.reload()
  await expect(button(page, '游玩')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await expect(button(page, '开始试演')).toBeVisible()
  await expect.poll(async () => progress(page, (await marker(page))!.id)).toEqual(original)
  await button(page, '退出并还原').click()
  await expect(button(page, '退出并还原')).toHaveCount(0, { timeout: 30_000 })
  await expect.poll(() => marker(page)).toBeNull()
})

test('a custom project resumes after refresh, resets to the opening pose and exits without overwriting the editor', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?preset=robot')
  const saved = page.locator('main[data-workspace-storage="saved"]')
  await expect(saved).toBeVisible({ timeout: 30_000 })

  // A small user project with an authored walk, not a linked built-in preview.
  const scene = {
    plan: {
      id: 'walk-test', title: '林中小径', prompt: '保留我的作品', source: 'template-local',
      bricks: [{ id: 'stone', brickId: 'brick-2x2', color: 'gray', pose: { xStud: 6, yStud: 0, zStud: 0, rotationQuarterTurns: 0 } }],
      steps: [{ id: 'first', title: '石块', description: '', brickIds: ['stone'] }],
    },
    world: {
      planId: 'walk-test', paused: true, entities: [{
        id: 'walker', name: '旅人', definitionId: 'knight', controller: 'player',
        transform: { x: 0, y: 0, z: -8, rotationRadians: 0 },
        activeCommand: { type: 'move', target: { kind: 'waypoint', id: 'point:0,0,10' } },
      }],
    },
  }
  await button(page, '作品与素材').click()
  await page.getByLabel('导入 JSON / LDraw').setInputFiles({
    name: 'trail.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)),
  })
  const title = page.getByLabel('当前作品名称', { exact: true })
  await expect(title).toHaveText(scene.plan.title)
  const project = () => page.evaluate(async () => {
    const path = '/brick-flow-agent/src/lib/projectStore.ts'
    const { projectStore }: typeof import('../../src/lib/projectStore') = await import(path)
    return (await projectStore.read((await projectStore.list())[0].id))!.snapshot
  })
  const currentRun = () => page.evaluate(async () => {
    const path = '/brick-flow-agent/src/lib/playRunLedger.ts'
    const { loadRun }: typeof import('../../src/lib/playRunLedger') = await import(path)
    const key = JSON.parse(sessionStorage.getItem('brick-flow-agent:tab-play-run:v1') ?? 'null')
    if (!key) return
    const run = await loadRun(key)
    return run?.snapshot.live
  })
  await expect.poll(async () => (await project()).plan.id).toBe(scene.plan.id)
  const opening = await project()
  expect(opening.world.entities[0].transform.z).toBe(-8)
  await button(page, '游玩').click()
  await expect.poll(async () => (await currentRun())?.world.entities[0].transform.z, { timeout: 30_000 }).toBeGreaterThan(-8)
  expect((await marker(page))?.scope).toMatch(/^project:/)
  const moving = (await currentRun())!
  expect(moving.world.paused).toBe(false)
  expect(moving.world.elapsedSeconds).toBeGreaterThan(0)

  // Reload mid-walk. The clock must keep advancing from the saved run, not
  // silently start a replacement playtest or return to the editor.
  await page.reload()
  await expect(button(page, '游玩')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await expect(button(page, '暂停世界')).toBeVisible()
  expect((await currentRun())!.world.elapsedSeconds).toBeGreaterThanOrEqual(moving.world.elapsedSeconds)
  await expect.poll(async () => (await currentRun())?.world.elapsedSeconds, { timeout: 30_000 })
    .toBeGreaterThan(moving.world.elapsedSeconds)
  await button(page, '暂停世界').click()
  await expect.poll(async () => (await currentRun())?.world.paused).toBe(true)
  expect((await currentRun())!.world.entities[0].transform.z).toBeGreaterThanOrEqual(moving.world.entities[0].transform.z)
  await button(page, '重置世界与建筑').click()
  await expect(page.locator('.world-simulation-toolbar').getByRole('button', { name: '开始', exact: true })).toBeVisible()
  await expect.poll(currentRun).toEqual(opening)
  expect(await project()).toEqual(opening)

  await button(page, '编辑').click()
  await expect.poll(() => marker(page)).toBeNull()
  await expect(saved).toBeVisible()
  await page.reload()
  await expect(button(page, '编辑')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await expect(title).toHaveText(scene.plan.title)
  expect(await project()).toEqual(opening)
})
