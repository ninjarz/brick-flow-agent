import { expect, test, type Page } from '@playwright/test'

const observePreview = async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  // The camera guide must work without the large detailed meshes.
  await page.route(/brick-flow-visuals\/chunk-.*\.bin\.gz|ldrawGeneratedVisualChunks\//, route => route.abort())
  await page.route(/\/src\/components\/scene\/BattleFocusCamera\.tsx(?:\?.*)?$/, async route => {
    const response = await route.fetch()
    const source = await response.text()
    const marker = 'const orbit = controls;'
    const frame = 'const move = transition.current;'
    expect(source).toContain(marker)
    expect(source).toContain(frame)
    // Observe before interpolation and before the renderer draws. The first
    // animation callback can precede Drei's assignment of the default controls.
    const body = source.replace(marker, marker + ' window.landmarkTestOrbit = orbit;').replace(frame, frame + `
      if (!window.landmarkFirstView) {
        const d = camera.getWorldDirection(camera.position.clone());
        window.landmarkFirstView = {
          bearing: Math.atan2(-d.x, -d.z) * 180 / Math.PI,
          position: camera.position.toArray(),
        };
      }
      if (orbit) {
        const trail = window.landmarkTargetTrail ??= [];
        if (trail.length < 100 && trail.at(-1) !== orbit.target.z) trail.push(orbit.target.z);
      }
    `)
    await route.fulfill({ response, body })
  })
}

const firstView = (page: Page) => page.evaluate(() => (
  window as Window & { landmarkFirstView?: { bearing: number; position: number[] } }
).landmarkFirstView)

test('preview landmarks frame distant districts without changing the saved scene', async ({ page }) => {
  test.setTimeout(120_000)
  await observePreview(page)
  await page.goto('./?scenario=scenario-odyssey-nostos&landmark=struct-aeaea')
  const guide = page.getByRole('combobox', { name: 'Landmark tour' })
  await expect(guide).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.viewer canvas')).toBeVisible({ timeout: 30_000 })
  const readTarget = () => page.evaluate(() => {
    const orbit = (window as Window & { landmarkTestOrbit?: { target: { toArray(): number[] } } }).landmarkTestOrbit
    return orbit?.target.toArray()
  })
  await expect.poll(async () => (await readTarget())?.length, { timeout: 20_000 }).toBe(3)
  const westBearing = () => page.evaluate(() => {
    type XZ = { x: number; z: number }
    const o = (window as Window & { landmarkTestOrbit?: { target: XZ; object: { position: XZ } } }).landmarkTestOrbit
    if (!o) return 0
    const dx = o.object.position.x - o.target.x, dz = o.object.position.z - o.target.z
    return dx / Math.max(1, Math.hypot(dx, dz))
  })
  // No overview flash or interpolation on the way to the west portico.
  await expect.poll(async () => (await firstView(page))?.bearing).toBeCloseTo(-56, 2)
  const openingPosition = (await firstView(page))!.position
  const position = await page.evaluate(() => (
    window as Window & { landmarkTestOrbit: { object: { position: { toArray(): number[] } } } }
  ).landmarkTestOrbit.object.position.toArray())
  position.forEach((value, axis) => expect(value).toBeCloseTo(openingPosition[axis], 4))
  const aeaeaZ = (await readTarget())![2]
  await guide.selectOption('overview')
  await expect.poll(async () => ((await readTarget())?.[2] ?? aeaeaZ) - aeaeaZ, { timeout: 12_000 }).toBeGreaterThan(20)
  const trail = await page.evaluate(() => (window as Window & { landmarkTargetTrail: number[] }).landmarkTargetTrail)
  expect(trail.some(z => z - aeaeaZ > .01 && z - aeaeaZ < 20)).toBe(true)
  const overview = (await readTarget())!
  await expect.poll(() => page.evaluate(() => localStorage.getItem('brick-flow-agent:workspace-draft:v1'))).not.toBeNull()
  const saved = await page.evaluate(() => localStorage.getItem('brick-flow-agent:workspace-draft:v1'))
  const palace = (await guide.locator('option').filter({ hasText: /palace of ithaca/i }).first().getAttribute('value'))!
  const troy = (await guide.locator('option').filter({ hasText: /shore of troy/i }).first().getAttribute('value'))!
  await guide.selectOption(palace)
  await expect.poll(async () => Math.abs(((await readTarget())?.[0] ?? overview[0]) - overview[0]), { timeout: 12_000 }).toBeGreaterThan(10)
  await guide.selectOption(troy)
  await expect.poll(async () => ((await readTarget())?.[0] ?? overview[0]) - overview[0], { timeout: 12_000 }).toBeLessThan(-28)
  const troyX = (await readTarget())![0]
  await guide.selectOption('overview')
  await expect.poll(async () => ((await readTarget())?.[0] ?? troyX) - troyX, { timeout: 12_000 }).toBeGreaterThan(15)
  const cyclops = (await guide.locator('option').filter({ hasText: /island of the cyclops/i }).first().getAttribute('value'))!
  await guide.selectOption(cyclops)
  // The cave opens toward the west. Approaching from that side puts its
  // entrance, rather than its back wall, in the middle of the shot.
  await expect.poll(westBearing, { timeout: 12_000 }).toBeLessThan(-.8)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('brick-flow-agent:workspace-draft:v1'))).toBe(saved)
})

test('an unknown landmark keeps the normal overview on the first frame', async ({ page }) => {
  await observePreview(page)
  await page.goto('./?scenario=scenario-odyssey-nostos&landmark=struct-moyun-cave')
  await expect.poll(async () => (await firstView(page))?.bearing, { timeout: 25_000 }).toBeCloseTo(18, 2)
})
