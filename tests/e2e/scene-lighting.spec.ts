import { expect, test, type Locator } from '@playwright/test'

const choose = async (trigger: Locator, name: string) => {
  await trigger.click()
  await trigger.page().getByRole('menuitemradio', { name, exact: true }).click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toBeFocused()
}

test('display controls stay in the viewer across Edit and Play and remember lighting only', async ({ page }) => {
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
  const ground = group.getByRole('button', { name: '地面模式' })
  const state = toggle.locator('.scene-lighting-state')
  const mode = group.getByRole('button', { name: '显示模式' })
  const canvas = page.locator('.viewer [data-lighting]')
  await expect(canvas).toHaveAttribute('data-shadow-mode', 'surface', { timeout: 30_000 })
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await expect.poll(() => page.evaluate(() => (window as Window & { localSceneLabelCount?: number }).localSceneLabelCount ?? 0)).toBeGreaterThan(0)
  await expect(page.locator('.topbar .scene-view-mode')).toHaveCount(0)
  await expect(state).toBeVisible()
  await expect(state).toHaveText('建筑阴影')
  await choose(mode, '无边框')
  await expect(mode).toContainText('无边框')
  await choose(toggle, '标准')
  await expect(canvas).toHaveAttribute('data-shadow-mode', 'sun')
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await choose(ground, '柔光展台')
  await expect(canvas).toHaveAttribute('data-ground', 'studio')
  await expect(state).toHaveText('标准')
  await expect(toggle).toHaveAccessibleDescription(/光影：标准/)
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(toggle).toHaveAttribute('data-active', 'true')
  await expect(canvas).toHaveAttribute('data-ground', 'studio')
  await toggle.press('Enter')
  await expect(group.getByRole('menuitemradio', { name: '标准' })).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(toggle).toBeFocused()
  await expect(state).toHaveText('建筑阴影')
  await expect(canvas).toHaveAttribute('data-lighting-level', 'building')
  await expect(canvas).toHaveAttribute('data-shadow-mode', 'surface')
  await choose(mode, '结构 X 光')
  await expect(mode).toContainText('结构 X 光')
  await expect(toggle).toBeDisabled()
  await expect(canvas).toHaveAttribute('data-ground', 'studio')
  await expect(state).toHaveText('暂停')
  await expect(toggle).toHaveAccessibleDescription(/恢复之前的设置/)
  await choose(ground, '暖砂地')
  await choose(mode, '体素')
  await expect(mode).toContainText('体素')
  await expect(toggle).toBeDisabled()
  await choose(mode, '边框')
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
  await expect(canvas).toHaveAttribute('data-ground', 'clay')
  await expect(toggle).toBeEnabled()
  await expect(state).toHaveText('建筑阴影')
  await expect(canvas).toHaveAttribute('data-lighting-level', 'building')
  await expect(canvas).toHaveAttribute('data-shadow-mode', 'surface')
  await choose(toggle, '关')
  await expect(state).toHaveText('关')
  await expect(canvas).toHaveAttribute('data-lighting', 'studio')
  await choose(toggle, '标准')
  await expect(canvas).toHaveAttribute('data-lighting-level', 'standard')
  await page.reload()
  await expect(canvas).toHaveAttribute('data-lighting-level', 'standard', { timeout: 30_000 })
  await expect(canvas).toHaveAttribute('data-ground', 'grid')
  await expect(state).toHaveText('标准')
  expect(errors).toEqual([])
  expect(externalFonts).toEqual([])
})

test('the selected ground survives placement and returning from a linked preview', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  await page.goto('./?scenario=scenario-border-tavern')
  const canvas = page.locator('.viewer [data-lighting]')
  await page.getByRole('button', { name: 'Ground mode' }).click()
  await page.getByRole('menuitemradio', { name: 'Warm sand' }).click()
  await expect(canvas).toHaveAttribute('data-ground', 'clay')
  await choose(page.getByRole('button', { name: 'Lighting', exact: true }), 'Standard')
  await expect(canvas).toHaveAttribute('data-ground', 'clay')
  await page.getByTitle('Add 1x1 Brick', { exact: true }).click()
  await expect(canvas).toHaveAttribute('data-ground', 'clay')
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
  await page.keyboard.press('Escape')
  await expect(canvas).toHaveAttribute('data-ground', 'clay')
  await page.getByRole('button', { name: 'Exit and restore' }).click()
  await expect(canvas).toHaveAttribute('data-ground', 'clay')
  await expect(canvas).toHaveAttribute('data-lighting', 'cinematic')
})

test('display pickers float one at a time and the story camera sits before AI director', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?scenario=scenario-border-tavern')
  const effects = page.getByRole('group', { name: '显示效果' })
  const view = effects.getByRole('button', { name: '显示模式' })
  const light = effects.getByRole('button', { name: '光影' })
  const surface = effects.getByRole('button', { name: '地面模式' })
  const items = effects.getByRole('menuitemradio')
  const camera = page.getByRole('button', { name: '剧情跟拍', exact: true })
  const header = page.locator('.world-story-dock > header')
  await expect(surface).toContainText('坐标网格')
  await expect(camera).toHaveCount(0)
  await view.press('ArrowDown')
  await expect(items).toHaveText(['边框', '无边框', '结构 X 光', '体素'])
  await page.keyboard.press('ArrowUp')
  await expect(items.last()).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(light).toBeFocused()
  await expect(items).toHaveCount(0)
  await light.press('Space')
  await expect(items).toHaveText(['关', '标准', '建筑阴影'])
  await page.keyboard.press('Shift+Tab')
  await expect(view).toBeFocused()
  await expect(items).toHaveCount(0)
  await surface.press('Enter')
  await expect(items).toHaveText(['坐标网格', '柔光展台', '暖砂地', '风吹草坪'])
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(surface).toBeFocused()
  await expect(items).toHaveCount(0)
  await surface.click()
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(items).toHaveCount(0)
  await expect(camera).toHaveCount(1)
  await expect(camera).toHaveAttribute('aria-pressed', 'true')
  await expect(header.locator('.story-follow-toggle + .world-story-auto-director')).toBeVisible()
  for (const [width, height] of [[1366, 864], [390, 844], [320, 844]]) {
    await page.setViewportSize({ width, height })
    const modeButtons = page.getByRole('group', { name: '工作区模式' }).getByRole('button')
    await expect(modeButtons).toHaveText(['编辑', '游玩'])
    expect(await modeButtons.evaluateAll(buttons => buttons.every(button => {
      const { x, y, width, height } = button.getBoundingClientRect()
      const toolbar = button.closest('.world-simulation-toolbar')!
      return toolbar.scrollLeft === 0 && x + width <= toolbar.getBoundingClientRect().right
        && button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    }))).toBe(true)
    const before = await effects.boundingBox()
    const pickers = [[view, '边框'], [light, '建筑阴影'], [surface, '坐标网格']] as const
    for (const [index, [trigger, selectedLabel]] of pickers.entries()) {
      await trigger.click()
      await expect(trigger).toHaveAttribute('aria-expanded', 'true')
      await expect(effects.getByRole('menu')).toHaveCount(1)
      // The checked item is the saved setting, independent of its menu order.
      const checked = effects.getByRole('menuitemradio', { checked: true })
      await expect(checked).toHaveCount(1)
      await expect(checked).toHaveText(selectedLabel)
      // Optional evidence should not block geometry assertions on a slow renderer.
      if (process.env.BRICK_VERIFY_SCREENSHOTS !== '0' && (width === 320 || index === 1)) {
        await page.screenshot({ path: testInfo.outputPath(`picker-${index}-${width}.png`) })
      }
      expect(await effects.boundingBox()).toEqual(before)
      const layout = await effects.evaluate(node => {
        const [view, light, ground] = [...node.querySelectorAll('[aria-haspopup="menu"]')].map(el => el.getBoundingClientRect())
        const menu = node.querySelector('[role="menu"]')!.getBoundingClientRect()
        const viewer = node.closest('.viewer')!.getBoundingClientRect()
        const reachable = [...node.querySelectorAll('button')].every(button => {
          const { x, y, width, height } = button.getBoundingClientRect()
          return button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
            && button.scrollWidth <= button.clientWidth
        })
        return reachable && view.right <= light.left && light.right <= ground.left && view.top === light.top
          && light.top === ground.top && menu.top >= ground.bottom && menu.left >= viewer.left
          && menu.right <= viewer.right && menu.bottom <= viewer.bottom
      })
      expect(layout, `menu ${index} at ${width}px`).toBe(true)
    }
    await page.keyboard.press('Escape')
    expect(await header.evaluate(node => {
      const cast = node.querySelector('.world-story-control-bar')!.getBoundingClientRect()
      const follow = node.querySelector('.story-follow-toggle')!.getBoundingClientRect()
      const director = node.querySelector('.world-story-auto-director')!.getBoundingClientRect()
      const hit = document.elementFromPoint(follow.x + follow.width / 2, follow.y + follow.height / 2)
      return Boolean(hit?.closest('.story-follow-toggle')) && cast.right <= follow.left && follow.right <= director.left
        && node.scrollWidth <= node.clientWidth
    })).toBe(true)
  }
  await camera.click()
  await expect(camera).toHaveAttribute('aria-pressed', 'false')
  await surface.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(page.locator('.viewer [data-ground]')).toHaveAttribute('data-ground', 'meadow')
  await expect(camera).toHaveAttribute('aria-pressed', 'false')
  await expect(surface).toBeFocused()
  await camera.click()
  await expect(camera).toHaveAttribute('aria-pressed', 'true')
})

test('English display labels fit beside the lighting state without losing the full mode name', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  await page.goto('./?scenario=scenario-border-tavern')
  const group = page.getByRole('group', { name: 'Display effects' })
  const mode = group.getByRole('button', { name: 'Display mode' })
  const lighting = group.getByRole('button', { name: 'Lighting', exact: true })
  await choose(mode, 'Borderless')
  await expect(mode).toContainText('Borderless')
  const labelFits = () => mode.locator('span').evaluate(label => label.clientWidth > 0 && label.scrollWidth <= label.clientWidth)
  expect(await labelFits()).toBe(true)
  await choose(mode, 'Structure X-ray')
  await expect(mode).toHaveAccessibleDescription(/Display mode: Structure X-ray/)
  expect(await labelFits()).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(lighting.locator('.scene-lighting-state')).toHaveText('Paused')
  expect(await lighting.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true)
  await choose(mode, 'Border')
  await choose(lighting, 'Standard')
  await expect(lighting.locator('.scene-lighting-state')).toHaveText('Standard')
  expect(await lighting.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true)
  await choose(lighting, 'Shadows')
  await expect(lighting.locator('.scene-lighting-state')).toHaveText('Shadows')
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
    await choose(light, '标准')
    await expect(light).toHaveAttribute('data-active', 'true')
    await expect(light.locator('.scene-lighting-state')).toBeVisible()
    const mode = effects.locator('.scene-view-mode')
    await choose(mode, '结构 X 光')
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
