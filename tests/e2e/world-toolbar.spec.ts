import { expect, test } from '@playwright/test'

test('world toolbar labels cannot be selected and buttons still work', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./?scenario=scenario-border-tavern')
  const toolbar = page.locator('.world-simulation-toolbar')
  const edit = toolbar.getByRole('button', { name: '编辑', exact: true })
  const play = toolbar.getByRole('button', { name: '游玩', exact: true })
  await edit.click({ timeout: 30_000 })
  const textRect = await edit.evaluate(button => {
    const text = [...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent?.includes('编辑'))!
    const range = document.createRange()
    range.selectNodeContents(text)
    const rect = range.getBoundingClientRect()
    window.getSelection()?.removeAllRanges()
    return { left: rect.left, right: rect.right, y: (rect.top + rect.bottom) / 2 }
  })
  await page.mouse.move(textRect.left + 1, textRect.y)
  await page.mouse.down()
  await page.mouse.move(textRect.right - 1, textRect.y, { steps: 8 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('')
  await play.focus()
  await page.keyboard.press('Enter')
  await expect(play).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toHaveCount(0)
  await edit.click()
  await expect(edit).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeVisible()
})
