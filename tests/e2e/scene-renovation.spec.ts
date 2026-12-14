import { expect, test, type Page } from '@playwright/test'
import type { WorkspaceSnapshot } from '../../src/lib/workspaceSession'

const draft = (page: Page) => page.evaluate((): WorkspaceSnapshot | undefined => {
  const current = JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1') ?? 'null')
  if (!current?.plan) return
  // A successful undo changes the persistence timestamp, not the project.
  const { plan, world, prompt } = current
  return { plan, world, prompt }
})

test('the workshop compares Troy without editing and applies one reversible renovation', async ({ page }, testInfo) => {
  test.setTimeout(150_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  // Keep this regression focused on the actual comparison and structural
  // validation worker rather than downloading all detailed display meshes.
  await page.route(/\/chunk-\d+\.bin(?:-[\w-]+)?\.gz(?:\?|$)|\/ldrawGeneratedVisualChunks\/chunk-.*\.ts(?:\?|$)/,
    route => route.fulfill({ status: 404, body: 'Detailed visuals unavailable in this fixture' }))
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible({ timeout: 30_000 })
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click({ timeout: 15_000 })
  const openRenovation = async () => {
    await click('作品与素材')
    await click('建筑工坊')
    await click('局部改造')
  }
  await openRenovation()
  await expect(page.getByText(/仅支持从「当前作品」导入/)).toBeVisible()
  await click('当前作品')
  page.once('dialog', dialog => dialog.accept())
  await page.getByLabel('导入 JSON / LDraw').setInputFiles({
    name: 'troy.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'brick-flow-scene-spec/v1', spec: { scene: 'odyssey', edition: 'classic' } })),
  })
  await expect.poll(async () => (await draft(page))?.world.scenarioSource, { timeout: 60_000 }).toBe('file')
  const displayed = page.locator('.viewer [data-displayed-bricks]')
  await expect.poll(async () => Number(await displayed.getAttribute('data-displayed-bricks')), { timeout: 30_000 })
    .toBeGreaterThan(2_000)
  const before = (await draft(page))!
  const count = ({ plan }: WorkspaceSnapshot) => plan.structures!.find(item => item.id === 'struct-troy-shore')!.brickIds.length
  await openRenovation()
  const apply = page.getByRole('button', { name: '应用改造' })
  const compare = async () => {
    await click('生成对比')
    const issue = page.locator('.scene-renovation [role="alert"]')
    await expect(apply.or(issue)).toBeVisible({ timeout: 35_000 })
    await expect(issue).toHaveCount(0)
    await expect(apply).toBeEnabled()
  }
  await compare()
  await expect(page.getByRole('img', { name: '当前 · 经典版' }).locator('g')).toHaveCount(count(before))
  const proposed = await page.getByRole('img', { name: '改造后 · 扩建版' }).locator('g').count()
  expect(proposed).toBeGreaterThan(count(before))
  await expect(page.getByText(/已核验.*剧情锚点保持不变/)).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('renovation.png') })
  await click('取消对比')
  await expect(apply).toHaveCount(0)
  expect(await draft(page)).toEqual(before)
  await compare()
  await apply.click()
  await expect.poll(async () => count((await draft(page))!), { timeout: 30_000 }).toBe(proposed)
  const after = (await draft(page))!
  expect(after.world).toEqual(before.world)
  expect(after.prompt).toBe(before.prompt)
  expect(after.plan.id).toBe(before.plan.id)
  await click('撤销')
  await expect.poll(async () => count((await draft(page))!), { timeout: 30_000 }).toBe(count(before))
  expect(await draft(page)).toEqual(before)
  await click('重做')
  await expect.poll(async () => count((await draft(page))!), { timeout: 30_000 }).toBe(proposed)
  expect(await draft(page)).toEqual(after)
})
