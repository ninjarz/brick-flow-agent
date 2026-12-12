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
  const state = toggle.locator('.scene-lighting-state')
  const mode = group.locator('.scene-view-mode')
  const canvas = page.locator('.viewer [data-lighting]')
  await expect(canvas).toHaveAttribute('data-lighting', 'studio', { timeout: 30_000 })
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await expect.poll(() => page.evaluate(() => (window as Window & { localSceneLabelCount?: number }).localSceneLabelCount ?? 0)).toBeGreaterThan(0)
  await expect(page.locator('.topbar .scene-view-mode')).toHaveCount(0)
  await expect(state).toBeVisible()
  await expect(state).toHaveText('关')
  await mode.click()
  await expect(mode).toContainText('无边框')
  await toggle.click()
  await expect(canvas).toHaveAttribute('data-shadow-mode', 'sun')
  await expect(canvas).toHaveAttribute('data-ground', 'stage')
  await expect(state).toHaveText('开')
  await expect(toggle).toHaveAccessibleDescription(/标准照明/)
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas).toHaveAttribute('data-ground', 'stage')
  await toggle.click()
  await expect(canvas).toHaveAttribute('data-lighting', 'studio')
  await expect(state).toHaveText('关')
  await toggle.press('Enter')
  await expect(state).toHaveText('开')
  await mode.click()
  await expect(mode).toContainText('结构 X 光')
  await expect(toggle).toBeDisabled()
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await expect(state).toHaveText('暂停')
  await expect(toggle).toHaveAccessibleDescription(/恢复之前的设置/)
  await mode.click()
  await expect(mode).toContainText('体素')
  await mode.click()
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
  await expect(canvas).toHaveAttribute('data-ground', 'stage')
  await expect(toggle).toBeEnabled()
  await expect(state).toHaveText('开')
  await page.reload()
  await expect(canvas).toHaveAttribute('data-lighting', 'studio', { timeout: 30_000 })
  await expect(state).toHaveText('关')
  expect(errors).toEqual([])
  expect(externalFonts).toEqual([])
})

test('cinematic previews retain the construction grid for placement and ordinary editing', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  await page.goto('./?scenario=scenario-border-tavern')
  const canvas = page.locator('.viewer [data-lighting]')
  await page.getByRole('button', { name: 'Lighting', exact: true }).click()
  await expect(canvas).toHaveAttribute('data-ground', 'stage')
  await page.getByTitle('Add 1x1 Brick', { exact: true }).click()
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
  await page.keyboard.press('Escape')
  await expect(canvas).toHaveAttribute('data-ground', 'stage')
  await page.getByRole('button', { name: 'Exit and restore' }).click()
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
})

test('English display labels fit beside the lighting state without losing the full mode name', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  await page.goto('./?scenario=scenario-border-tavern')
  const group = page.getByRole('group', { name: 'Display effects' })
  const mode = group.locator('.scene-view-mode')
  const lighting = group.getByRole('button', { name: 'Lighting', exact: true })
  await mode.click()
  await expect(mode).toContainText('Borderless')
  const labelFits = () => mode.locator('span').evaluate(label => label.clientWidth > 0 && label.scrollWidth <= label.clientWidth)
  expect(await labelFits()).toBe(true)
  await mode.click()
  await expect(mode).toHaveAccessibleName(/Current: Structure X-ray/)
  expect(await labelFits()).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(lighting.locator('.scene-lighting-state')).toHaveText('Paused')
  expect(await lighting.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true)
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
    await expect(light.locator('.scene-lighting-state')).toBeVisible()
    const mode = effects.locator('.scene-view-mode')
    await mode.click()
    await mode.click()
    const legend = page.locator('.xray-legend')
    await expect(legend).toBeVisible()
    await expect(light.locator('.scene-lighting-state')).toHaveText('暂停')
    expect(await light.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true)
    expect(await overlaps(legend)).toBe(false)
    releaseDetails()
    await expect(progress).toBeHidden({ timeout: 20_000 })
  } finally {
    releaseDetails()
  }
})
