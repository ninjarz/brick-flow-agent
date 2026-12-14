import { expect, test } from '@playwright/test'

test('cross-storyline links only change when the switch is toggled', async ({ page }) => {
  await page.goto('./?preset=robot')
  await page.evaluate(async () => {
    const fixturePath = '/brick-flow-agent/tests/e2e/fixtures/crossLinkGraph.ts'
    const { mountCrossLinkGraph } = await import(fixturePath)
    mountCrossLinkGraph()
  })

  const toggle = page.getByRole('switch', { name: '跨线依赖显示' })
  const links = page.locator('g.scenario-xlink > path.line')
  const pathData = () => links.evaluateAll(paths => paths.map(path => path.getAttribute('d')))
  const lane = page.locator('.scenario-outline-main').filter({ hasText: '白虎岭至火焰山' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false', { timeout: 25_000 })
  await expect(links).toHaveCount(0)
  await lane.hover()
  await expect(links).toHaveCount(0)

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  const all = await pathData()
  expect(all.length).toBeGreaterThan(1)
  await lane.hover()
  expect(await pathData()).toEqual(all)
  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(links).toHaveCount(0)
})
