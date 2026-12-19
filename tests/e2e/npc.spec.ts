import { expect, test } from '@playwright/test'

test('character catalog previews use the same native figures as the scene', async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./')
  await page.getByRole('combobox', { name: '选择零件包' }).selectOption({ label: '角色' })
  const count = await page.evaluate(async () => {
    const path = '/brick-flow-agent/src/data/worldEntityDefinitions.ts'
    return (await import(path)).worldEntityDefinitions.length
  })
  await expect(page.locator('.npc-catalog-glyph img')).toHaveCount(count)
  await expect(page.locator('.npc-catalog-item').getByText('魔法师', { exact: true })).toBeVisible()
  await expect.poll(() => page.locator('.npc-catalog-glyph img').evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('npc-catalog.png') })
  await page.getByLabel('作品与素材', { exact: true }).click()
  await page.getByRole('button', { name: '场景', exact: true }).click()
  await expect(page.locator('.scenario-card').first().getByText('剧情', { exact: true })).toBeVisible()
  page.on('dialog', dialog => dialog.accept())
  await page.locator('.scenario-card').first().getByRole('button', { name: '开始场景', exact: true }).click()
  await expect(page.getByText('4 个活动单位', { exact: true })).toBeVisible()
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: testInfo.outputPath('npc-scene.png') })
})

test('a missing remote NPC label font does not suspend the scene', async ({ page, context }) => {
  await context.route(/https:\/\/.*(?:unicode-font-resolver|fonts\.gstatic\.com)/, route => route.abort())
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  await page.goto('./')
  page.on('dialog', dialog => dialog.accept())
  await page.getByLabel('作品与素材', { exact: true }).click()
  await page.getByRole('button', { name: '场景', exact: true }).click()
  await page.locator('.scenario-card').first().getByRole('button', { name: '开始场景', exact: true }).click()
  await expect(page.locator('.viewer canvas')).toBeVisible()
  await expect(page.locator('.viewer .scene-loading')).toHaveCount(0)
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  await expect(page.locator('.world-story-actions').getByRole('button', { name: '询问北路斥候', exact: true })).toBeVisible()
})
