import { expect, test } from '@playwright/test'

test.describe.configure({ timeout: 120_000 })

test('the preview Start button enters Play and Exit restores the original workspace', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?scenario=scenario-border-tavern')
  const bar = page.locator('.scenario-playtest-bar')
  await bar.getByRole('button', { name: '开始试演' }).click()
  await expect(page.getByRole('button', { name: '游玩', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.world-story-actions')).toContainText('询问北路斥候', { timeout: 30_000 })
  await bar.getByRole('button', { name: '退出并还原' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.locator('main')).not.toHaveClass(/app-shell--play-mode/)
  await expect(page.locator('.workspace-work-title')).not.toContainText('灰鸦')
})

test('linked scene shows the current buildings before detail downloads and upgrades in place', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let held = false
  await page.route(/\/chunk-\d+(?:\.bin(?:-[\w-]+)?\.gz|\.ts)(?:\?|$)/, async route => {
    held = true
    await gate
    await route.continue()
  })
  const scene = page.locator('.viewer [data-geometry-ready]')
  const bar = page.locator('.scenario-playtest-bar')
  let count: string | null
  try {
    await page.goto('./?scenario=scenario-odyssey-nostos', { waitUntil: 'domcontentloaded' })
    await expect(bar).toContainText('奥德赛', { timeout: 30_000 })
    await expect.poll(() => held, { timeout: 30_000 }).toBe(true)
    await expect(scene.locator('canvas')).toBeVisible()
    await expect(scene).toHaveAttribute('data-geometry-ready', 'false')
    count = await scene.getAttribute('data-displayed-bricks')
    expect(Number(count)).toBeGreaterThan(3000)
    expect(requests.some(url => /\/(?:generatedObjAssets|BrickGlyph|editorAnalysisWorker)[.-]/.test(url))).toBe(false)
    const toolbar = (await page.locator('.topbar-toolbars').boundingBox())!
    expect((await bar.boundingBox())!.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height)
  } finally {
    release()
  }
  await expect(scene).toHaveAttribute('data-geometry-ready', 'true', { timeout: 60_000 })
  expect(await scene.getAttribute('data-displayed-bricks')).toBe(count)
  await expect(page.locator('.scene-loading-progress[data-refining]')).toBeHidden()
})
