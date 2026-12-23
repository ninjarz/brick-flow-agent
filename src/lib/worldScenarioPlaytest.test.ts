import { describe, expect, it } from 'vitest'
import type { WorldScenarioRuntime, WorldState } from '../types/world'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { createWorkspaceSession } from './workspaceSession'
import { startWorldScenario } from './worldScenarioImport'
import { createEmptyWorldState } from './worldEntity'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { getWorldStoryActions } from './worldStoryActions'
import { beginWorldScenarioPlaytest, finishWorldScenarioPlaytest, stageWorldScenarioRehearsal } from './worldScenarioPlaytest'

const scenario: WorldScenarioRuntime = {
  id: 'flow',
  assetId: 'test',
  title: '',
  description: '',
  graph: {
    nodes: [
      { id: 'start', kind: 'start' },
      { id: 'a', kind: 'wait', title: 'A', description: '', cases: [{ id: 'c1', trigger: { eventType: 'interaction' } }] },
      { id: 'b', kind: 'wait', title: 'B', description: '', cases: [{ id: 'c1', trigger: { eventType: 'interaction' } }] },
    ],
    edges: [
      { id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'a' },
      { id: 'e2', from: { nodeId: 'a', port: 'c1' }, to: 'b' },
    ],
  },
  processedEventIds: [],
}
const world: WorldState = { id: 'world', planId: 'plan', randomSeed: 1, elapsedSeconds: 4, paused: false, entities: [], parties: [], events: [], pendingImpacts: [], hiddenTargets: [], scenarios: [scenario], narrative: { processedEventIds: [], memoriesByEntityId: {}, cluesByEntityId: {}, relationshipsByEntityId: {}, stories: [], directorTurns: [] } }

describe('scenario playtest', () => {
  it('isolates a selected node and restores the complete checkpoint', () => {
    const playtest = beginWorldScenarioPlaytest(world, scenario, 'b')!
    expect(playtest.world.paused).toBe(true)
    expect(playtest.world.scenarios[0].enabled).toBe(true)
    expect(playtest.world.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual(['b'])
    const mutated = { ...playtest.world, hiddenTargets: [{ kind: 'brick' as const, id: 'door' }] }
    void mutated
    expect(finishWorldScenarioPlaytest(playtest.session)).toEqual(world)
  })

  it('refuses an unknown node without mutating the input world', () => {
    expect(beginWorldScenarioPlaytest(world, scenario, 'missing')).toBeUndefined()
    expect(world.scenarios[0]).toBe(scenario)
  })
})

it.each(['editor','linked','playing'] as const)('runs exactly the selected gray-raven node from %s and leaves the outer project/run intact', mode => {
  const opening=startWorldScenario(createDefaultWorldScenario('zh-CN','scenario-border-tavern')!)!
  const origin={plan:opening.plan,world:opening.world,prompt:'edited-local-prompt'}
  const editor=mode==='linked' ? { ...origin,plan:{...origin.plan,id:'personal'},world:createEmptyWorldState('personal') } : origin
  const session=createWorkspaceSession(editor)
  if (mode!=='editor') session.beginPlaytest(opening.world, mode==='linked' ? {plan:opening.plan,prompt:origin.prompt} : undefined)
  const before=session.getSnapshot(), previousHistory=session.getHistory(), persisted=session.getPersistentSnapshot()
  const main=before.world.scenarios.find(s=>s.graph.nodes.some(n=>n.id==='scenario-border-tavern-confront'))!
  const staged=stageWorldScenarioRehearsal(before.world,main.id,'scenario-border-tavern-confront')!
  const exit=session.beginNodeRehearsal({...staged,paused:false})
  session.setWorld(advanceWorldScenarios(session.getSnapshot().world))
  expect(getWorldStoryActions(session.getSnapshot().world,opening.plan.structures).map(a=>a.label)).toEqual(['对质黑岩使者'])
  expect(session.getPersistentSnapshot()).toBe(persisted)
  session.setWorld(w=>({...w,elapsedSeconds:99999}))
  exit()
  expect(session.getSnapshot()).toBe(before)
  expect(session.getHistory()).toBe(previousHistory)
  expect(session.getPersistentSnapshot()).toBe(persisted)
  exit()
  session.restorePlaytest()
  expect(session.getSnapshot()).toBe(persisted)
})

it('restores the original scene bricks after rehearsing against the authored plan',()=>{
  const opening=startWorldScenario(createDefaultWorldScenario('zh-CN','scenario-border-tavern')!)!
  const session=createWorkspaceSession({plan:opening.plan,world:opening.world,prompt:'original'})
  session.beginPlaytest(opening.world)
  const prior=session.getSnapshot()
  const temporaryPlan={...prior.plan,bricks:prior.plan.bricks.slice(1)}
  const restore=session.beginNodeRehearsal(prior.world,temporaryPlan)
  expect(session.getSnapshot().plan).toBe(temporaryPlan)
  restore()
  expect(session.getSnapshot()).toBe(prior)
})
