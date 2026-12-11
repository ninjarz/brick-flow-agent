import { describe, expect, it } from 'vitest'
import type { WorldScenarioGraph, WorldScenarioRuntime } from '../types/world'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import { validateWorldScenario } from './worldScenarioValidation'

const scenario = (graph: WorldScenarioGraph, overrides: Partial<WorldScenarioRuntime> = {}): WorldScenarioRuntime => ({
  id: 'flow',
  assetId: 'asset',
  title: 'Flow',
  description: 'Flow',
  processedEventIds: [],
  graph,
  ...overrides,
})

const context = { entityIds: ['hero', 'friend', 'boss'], structureIds: ['gate'] }
const codes = (issues: ReturnType<typeof validateWorldScenario>) => issues.map((issue) => issue.code)

describe('scenario validation: extensions v2', () => {
  it('rejects defeated triggers on essential entities unless protection is released (E1)', () => {
    const g1 = scenarioGraph()
    const w1 = g1.wait('fight', { kill: { eventType: 'defeated', targetId: 'boss' } })
    g1.chain(g1.start(), w1)
    g1.link(g1.port(w1, 'kill'), g1.outcome('end', 'done'))
    expect(codes(validateWorldScenario(scenario(g1.build()), { ...context, essentialEntityIds: ['boss'] }))).toContain('defeated-essential-target')

    const g2 = scenarioGraph()
    const rel = g2.act('release', { type: 'set-essential', entityId: 'boss', essential: false })
    const w2 = g2.wait('fight', { kill: { eventType: 'defeated', targetId: 'boss' } })
    g2.chain(g2.start(), rel, w2)
    g2.link(g2.port(w2, 'kill'), g2.outcome('end', 'done'))
    expect(codes(validateWorldScenario(scenario(g2.build()), { ...context, essentialEntityIds: ['boss'] }))).not.toContain('defeated-essential-target')
  })

  it('checks areas, definitions, triggers and extension references', () => {
    const g = scenarioGraph()
    const w = g.wait('a', {
      enter: {
        eventType: 'area-enter',
        actorId: 'hero',
        targetId: 'nowhere',
        alternatives: [{ eventType: 'health-threshold', targetId: 'hero' }],
        conditions: {
          mode: 'all',
          conditions: [
            { type: 'definition', entityId: 'ghost', definitionId: 'no-such-definition' },
            { type: 'stage-status', scenarioId: 'flow', stageId: 'missing-stage' },
          ],
        },
      },
    })
    const tp = g.act('tp', { type: 'teleport', entityId: 'hero', target: { kind: 'structure', id: 'no-gate' } })
    const rel = g.act('rel', { type: 'adjust-relationship', fromId: 'hero', toId: 'stranger', reason: 'x' })
    g.chain(g.start(), w)
    g.chain(g.port(w, 'enter'), tp, rel, g.outcome('end', 'done'))
    const issues = validateWorldScenario(
      scenario(g.build(), { areas: [{ id: 'yard', name: 'Yard', shape: { kind: 'circle', x: 0, z: 0, radius: 2 } }] }),
      context,
    )
    const found = issues.map((issue) => `${issue.code}:${issue.referenceId ?? ''}`)
    expect(found).toEqual(expect.arrayContaining([
      'missing-area:nowhere',
      'invalid-trigger:',
      'missing-entity:ghost',
      'missing-definition:no-such-definition',
      'missing-stage:missing-stage',
      'missing-structure:no-gate',
      'missing-entity:stranger',
    ]))
  })

  it('accepts areas declared by other storylines', () => {
    const g = scenarioGraph()
    const w = g.wait('a', { enter: { eventType: 'area-enter', actorId: 'hero', targetId: 'shared-area' } })
    g.chain(g.start(), w)
    g.link(g.port(w, 'enter'), g.outcome('end', 'done'))
    const issues = validateWorldScenario(scenario(g.build()), { ...context, areaIds: ['shared-area'] })
    expect(codes(issues)).not.toContain('missing-area')
  })

  it('warns about commands issued after hiding the entity (R6)', () => {
    const g = scenarioGraph()
    const hide = g.act('hide', { type: 'set-visibility', target: { kind: 'entity', id: 'boss' }, visible: false })
    const cmd = g.act('cmd', { type: 'issue-command', entityId: 'boss', command: { type: 'stop' } })
    g.chain(g.start(), hide, cmd, g.outcome('end', 'done'))
    const issues = validateWorldScenario(scenario(g.build()), context)
    expect(issues).toContainEqual(expect.objectContaining({ code: 'command-after-hide', severity: 'warning', referenceId: 'boss' }))
  })

  it('reports clues that nothing grants when clue sources are provided', () => {
    const g = scenarioGraph()
    const w = g.wait('a', {
      talk: {
        eventType: 'interaction',
        actorId: 'hero',
        targetId: 'friend',
        conditions: { mode: 'all', conditions: [{ type: 'clue', entityId: 'hero', clueId: 'hp-snape-trusted' }] },
      },
    })
    g.chain(g.start(), w)
    g.link(g.port(w, 'talk'), g.outcome('end', 'done'))
    const consumer = scenario(g.build())
    expect(codes(validateWorldScenario(consumer, context))).not.toContain('missing-clue-source')
    expect(codes(validateWorldScenario(consumer, { ...context, grantedClueIds: ['hp-clue-snape-trusted'] }))).toContain('missing-clue-source')
  })
})
