import { expect, test } from '@playwright/test'

test('the authored flight to Huaguo shows a moving subject before enabling the next interaction', async ({ page, baseURL }) => {
  test.setTimeout(90_000)
  await page.route('**/cloud-flight-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.goto('./cloud-flight-fixture')
  const draft = await page.evaluate(async root => {
    const { createJourneyWestLongRoadScenario }: typeof import('../../src/data/journeyWestLongRoad') = await import(root + 'src/data/journeyWestLongRoad.ts')
    const { buildJourneyWestRefuge }: typeof import('../../src/data/journeyWestRefuge') = await import(root + 'src/data/journeyWestRefuge.ts')
    const { JOURNEY_WEST_ENTITY_IDS: E }: typeof import('../../src/data/worldScenarioJourneyWest') = await import(root + 'src/data/worldScenarioJourneyWest.ts')
    const { createScenarioGraphState }: typeof import('../../src/lib/worldScenarioGraph') = await import(root + 'src/lib/worldScenarioGraph.ts')
    const { plan, world, additionalScenarios } = createJourneyWestLongRoadScenario('zh-CN', { refuge: buildJourneyWestRefuge })
    const destination = plan.structures!.find(s => s.id === 'struct-huaguo-mountain')!
    const ids = new Set(destination.brickIds)
    plan.structures = [destination]
    plan.bricks = plan.bricks.filter(brick => ids.has(brick.id))
    plan.steps = [{ id: 'huaguo', title: destination.name, description: '', brickIds: destination.brickIds }]
    const story = additionalScenarios!.find(s => s.id === 'xy-side-monkey-return')!
    story.graphState = createScenarioGraphState(story.graph, 0)
    story.graphState.tokens[0] = { ...story.graphState.tokens[0], nodeId: 'xy-s3-1', status: 'waiting' }
    const place = (id: string, x: number, z: number) => {
      const actor = world.entities.find(entity => entity.id === id)!
      actor.transform = { ...actor.transform, x, z, y: .4 }
      actor.autonomy.home = { x, z }
      actor.controller = id === E.bajie ? 'player' : 'rule'
      actor.autonomy.holdPositionWhenIdle = true
    }
    world.scenarios = [story]
    world.hiddenTargets = world.entities.filter(actor => ![E.bajie as string, E.whiteHorse, E.wukong].includes(actor.id))
      .map(actor => ({ kind: 'entity', id: actor.id }))
    place(E.bajie, 45, 16)
    place(E.whiteHorse, 46.8, 16)
    place(E.wukong, 65, 32)
    world.narrative.cluesByEntityId[E.tang] = [{
      id: 'xy-clue-seek-monkey', holderId: E.tang, text: '请回大圣', kind: 'fact', confidence: 1, learnedAtSeconds: 0, tags: [],
    }]
    return { plan, world, prompt: '' }
  }, baseURL)
  await page.addInitScript(initial => {
    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify(initial))
    performance.setResourceTimingBufferSize(4096)
  }, draft)
  await page.goto('./?preset=robot&visual=lightweight')
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  const actions = page.locator('.world-story-actions')
  const fly = actions.getByRole('button', { name: '腾云赴花果山' })
  await expect(fly).toBeVisible()
  await page.evaluate(async () => {
    const resource = performance.getEntriesByType('resource').find(item => item.name.includes('/@react-three_fiber.js'))!
    const { _roots } = await import(resource.name)
    const canvas = document.querySelector<HTMLCanvasElement>('.viewer canvas')!
    const { scene, camera } = _roots.get(canvas)!.store.getState()
    const samples: { height: number; x: number; z: number; screen: number[] }[] = []
    Reflect.set(window, 'teleportTestSamples', samples)
    const start = performance.now()
    const read = () => {
      const subject = scene.getObjectByName('world-teleport-subject')
      if (subject?.visible) {
        const point = subject.getWorldPosition(camera.position.clone())
        samples.push({ height: point.y, x: point.x, z: point.z, screen: point.clone().project(camera).toArray() })
      }
      if (performance.now() - start < 12_000) requestAnimationFrame(read)
    }
    requestAnimationFrame(read)
  })
  await fly.click()
  await expect(actions.getByRole('button', { name: '义激美猴王' })).toBeVisible({ timeout: 25_000 })
  const samples = await page.evaluate(() => Reflect.get(window, 'teleportTestSamples') as { height: number; x: number; z: number; screen: number[] }[])
  expect(new Set(samples.map(sample => sample.x.toFixed(1) + ':' + sample.z.toFixed(1))).size).toBeGreaterThan(1)
  expect(samples.some(sample => sample.height > 4 && Math.abs(sample.screen[0]) < 1 && Math.abs(sample.screen[1]) < 1)).toBe(true)
})
