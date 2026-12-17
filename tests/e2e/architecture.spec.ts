import { execFileSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'
import type { BuildPlan } from '../../src/types/bricks'

const compileViaStdio = (): { plan: BuildPlan; spec: { intent: string; scale: string; palette: string } } => {
  const requests = [
    { id: 1, method: 'initialize', params: {
      protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'editor-test', version: '1' },
    } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: {
      name: 'compile_architecture', arguments: { intent: '山门', scale: 'compact', palette: 'jade' },
    } },
  ]
  const output = execFileSync(process.execPath, ['server/architecture-mcp.mjs'], {
    input: requests.map(message => JSON.stringify({ jsonrpc: '2.0', ...message })).join('\n') + '\n',
    encoding: 'utf8', timeout: 30_000,
  })
  const response = output.trim().split('\n').map(line => JSON.parse(line)).find(message => message.id === 2)
  expect(response?.result?.isError).toBe(false)
  return response.result.structuredContent
}

const readDraft = (page: Page) => page.evaluate((): BuildPlan | undefined =>
  JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1') ?? 'null')?.plan,
)

test('World Scenes stays left of Architecture on desktop and narrow screens without changing the default', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?preset=robot')
  const dialog = page.getByRole('dialog', { name: '作品与素材' })
  const tabs = dialog.locator('.asset-kind-tabs button')
  for (const [width, height] of [[1366, 864], [390, 844]]) {
    await page.setViewportSize({ width, height })
    await page.getByRole('button', { name: '作品与素材', exact: true }).click()
    await expect(tabs).toHaveText(['当前作品', '模型', '世界场景', '建筑工坊'])
    await expect(tabs.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('.project-work-grid')).toBeVisible()
    const [, , world, workshop] = await tabs.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().toJSON()))
    expect(world.top).toBe(workshop.top)
    expect(world.right).toBeLessThanOrEqual(workshop.left)
    expect(workshop.right).toBeLessThanOrEqual(width)
    await tabs.nth(2).click()
    await expect(dialog.locator('.scenario-card').first()).toBeVisible()
    await tabs.nth(3).click()
    await expect(dialog.locator('.architecture-panel')).toBeVisible()
    if (process.env.VITE_ENABLE_RENOVATION_WORKSHOP !== '1') {
      await expect(dialog.getByRole('button', { name: '局部改造', exact: true })).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: '新建建筑', exact: true })).toHaveCount(0)
    }
    await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  }
})

test('MCP JSON opens a plan; the workshop adds a separate, undoable copy without losing roof IDs', async ({ page }) => {
  test.setTimeout(90_000)
  const { plan, spec } = compileViaStdio()
  const count = plan.bricks.length
  const roof = plan.structures![0].roofBrickIds!
  expect(roof.length).toBeGreaterThan(0)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible()
  const title = page.getByLabel('Current work title', { exact: true })
  const original = await title.innerText()
  const open = page.getByRole('button', { name: 'Work & Library', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Work & Library' })
  await open.click()
  await dialog.getByLabel('Import JSON / LDraw').setInputFiles({
    name: 'gate.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(plan)),
  })
  await expect(title).toHaveText(plan.title)
  await expect.poll(async () => (await readDraft(page))?.bricks.length).toBe(count)
  const imported = (await readDraft(page))!
  expect(imported.structures).toEqual(plan.structures)

  await open.click()
  await dialog.getByRole('button', { name: 'Architecture', exact: true }).click()
  await dialog.getByText('AI / MCP spec', { exact: true }).click()
  const input = dialog.getByLabel('Architecture JSON')
  const add = dialog.getByRole('button', { name: 'Add to canvas' })
  const preview = dialog.getByRole('img', { name: 'Building preview' })
  for (const invalid of ['{', '{"intent":"not-a-recipe"}']) {
    await input.fill(invalid)
    await expect(add).toBeDisabled()
    await expect(preview).toHaveCount(0)
  }
  await input.fill(JSON.stringify(spec))
  await expect(dialog.getByLabel('Building type')).toHaveValue('gate')
  await expect(dialog.getByLabel('Scale')).toHaveValue('compact')
  await expect(dialog.getByLabel('Palette')).toHaveValue('jade')
  await expect(preview.locator('g')).toHaveCount(count)
  await dialog.getByLabel('Hide roof (preview only)').check()
  await expect(preview.locator('g')).toHaveCount(count - roof.length)
  expect(await readDraft(page)).toEqual(imported)

  await add.click()
  await expect.poll(async () => (await readDraft(page))?.bricks.length, { timeout: 20_000 }).toBe(count * 2)
  const combined = (await readDraft(page))!
  expect(combined.bricks.slice(0, count)).toEqual(imported.bricks)
  expect(combined.structures).toHaveLength(2)
  const added = combined.structures![1]
  expect(added.id).not.toBe(imported.structures![0].id)
  expect(added.roofBrickIds).toHaveLength(roof.length)
  const addedIds = new Set(combined.bricks.slice(count).map(brick => brick.id))
  expect(new Set(combined.bricks.map(brick => brick.id)).size).toBe(count * 2)
  expect(added.roofBrickIds!.every(id => addedIds.has(id))).toBe(true)
  await page.getByLabel('Undo', { exact: true }).click()
  await expect.poll(() => readDraft(page)).toEqual(imported)
  await page.getByLabel('Undo', { exact: true }).click()
  await expect(title).toHaveText(original)
  await page.getByLabel('Redo', { exact: true }).click()
  await expect.poll(() => readDraft(page)).toEqual(imported)
})

test('a single planner response reaches the editor through generation validation and autosave', async ({ page }) => {
  test.setTimeout(60_000)
  const endpoint = 'https://planner.invalid/v1/chat/completions'
  const requests: string[] = []
  await page.addInitScript(endpoint => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'en-US')
    localStorage.setItem('brick-flow-agent:llm-config', JSON.stringify({
      modelName: 'fixture', endpoint, apiKey: 'fixture', requestMode: 'direct', buildMode: 'agentic',
    }))
  }, endpoint)
  // Only the provider is stubbed. The app must compile, validate and persist the actual building.
  await page.route(endpoint, route => {
    requests.push(route.request().postData() ?? '')
    const content = JSON.stringify({ semanticArchitecture: { intent: 'pavilion', scale: 'compact', palette: 'jade' } })
    return route.fulfill({ json: { choices: [{ message: { content } }] } })
  })
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible()
  const prompt = '造一座小型青玉凉亭'
  await page.getByPlaceholder(/Describe what to build/).fill(prompt)
  await page.getByRole('button', { name: 'Generate plan', exact: true }).click()
  await expect(page.getByLabel('Current work title', { exact: true })).toContainText('凉亭', { timeout: 30_000 })
  await expect.poll(async () => (await readDraft(page))?.source).toBe('llm')
  const generated = (await readDraft(page))!
  expect(generated.prompt).toBe(prompt)
  expect(generated.structures?.[0].roofBrickIds?.length).toBeGreaterThan(0)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toContain('semanticArchitecture')
  expect(requests[0]).toContain(prompt)
})
