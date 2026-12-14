import { expect, test, type Page } from '@playwright/test'
import type { WorkspaceSnapshot } from '../../src/lib/workspaceSession'

const readDraft = (page: Page) => page.evaluate((): WorkspaceSnapshot | undefined =>
  JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1') ?? 'null'),
)

const importScene = async (page: Page, data: unknown, accept: boolean) => {
  await page.getByRole('button', { name: '作品与素材', exact: true }).click()
  const dialog = page.waitForEvent('dialog', { timeout: 60_000 })
  const upload = page.getByLabel('导入 JSON / LDraw').setInputFiles({
    name: 'scene.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  const prompt = await dialog
  const message = prompt.message()
  if (accept) await prompt.accept()
  else await prompt.dismiss()
  await upload
  expect(message).toContain('替换当前画布和世界')
}

test('a raw world file asks before replacing the project, keeps interaction IDs and opens its playable storyline', async ({ page, baseURL }) => {
  test.setTimeout(150_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible({ timeout: 30_000 })
  const asset = await page.evaluate(async root => {
    const { createDefaultWorldScenarios }: typeof import('../../src/data/worldScenarios') = await import(root + 'src/data/worldScenarios.ts')
    const scene = createDefaultWorldScenarios('zh-CN').find(item => item.id === 'scenario-border-tavern')!
    scene.plan.title = '重建后的灰鸦酒馆'
    scene.plan.bricks.push({
      id: 'story-chest', brickId: 'minecraft-chest', color: 'brown',
      pose: { xStud: 30, yStud: 0, zStud: 0, rotationQuarterTurns: 0 },
      voxelState: { storyContents: [{ id: 'note', title: '手记', description: '酒馆的第二条线索' }] },
    })
    scene.plan.steps.push({ id: 'evidence', title: '手记', description: '', brickIds: ['story-chest'] })
    return scene
  }, baseURL)
  const title = page.getByLabel('当前作品名称', { exact: true })
  const original = await title.innerText()
  await importScene(page, asset, false)
  await expect(title).toHaveText(original)
  await importScene(page, asset, true)
  await expect(title).toHaveText(asset.plan.title, { timeout: 30_000 })
  await expect.poll(async () => (await readDraft(page))?.plan?.title, { timeout: 30_000 }).toBe(asset.plan.title)
  const loaded = (await readDraft(page))!
  expect(loaded.world.scenarioAssetId).toBe(asset.id)
  expect(loaded.world.scenarios.map(story => story.id)).toEqual([asset.scenario!.id, ...asset.additionalScenarios!.map(story => story.id)])
  expect(loaded.world.entities.map(entity => entity.id)).toEqual(asset.world.entities.map(entity => entity.id))
  expect(loaded.plan.structures).toEqual(asset.plan.structures)
  expect(loaded.plan.bricks.at(-1)?.voxelState?.storyContents?.[0]?.id).toBe('note')
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(page.locator('.world-story-actions')).toContainText('询问北路斥候', { timeout: 30_000 })
  await page.getByRole('button', { name: '重置世界与建筑', exact: true }).click()
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(title).toHaveText(asset.plan.title)
})

test('a versioned MCP scene recipe compiles locally, without replacing the project on invalid input', async ({ page }) => {
  test.setTimeout(180_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible({ timeout: 30_000 })
  const title = page.getByLabel('当前作品名称', { exact: true })
  const original = await title.innerText()
  const format = 'brick-flow-scene-spec/v1'
  await page.getByRole('button', { name: '作品与素材', exact: true }).click()
  await page.getByLabel('导入 JSON / LDraw').setInputFiles({
    name: 'invalid.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format, spec: { scene: 'unknown' } })),
  })
  await expect(page.getByText(/场景参数有误.*Unknown scene/)).toBeVisible({ timeout: 20_000 })
  await expect(title).toHaveText(original)
  await page.getByRole('alert').getByRole('button', { name: '关闭' }).click()
  await importScene(page, { format, spec: { scene: 'odyssey', edition: 'expanded' } }, true)
  await expect(title).toContainText('奥德赛', { timeout: 60_000 })
  await expect.poll(async () => (await readDraft(page))?.world?.scenarios?.length, { timeout: 45_000 }).toBe(5)
  const loaded = (await readDraft(page))!
  expect(loaded.plan.structures?.some(structure => structure.id === 'struct-ithaca-port')).toBe(true)
  expect(loaded.world.entities.some(entity => entity.id === 'od-odysseus')).toBe(true)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(title).toHaveText(original, { timeout: 30_000 })
})

test('a direct scenario preview does not replace the project in another tab', async ({ page, context, baseURL }) => {
  test.setTimeout(120_000)
  await context.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible({ timeout: 30_000 })
  const original = (await readDraft(page))!.plan.title
  const preview = await context.newPage()
  try {
    await preview.goto(new URL('?scenario=scenario-odyssey-nostos', baseURL).href)
    const title = preview.getByLabel('当前作品名称', { exact: true })
    await expect(title).toContainText('奥德赛', { timeout: 30_000 })
    const restore = preview.getByRole('button', { name: '退出并还原', exact: true })
    await expect(restore).toBeVisible()
    expect((await readDraft(page))?.plan.title).toBe(original)
    await restore.click()
    await expect(title).toHaveText(original, { timeout: 20_000 })
    expect((await readDraft(preview))?.plan.title).toBe(original)
  } finally {
    await preview.close()
  }
})

test('a selective MCP rebuild imports only the named landmark and can be undone', async ({ page }) => {
  test.setTimeout(150_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  // The precise models are tested separately; the rebuilt scene must be usable without them.
  await page.route(/\/chunk-\d+\.bin(?:-[\w-]+)?\.gz(?:\?|$)/, route => route.abort())
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible({ timeout: 30_000 })
  const title = page.getByLabel('当前作品名称', { exact: true })
  const original = await readDraft(page)
  expect(original?.plan).toBeDefined()
  const recipe = {
    format: 'brick-flow-scene-spec/v1',
    spec: { scene: 'odyssey', edition: 'expanded', rebuild: { target: 'struct-troy-shore', variant: 'classic' } },
  }
  await importScene(page, recipe, false)
  await expect(title).toHaveText(original!.plan.title)
  await expect.poll(async () => (await readDraft(page))?.plan.id).toBe(original!.plan.id)
  await importScene(page, recipe, true)
  await expect(title).toContainText('奥德赛', { timeout: 60_000 })
  await expect.poll(async () => (await readDraft(page))?.world?.scenarios?.length, { timeout: 40_000 }).toBe(5)
  const loaded = (await readDraft(page))!
  const counts = new Map(loaded.plan.structures?.map(s => [s.id, s.brickIds.length]))
  // Classic Troy's 161-part geometry, but the expansion around it remains installed.
  expect(counts.get('struct-troy-shore')).toBe(161)
  expect(counts.get('struct-aeaea')).toBe(276)
  expect(counts.has('struct-ithaca-port')).toBe(true)
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(page.locator('.world-story-actions')).toContainText('特洛伊整军出航', { timeout: 30_000 })
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(title).toHaveText(original!.plan.title, { timeout: 30_000 })
})
