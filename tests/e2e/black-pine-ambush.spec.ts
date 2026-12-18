import { expect, test } from '@playwright/test'

for (const legacy of [false, true]) {
  test(`Black Pine waits for an encounter instead of offering a story button (${legacy ? 'legacy' : 'current'} save)`, async ({ page, baseURL }) => {
    test.setTimeout(90_000)
    await page.route('**/brick-flow-visuals/**', route => route.abort())
    await page.route('**/black-pine-fixture', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
    await page.goto('./black-pine-fixture')
    await page.evaluate(async ({ root, legacy }) => {
      const [{ createJourneyWestScenario, JOURNEY_WEST_ENTITY_IDS: E }, { createScenarioGraphState }, { joinWorldParty }]:
        [typeof import('../../src/data/worldScenarioJourneyWest'),
          typeof import('../../src/lib/worldScenarioGraph'), typeof import('../../src/lib/worldEntity')] = await Promise.all([
        import(root + 'src/data/worldScenarioJourneyWest.ts'),
        import(root + 'src/lib/worldScenarioGraph.ts'), import(root + 'src/lib/worldEntity.ts'),
      ])
      const { plan, world, scenario, additionalScenarios } = createJourneyWestScenario('zh-CN')
      const pine = additionalScenarios!.find(story => story.id === 'xy-side-bowl-cave')!
      for (const [story, checkpoint] of [[scenario!, 'xy-m7'], [pine, 'xy-s2-1']] as const) {
        story.graphState = createScenarioGraphState(story.graph, 0)
        story.graphState.tokens[0] = { ...story.graphState.tokens[0], status: 'waiting', nodeId: checkpoint }
      }
      if (legacy) {
        const node = pine.graph.nodes.find(item => item.id === 'xy-s2-1')
        if (node?.kind !== 'wait') throw new Error('Expected Black Pine encounter wait node')
        node.description = '悟空被逐后，唐僧踏入黑松林恐遭波月洞黄袍怪截擒。'
        node.cases[0] = {
          id: 'ambush', label: '黑松林遇妖',
          trigger: {
            eventType: 'area-enter', actorId: E.tang, targetId: 'xy-area-black-pine',
            conditions: { mode: 'all', conditions: [{ type: 'clue', entityId: E.tang, clueId: 'xy-clue-banishment-letter' }] },
          },
        }
      }
      // Keep the nearby objective targets without rendering the whole map.
      plan.bricks = plan.bricks.filter(({ pose }) =>
        pose.xStud >= 4 && pose.xStud <= 42 && pose.zStud >= -3 && pose.zStud <= 16)
      const keys = new Set(plan.bricks.map(brick => brick.id))
      plan.structures = plan.structures?.flatMap(structure => {
        const brickIds = structure.brickIds.filter(id => keys.has(id))
        return brickIds.length > 0 ? [{ ...structure, brickIds }] : []
      })
      plan.steps = [{ id: 'fixture-step', title: 'Black Pine route', description: '', brickIds: [...keys] }]
      const bajie = world.entities.find(entity => entity.id === E.bajie)!
      const tang = world.entities.find(entity => entity.id === E.tang)!
      const yellowRobe = world.entities.find(entity => entity.id === E.yellowRobe)!
      bajie.controller = 'player'
      bajie.transform = { x: 24, z: 2, y: 0.4, rotationRadians: 0 }
      tang.transform = { x: 26, z: 2, y: 0.4, rotationRadians: 0 }
      world.entities = [bajie, tang, yellowRobe]
      world.hiddenTargets = [{ kind: 'entity', id: E.yellowRobe }]
      world.scenarios = [scenario!, pine]
      world.narrative.cluesByEntityId[E.tang] = [{
        id: 'xy-clue-banishment-letter', holderId: E.tang, text: '贬书已交', kind: 'fact',
        confidence: 1, learnedAtSeconds: 0, tags: [],
      }]
      const ready = joinWorldParty(world, E.tang, E.bajie, { partyName: '西行队伍' })
      localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN')
      localStorage.setItem('brick-flow-agent:workspace-draft:v1', JSON.stringify({ plan, world: ready, prompt: '' }))
    }, { root: baseURL, legacy })

    await page.goto('./?preset=robot&visual=lightweight', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: '游玩', exact: true }).click()
    const actions = page.locator('.world-story-actions')
    await expect(actions.getByRole('button', { name: '抵达土地庙', exact: true })).toBeVisible({ timeout: 25_000 })
    await expect(actions.getByRole('button', { name: /黑松林|遇妖|黄袍怪/ })).toHaveCount(0)
    await expect(page.getByRole('region', { name: '剧情对话' })).not.toContainText(/黑松林遇妖|黄袍怪截擒/)
  })
}
