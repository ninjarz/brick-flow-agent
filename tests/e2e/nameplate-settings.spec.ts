import { expect, test, type Page } from '@playwright/test'
import type { Object3D } from 'three'

const nameplates = (page: Page) => page.evaluate(async () => {
  const module = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))
  if (!module) return -1
  const { _roots } = await import(module.name)
  const root = _roots.get(document.querySelector('.viewer canvas'))
  if (!root) return -1
  let count = 0
  root.store.getState().scene.traverse((object: Object3D) => {
    if (object.name === 'world-entity-nameplate') count += 1
  })
  return count
})

test('Odyssey can show all nameplates regardless of cast size', async ({ page }) => {
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(3000)
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
  })
  page.on('dialog', dialog => dialog.accept())
  await page.goto('./?preset=robot')
  await page.evaluate(async () => {
    const fixturePath = '/brick-flow-agent/tests/e2e/fixtures/nameplateWorld.ts'
    const { importOdysseyCastForNameplates } = await import(fixturePath)
    importOdysseyCastForNameplates()
  })
  await page.locator('.world-simulation-toolbar').getByRole('button', { name: '场景剧本', exact: true }).click({ timeout: 30_000 })
  const tavern = page.getByRole('dialog', { name: '场景剧本', exact: true })
  await tavern.getByRole('button', { name: '设置', exact: true }).click({ timeout: 30_000 })
  const mode = tavern.getByRole('combobox', { name: '角色姓名牌', exact: true })
  await expect(mode).toHaveValue('all')
  await expect.poll(() => nameplates(page)).toBeGreaterThan(24)
  await mode.selectOption('auto')
  await expect.poll(() => nameplates(page)).toBeGreaterThanOrEqual(0)
  await expect.poll(() => nameplates(page)).toBeLessThanOrEqual(2)
  await mode.selectOption('off')
  await expect.poll(() => nameplates(page)).toBe(0)
  await tavern.getByRole('button', { name: '恢复默认', exact: true }).click()
  await expect(mode).toHaveValue('all')
  await expect.poll(() => nameplates(page)).toBeGreaterThan(24)
  await expect.poll(() => page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem('brick-flow-world-settings-by-scene') ?? '{}')
    return settings['scenario-odyssey-nostos']?.showAllNameplates
  })).toBe(true)
})
