import { expect, test } from '@playwright/test'

test('only explicit debug mode shows live main-view rendering counters', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  const entry = './?scenario=scenario-border-tavern&visual=lightweight'
  const hud = page.getByRole('group', { name: '渲染性能' })
  await page.goto(entry)
  await expect(page.locator('.scene-display-toolbar')).toBeVisible({ timeout: 30_000 })
  await expect(hud).toHaveCount(0)
  await page.goto(entry + '&debug=1')
  await expect(hud).toBeVisible({ timeout: 30_000 })
  await expect(hud).toContainText(/[1-9][\d.kM]* 绘制/, { timeout: 30_000 })
  await expect(hud).toContainText(/[1-9][\d.kM]* 三角面/)
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(hud).toContainText(/\d+\.\d FPS/, { timeout: 15_000 })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(hud).toBeInViewport({ ratio: 1 })
  const overlaps = await hud.evaluate(element => {
    const rect = element.getBoundingClientRect()
    return [...element.parentElement!.children].some(other => {
      if (other === element) return false
      const box = other.getBoundingClientRect()
      return box.right > rect.left && box.left < rect.right && box.bottom > rect.top && box.top < rect.bottom
    })
  })
  expect(overlaps).toBe(false)
})
