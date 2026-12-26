import { expect, test, type Page } from '@playwright/test'

// Observe the actual OrbitControls target, not a CSS/selection proxy.
const view = (page: Page) => page.evaluate(async () => {
  const module = performance.getEntriesByType('resource').find(entry => entry.name.includes('/@react-three_fiber.js'))!
  const { _roots } = await import(module.name)
  const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
  const { camera, controls } = _roots.get(canvas).store.getState()
  const rect = canvas.getBoundingClientRect()
  camera.updateMatrixWorld()
  // Aim inside the exposed yard lantern (13.5, 5, 0.5), away from the shared wall; importing the gallery shifts X and Z by 10 and 3.
  const table = camera.position.clone().set(23.5, 5, 3.5).project(camera)
  return {
    x: controls.target.x, z: controls.target.z,
    tableX: rect.left + rect.width * (table.x + 1) / 2,
    tableY: rect.top + rect.height * (1 - table.y) / 2,
  }
})

const expectPan = async (page: Page, key: string, moves: boolean) => {
  const before = await view(page)
  await page.keyboard.press(key)
  const after = await view(page)
  const distance = Math.hypot(after.x - before.x, after.z - before.z)
  if (moves) expect(distance).toBeGreaterThan(.01)
  else expect(distance).toBeCloseTo(0, 6)
}

test('WASD pans with an inspected character in Edit and Play, but nudges an editable group', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(3000)
    localStorage.setItem('brick-flow-agent:locale:v1', 'en-US')
  })
  await page.goto('./?scenario=scenario-border-tavern')
  await expect(page.locator('.viewer [data-geometry-ready="true"]')).toBeAttached({ timeout: 30_000 })
  const roster = page.locator('#world-entity-roster')
  const character = page.locator('.world-entity-editor')
  const inspect = async () => {
    await page.getByRole('button', { name: 'Unit roster', exact: true }).click()
    await roster.getByRole('button', { name: /Roland/ }).click()
    await expect(character).toContainText('Roland')
  }
  await inspect()
  for (const key of ['w', 'a', 's', 'd']) await expectPan(page, key, true)
  const name = character.locator('.field-grid input').first()
  await name.focus()
  await expectPan(page, 'd', false)
  await name.fill('Roland')
  await roster.getByRole('button', { name: 'Close', exact: true }).click()
  await character.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByTitle('Add 1x1 Brick', { exact: true }).click()
  await expectPan(page, 'w', false)
  await page.keyboard.press('Escape')

  const table = await view(page)
  await page.mouse.click(table.tableX, table.tableY)
  await expect(page.locator('.solidified-structure-card input')).toHaveValue('Tavern Stable and Yard')
  // Move parallel to the shared tavern wall, not west into its brickwork.
  const z = page.locator('.brick-editor-window .field-grid input[type=number]').nth(2)
  const before = Number(await z.inputValue())
  await expectPan(page, 'w', false)
  await expect.poll(async () => Number(await z.inputValue())).toBeCloseTo(before - .2, 3)

  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await inspect()
  await expect(character).toHaveClass(/is-play-mode/)
  await expectPan(page, 'w', true)
  await expect(character).toContainText('Roland')
})
