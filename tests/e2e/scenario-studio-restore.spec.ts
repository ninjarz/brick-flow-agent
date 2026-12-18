import { expect, test } from '@playwright/test'

test('story graph history and inspector resizing work in the editing modal', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?scenario=scenario-border-tavern&visual=lightweight', { waitUntil: 'domcontentloaded' })
  const modal = page.getByRole('dialog', { name: '场景剧本', exact: true })
  await page.getByRole('button', { name: '场景剧本', exact: true }).first().click()
  const graph = modal.getByRole('region', { name: '剧情节点图' })
  const count = graph.locator('.scenario-flow-count-badge').first()
  await expect(count).toBeVisible()
  const before = await count.innerText()

  await graph.getByRole('button', { name: '新建剧情线', exact: true }).click()
  await expect(count).not.toHaveText(before)
  const after = await count.innerText()
  const history = graph.getByRole('group', { name: '编辑历史' })
  await history.getByRole('button', { name: '撤销' }).click()
  await expect(count).toHaveText(before)
  await history.getByRole('button', { name: '重做' }).focus()
  await page.keyboard.press('Control+Shift+z')
  await expect(count).toHaveText(after)

  const separator = modal.getByRole('separator', { name: '调整属性栏宽度' })
  if (!await separator.isVisible()) {
    await graph.getByRole('button', { name: '属性', exact: true }).click()
  }
  await expect(separator).toBeVisible()
  await separator.press('Home')
  await expect(separator).toHaveAttribute('aria-valuenow', '320')
  await separator.press('ArrowLeft')
  await expect(separator).toHaveAttribute('aria-valuenow', '336')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('brick-flow:scenario-inspector-width:v1'))).toBe('336')
})
