import { expect, test } from '@playwright/test'

test('display controls stay in the viewer across Edit and Play without saving the display settings', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    const ctx = CanvasRenderingContext2D.prototype
    const draw = ctx.fillText
    ctx.fillText = function (value, x, y, width?) {
      if (this.font.includes('PingFang') && /\p{Script=Han}/u.test(value)) {
        const state = window as Window & { localSceneLabelCount?: number }
        state.localSceneLabelCount = (state.localSceneLabelCount ?? 0) + 1
      }
      if (width === undefined) draw.call(this, value, x, y)
      else draw.call(this, value, x, y, width)
    }
  })
  const errors: string[] = []
  const externalFonts: string[] = []
  await page.route(/https:\/\/(?:cdn\.jsdelivr\.net|fonts\.gstatic\.com)\//, route => {
    externalFonts.push(route.request().url())
    return route.abort()
  })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (/Shader Error|VALIDATE_STATUS.*false/.test(m.text())) errors.push(m.text()) })
  await page.goto('./?scenario=scenario-border-tavern')
  const group = page.getByRole('group', { name: '显示效果' })
  const toggle = group.getByRole('button', { name: '光影', exact: true })
  const mode = group.locator('.scene-view-mode')
  const canvas = page.locator('.viewer [data-lighting]')
  await expect(canvas).toHaveAttribute('data-lighting', 'studio', { timeout: 30_000 })
  await expect.poll(() => page.evaluate(() => (window as Window & { localSceneLabelCount?: number }).localSceneLabelCount ?? 0)).toBeGreaterThan(0)
  await expect(page.locator('.topbar .scene-view-mode')).toHaveCount(0)
  await mode.click()
  await expect(mode).toContainText('无边框')
  await toggle.click()
  await expect(canvas).toHaveAttribute('data-shadow-mode', 'sun')
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(canvas).toHaveAttribute('data-lighting', 'studio')
  await toggle.click()
  await mode.click()
  await expect(mode).toContainText('结构 X 光')
  await expect(toggle).toBeDisabled()
  await mode.click()
  await expect(mode).toContainText('体素')
  await mode.click()
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
  await expect(toggle).toBeEnabled()
  await page.reload()
  await expect(canvas).toHaveAttribute('data-lighting', 'studio', { timeout: 30_000 })
  expect(errors).toEqual([])
  expect(externalFonts).toEqual([])
})

test('streaming detail does not cover the story, display effects or X-ray legend on a narrow viewer', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  let releaseDetails!: () => void
  const waitForDetails = new Promise<void>(resolve => { releaseDetails = resolve })
  await page.route(/brick-flow-visuals\/chunk-.*\.bin\.gz|ldrawGeneratedVisualChunks\//, async route => {
    await waitForDetails
    await route.abort()
  })
  try {
    await page.goto('./?scenario=scenario-journey-west-flaming-mountain')
    const effects = page.getByRole('group', { name: '显示效果' })
    const progress = page.locator('[role="progressbar"][data-refining]')
    const story = page.locator('.world-story-dock')
    const overlaps = async (other: typeof progress) => {
      const [a, b] = await Promise.all([progress.boundingBox(), other.boundingBox()])
      if (!a || !b) throw new Error('Expected two visible viewer overlays')
      return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    }
    await expect(progress).toBeVisible({ timeout: 30_000 })
    expect(await overlaps(page.getByRole('combobox', { name: '地标导览' }))).toBe(false)
    await page.getByRole('button', { name: '开始试演', exact: true }).click()
    await expect(story).toBeVisible()
    expect(await overlaps(story)).toBe(false)
    expect(await overlaps(effects)).toBe(false)
    const light = effects.getByRole('button', { name: '光影', exact: true })
    await light.click()
    await expect(light).toHaveAttribute('aria-pressed', 'true')
    const mode = effects.locator('.scene-view-mode')
    await mode.click()
    await mode.click()
    const legend = page.locator('.xray-legend')
    await expect(legend).toBeVisible()
    expect(await overlaps(legend)).toBe(false)
    releaseDetails()
    await expect(progress).toBeHidden({ timeout: 20_000 })
  } finally {
    releaseDetails()
  }
})
