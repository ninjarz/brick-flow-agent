import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./')
  page.on('dialog', dialog => dialog.accept())
  await page.getByLabel('作品与素材', { exact: true }).click()
  await page.getByRole('button', { name: '场景', exact: true }).click()
  await page.locator('.scenario-card').first().getByRole('button', { name: '开始场景', exact: true }).click()
  await page.getByRole('button', { name: '场景剧本', exact: true }).click()
})

test('story graph shows the active route and returns to dialogue in play', async ({ page }) => {
  const tavern = page.locator('.tavern-modal')
  await expect(tavern.getByRole('button', { name: '剧情', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await tavern.locator('.tavern-close-button').click()
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await page.getByRole('group', { name: '场景控制' }).getByRole('button', { name: '场景剧本' }).click()
  await expect(tavern.locator('.scenario-graph-node[data-trace-state="waiting"]').first()).toBeAttached()
  await expect(tavern.locator('.scenario-trace-bar')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(tavern.locator('.tavern-close-button')).toBeInViewport({ ratio: 1 })
  expect(await tavern.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await tavern.locator('.tavern-close-button').click()
  await expect(page.locator('.world-story-composer')).toBeVisible()
})

test('character selection opens its profile and history has its own view', async ({ page }) => {
  const tavern = page.locator('.tavern-modal')
  await tavern.getByRole('button', { name: '角色', exact: true }).click()
  await tavern.locator('.tavern-character-list > button').first().click()
  await expect(tavern.getByRole('button', { name: '角色档案' })).toHaveClass(/active/)
  await tavern.getByRole('button', { name: '近期动态' }).click()
  await expect(tavern.locator('.tavern-chronicle')).toBeVisible()
})

test('new storyline survives switching editor tabs', async ({ page }) => {
  const tavern = page.locator('.tavern-modal')
  await tavern.getByRole('button', { name: '新建剧情线', exact: true }).click()
  const lane = tavern.getByRole('region', { name: '未命名剧情线' })
  await lane.locator('.scenario-swimlane-title').dblclick()
  const title = lane.locator('input').first()
  await title.fill('保留的剧情草稿')
  await title.press('Enter')
  await tavern.getByRole('button', { name: '角色', exact: true }).click()
  await tavern.getByRole('button', { name: '剧情', exact: true }).click()
  await expect(tavern).toContainText('保留的剧情草稿')
})
