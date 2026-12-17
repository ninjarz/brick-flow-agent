import { expect, test } from '@playwright/test'

test('play-mode Scene Script locates the current story node without changing the route', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1500, height: 900 })
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  page.on('dialog', dialog => dialog.accept())
  await page.goto('./?preset=robot&visual=lightweight')
  await page.getByLabel('作品与素材', { exact: true }).click()
  await page.getByRole('button', { name: '世界场景', exact: true }).click()
  await page.locator('.scenario-card').filter({ hasText: '灰鸦边境酒馆' }).getByRole('button', { name: '开始场景' }).click()

  const open = () => page.getByRole('group', { name: '场景控制' }).getByRole('button', { name: '场景剧本', exact: true }).click()
  const close = () => page.locator('.tavern-close-button').click()
  const graph = page.locator('.scenario-graph-viewport')
  const node = (state: string) => graph.locator('.scenario-graph-node[data-trace-state="' + state + '"]')
  const jump = page.locator('.scenario-trace-bar').getByRole('button', { name: '定位当前节点' })
  const actions = page.locator('.world-story-actions')
  const scout = actions.getByRole('button', { name: '询问北路斥候', exact: true })

  await open()
  await expect(page.locator('.scenario-trace-bar')).toHaveCount(0)
  await close()
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(scout).toBeVisible({ timeout: 25_000 })
  await open()
  await expect(node('completed').first()).toBeAttached()
  await expect(node('waiting').first()).toBeAttached()
  await jump.click()
  const selected = graph.locator('.scenario-graph-node.selected')
  await expect(selected).toHaveAttribute('data-trace-state', /^(active|waiting)$/)
  const inCanvas = async () => {
    const [selectedBox, graphBox] = await Promise.all([selected.boundingBox(), graph.boundingBox()])
    if (!selectedBox || !graphBox) return false
    const x = selectedBox.x + selectedBox.width / 2 - graphBox.x
    const y = selectedBox.y + selectedBox.height / 2 - graphBox.y
    return x > 0 && y > 0 && x < graphBox.width && y < graphBox.height
  }
  await expect.poll(inCanvas).toBe(true)
  await close()
  await expect(scout).toBeVisible()

  await scout.click()
  await expect(actions.getByRole('button', { name: '下一句', exact: true })).toBeVisible()
  await open()
  await jump.click()
  await expect(selected).toHaveAttribute('data-trace-state', 'active')
  await expect.poll(inCanvas).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('story-trace-active.png') })
  await close()
  // Normal timed dialogue may finish while the flowchart is open. The next
  // anchor is still the quarry; locating it must not jump the story itself.
  await expect(actions.getByRole('button', { name: /^(下一句|继续|前往采石场查证)$/ }).first()).toBeVisible()
})
