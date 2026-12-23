import { expect, test } from '@playwright/test'

test('story name and location links select their real scene objects and focus the camera', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  // Interaction regression only: skip the heavy detailed meshes, not game logic.
  await page.route(/brick-flow-visuals\/chunk-.*\.bin\.gz|ldrawGeneratedVisualChunks\//, route => route.abort())
  await page.route(/\/src\/components\/scene\/BattleFocusCamera\.tsx(?:\?.*)?$/, async route => {
    const response = await route.fetch()
    const source = await response.text()
    const marker = 'const orbit = controls;'
    expect(source).toContain(marker)
    await route.fulfill({ response, body: source.replace(marker, marker + ' window.narrativeTestOrbit = orbit;') })
  })
  await page.goto('./?scenario=scenario-journey-west-flaming-mountain&visual=lightweight')
  const bar = page.locator('.scenario-playtest-bar')
  await bar.getByRole('button', { name: '开始试演' }).click()
  const dock = page.locator('.world-story-dock')
  const place = dock.getByRole('button', { name: '白虎岭下古寺', exact: true }).first()
  const actor = dock.getByRole('button', { name: '唐三藏', exact: true }).first()
  await expect(place).toBeVisible({timeout: 30_000})
  const target = () => page.evaluate(() => (window as Window & { narrativeTestOrbit?: {target: {toArray(): number[]}} }).narrativeTestOrbit?.target.toArray())
  await place.click()
  await expect(place).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('region',{name:'地点信息'})).toContainText('白虎岭下古寺')
  await expect.poll(async()=> (await target())?.length).toBe(3)
  await page.waitForTimeout(1800)
  const before = (await target())!
  await actor.click()
  await expect(actor).toHaveAttribute('aria-pressed','true')
  await expect(place).toHaveAttribute('aria-pressed','false')
  await expect.poll(async()=> {
    const after=await target()
    return after ? Math.hypot(...after.map((v,i)=>v-before[i])) : 0
  },{timeout:15_000}).toBeGreaterThan(1)
})
