import { expect, test } from '@playwright/test'

test('Journey: a saved Bull King encounter presents a live deadline and an immediate second route', async ({ page, baseURL }) => {
  test.setTimeout(90000)
  // Seed a saved game via Vite before mounting the editor, rendering only the relevant landmark.
  await page.route('**/journey-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await page.goto('./journey-fixture')
  await page.evaluate(async root => {
    const { createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS: E }: typeof import('../../src/data/worldScenarioJourneyWest') = await import(root + 'src/data/worldScenarioJourneyWest.ts')
    const { createScenarioGraphState }: typeof import('../../src/lib/worldScenarioGraph') = await import(root + 'src/lib/worldScenarioGraph.ts')
    const { plan, world, additionalScenarios } = createJourneyWestScenario('zh-CN')
    const cave = plan.structures!.find(s => s.id === 'struct-moyun-cave')!
    const ids = new Set(cave.brickIds)
    plan.structures = [cave]
    plan.bricks = plan.bricks.filter(brick => ids.has(brick.id))
    plan.steps = [{ id: 'cave', title: cave.name, description: '', brickIds: cave.brickIds }]
    const bull = additionalScenarios!.find(s => s.id === 'xy-side-bull-king')!
    bull.graphState = createScenarioGraphState(bull.graph, 0)
    bull.graphState.tokens[0] = { ...bull.graphState.tokens[0], nodeId: 'xy-s5-2', status: 'waiting' }
    world.scenarios = [bull]
    const present = new Set<string>([E.wukong, E.bullKing, E.yumian])
    world.hiddenTargets = world.entities.filter(actor => !present.has(actor.id)).map(actor => ({ kind: 'entity', id: actor.id }))
    const monkey = world.entities.find(entity => entity.id === E.wukong)!
    monkey.transform = { ...monkey.transform, x: 19.5, z: -12, y: 0.4 }
    world.narrative.cluesByEntityId[E.tang] = [{
      id: 'xy-clue-red-boy-story', holderId: E.tang, text: '红孩儿平安', kind: 'fact', confidence: 1, learnedAtSeconds: 0, tags: [],
    }]

    localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
    localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify({ plan, world, prompt: '' }))
  }, baseURL)
  await page.goto('./?preset=robot')
  await page.getByRole('button', { name: '游玩', exact: true }).click()
  const story = page.getByRole('region', { name: '剧情对话' })
  const actions = page.locator('.world-story-actions')
  await expect(actions.getByRole('timer')).toContainText('秒后 · 兄弟反目', { timeout: 15000 })
  await story.getByRole('button', { name: '折叠', exact: true }).click()
  await expect(story.getByRole('timer', { name: /秒后 · 兄弟反目/ })).toBeVisible()
  await story.getByRole('button', { name: '展开', exact: true }).click()
  await expect(actions.getByRole('button', { name: '转告红孩儿近况' })).toBeVisible()
  await actions.getByRole('button', { name: '向玉面公主强索芭蕉扇' }).click()
  await expect(page.locator('.world-story-feed')).toContainText('快叫你家大王把扇子拿来', { timeout: 25000 })
  await expect(actions.getByRole('timer')).toHaveCount(0)
})
