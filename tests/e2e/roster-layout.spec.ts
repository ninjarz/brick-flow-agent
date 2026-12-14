import { expect, test, type Page } from '@playwright/test'

const assertLayout = async (page: Page) => {
  await expect.poll(() => page.locator('.viewer').evaluate(viewer => {
    const frame = viewer.getBoundingClientRect()
    const issues: string[] = []
    const overlays = Array.from(viewer.querySelectorAll([
      '.scene-display-toolbar', '.world-simulation-toolbar', '.world-entity-roster',
      '.brick-editor-window', '.world-story-dock', '.scene-loading-progress',
      '.scene-landmark-picker', '.xray-legend', '.voxel-legend',
    ].join(', '))).filter(node => node.getClientRects().length)
    const canvas = viewer.querySelector('canvas')?.getBoundingClientRect()
    if (!canvas || canvas.width < frame.width - 3 || canvas.height < frame.height - 3) issues.push('canvas shrank')
    overlays.forEach((node, i) => {
      const a = node.getBoundingClientRect()
      if (a.left < frame.left || a.top < frame.top || a.right > frame.right || a.bottom > frame.bottom) {
        issues.push(node.className + ' outside viewer')
      }
      for (const other of overlays.slice(i + 1)) {
        const b = other.getBoundingClientRect()
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
          issues.push(node.className + ' overlaps ' + other.className)
        }
      }
    })
    return issues
  }), { timeout: 10_000 }).toEqual([])
}

test('roster and selected unit keep the viewer tools and live story reachable', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(/brick-flow-visuals\/chunk-.*\.bin\.gz|ldrawGeneratedVisualChunks\//, async route => {
    await gate
    await route.abort()
  })
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('./?scenario=scenario-journey-west-flaming-mountain')
    const roster = page.locator('#world-entity-roster')
    await expect(page.locator('.scene-loading-progress[data-refining]')).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: '单位名册', exact: true }).click()
    await expect(roster).toBeVisible()
    await assertLayout(page)
    await page.getByRole('button', { name: '游玩', exact: true }).click()
    const action = page.locator('.world-story-actions').getByRole('button', { name: '古寺启程' })
    await expect(action).toBeVisible({ timeout: 15_000 })
    await assertLayout(page)
    await roster.locator('.world-entity-roster-list button').first().click()
    await expect(page.locator('.world-entity-editor')).toBeVisible()
    for (const [width, height] of [[1120, 730], [1024, 700], [390, 844], [320, 760]]) {
      await page.setViewportSize({ width, height })
      await assertLayout(page)
      await action.click({ trial: true })
    }
    await action.click()
    await expect(action).toBeHidden()
    await roster.getByRole('button', { name: '关闭', exact: true }).click()
    await expect(roster).toBeHidden()
    await assertLayout(page)
  } finally {
    release()
  }
})
