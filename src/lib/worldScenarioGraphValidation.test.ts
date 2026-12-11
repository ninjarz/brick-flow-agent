import { describe, expect, it } from 'vitest'
import type { WorldScenarioGraph, WorldScenarioGraphEdge, WorldScenarioGraphNode, WorldScenarioRuntime } from '../types/world'
import { validateWorldScenario, type WorldScenarioValidationIssue } from './worldScenarioValidation'

const edge = (from: string, to: string, port = 'out'): WorldScenarioGraphEdge => ({ id: `${from}:${port}->${to}`, from: { nodeId: from, port }, to })
const scenario = (nodes: WorldScenarioGraphNode[], edges: WorldScenarioGraphEdge[]): WorldScenarioRuntime => ({
  id: 'flow', assetId: 'graph', title: 'flow', description: 'flow', processedEventIds: [],
  graph: { nodes, edges } satisfies WorldScenarioGraph,
})
const context = { entityIds: ['hero', 'envoy'], structureIds: ['outpost'], essentialEntityIds: ['envoy'] }
const check = (flow: WorldScenarioRuntime) => validateWorldScenario(flow, context)
const found = (issues: WorldScenarioValidationIssue[], code: WorldScenarioValidationIssue['code']) => (
  issues.filter((issue) => issue.code === code).map(({ severity, nodeId, referenceId }) => ({ severity, nodeId, referenceId }))
)

const talkWait = (id: string): WorldScenarioGraphNode => ({ id, kind: 'wait', cases: [{ id: 'talk', trigger: { eventType: 'interaction', actorId: 'hero', targetId: 'envoy' } }] })
const valid = () => scenario([
  { id: 'start', kind: 'start' },
  talkWait('meet'),
  { id: 'say', kind: 'dialogue', lines: [{ id: 'l1', speakerId: 'envoy', text: 'Hello.', durationSeconds: 1 }] },
  { id: 'reveal', kind: 'action', action: { type: 'set-visibility', target: { kind: 'structure', id: 'outpost' }, visible: true } },
  { id: 'again', kind: 'check', cases: [{ id: 'twice', conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: 'flow', stageId: 'meet', minRuns: 2 }] } }] },
  { id: 'end', kind: 'outcome', outcomeId: 'done' },
], [
  edge('start', 'meet'), edge('meet', 'say', 'talk'), edge('say', 'reveal'), edge('reveal', 'again'),
  edge('again', 'end', 'twice'), edge('again', 'meet', 'else'),
])

describe('node graph validation (G3)', () => {
  it('accepts a well-formed graph, including a loop back through a wait node', () => {
    expect(check(valid())).toEqual([])
  })

  it('needs exactly one start node', () => {
    const flow = valid()
    flow.graph!.nodes.push({ id: 'start2', kind: 'start' })
    flow.graph!.edges.push(edge('start2', 'meet'))
    expect(found(check(flow), 'graph-start-count')).toEqual([{ severity: 'error', nodeId: undefined, referenceId: '2' }])
    const none = valid()
    none.graph!.nodes.shift()
    expect(found(check(none), 'graph-start-count')).toEqual([{ severity: 'error', nodeId: undefined, referenceId: '0' }])
  })

  it('reports connections to missing nodes and from missing ports', () => {
    const flow = valid()
    flow.graph!.edges.push(edge('say', 'ghost'), edge('meet', 'end', 'shout'), edge('phantom', 'end'))
    const issues = check(flow)
    expect(found(issues, 'graph-missing-node')).toEqual([
      { severity: 'error', nodeId: 'say', referenceId: 'ghost' },
      { severity: 'error', nodeId: 'phantom', referenceId: 'phantom' },
    ])
    expect(found(issues, 'graph-missing-port')).toEqual([{ severity: 'error', nodeId: 'meet', referenceId: 'shout' }])
  })

  it('accepts the timeout port only when the wait has a timeout', () => {
    const flow = valid()
    flow.graph!.edges.push(edge('meet', 'end', 'timeout'))
    expect(found(check(flow), 'graph-missing-port')).toHaveLength(1)
    ;(flow.graph!.nodes[1] as Extract<WorldScenarioGraphNode, { kind: 'wait' }>).timeoutSeconds = 30
    expect(found(check(flow), 'graph-missing-port')).toEqual([])
  })

  it('warns about nodes the start cannot reach', () => {
    const flow = valid()
    flow.graph!.nodes.push({ id: 'orphan', kind: 'delay', seconds: 1 })
    expect(found(check(flow), 'graph-unreachable-node')).toEqual([{ severity: 'warning', nodeId: 'orphan', referenceId: undefined }])
  })

  it('rejects loops without a wait, dialogue or delay node, and accepts timed ones', () => {
    const loop = (holding: WorldScenarioGraphNode) => scenario([
      { id: 'start', kind: 'start' },
      { id: 'act', kind: 'action', action: { type: 'set-faction', entityId: 'hero', factionId: 'red' } },
      holding,
      { id: 'again', kind: 'check', cases: [{ id: 'stop', conditions: { mode: 'all', conditions: [{ type: 'faction', entityId: 'hero', factionId: 'blue' }] } }] },
      { id: 'end', kind: 'outcome', outcomeId: 'done' },
    ], [edge('start', 'act'), edge('act', holding.id), edge(holding.id, 'again'), edge('again', 'end', 'stop'), edge('again', 'act', 'else')])
    expect(found(check(loop({ id: 'pass', kind: 'delay', seconds: 0 })), 'graph-instant-cycle').map((issue) => issue.nodeId).sort())
      .toEqual(['act', 'again', 'pass'])
    expect(found(check(loop({ id: 'pass', kind: 'delay', seconds: 1 })), 'graph-instant-cycle')).toEqual([])
    const selfLoop = scenario([{ id: 'start', kind: 'start' }, { id: 'spin', kind: 'join', mode: 'any' }], [edge('start', 'spin'), edge('spin', 'spin')])
    expect(found(check(selfLoop), 'graph-instant-cycle')).toEqual([{ severity: 'error', nodeId: 'spin', referenceId: undefined }])
  })

  it('warns about a join with a single input', () => {
    const flow = valid()
    flow.graph!.nodes.push({ id: 'both', kind: 'join', mode: 'all' })
    flow.graph!.edges = flow.graph!.edges.map((item) => item.id === 'say:out->reveal' ? edge('say', 'both') : item)
    flow.graph!.edges.push(edge('both', 'reveal'))
    expect(found(check(flow), 'graph-single-input-join')).toEqual([{ severity: 'warning', nodeId: 'both', referenceId: undefined }])
  })

  it('needs at least one case on a wait node', () => {
    const flow = valid()
    ;(flow.graph!.nodes[1] as Extract<WorldScenarioGraphNode, { kind: 'wait' }>).cases = []
    expect(found(check(flow), 'graph-empty-wait')).toEqual([{ severity: 'error', nodeId: 'meet', referenceId: undefined }])
  })

  it('warns when a check node has no “otherwise” connection', () => {
    const flow = valid()
    flow.graph!.edges = flow.graph!.edges.filter((item) => item.from.port !== 'else')
    expect(found(check(flow), 'graph-check-without-else')).toEqual([{ severity: 'warning', nodeId: 'again', referenceId: undefined }])
  })

  it('warns when an outcome that ends the storyline still has connections', () => {
    const flow = valid()
    flow.graph!.nodes.push({ id: 'after', kind: 'delay', seconds: 1 })
    flow.graph!.edges.push(edge('end', 'after'))
    expect(found(check(flow), 'graph-outcome-continues')).toEqual([{ severity: 'warning', nodeId: 'end', referenceId: undefined }])
    ;(flow.graph!.nodes.find((node) => node.id === 'end') as Extract<WorldScenarioGraphNode, { kind: 'outcome' }>).endStoryline = false
    expect(found(check(flow), 'graph-outcome-continues')).toEqual([])
  })

  it('reports duplicate node, case and choice ids', () => {
    const flow = valid()
    flow.graph!.nodes.push({ id: 'say', kind: 'delay', seconds: 1 })
    const wait = flow.graph!.nodes[1] as Extract<WorldScenarioGraphNode, { kind: 'wait' }>
    wait.cases.push({ ...wait.cases[0] })
    const issues = check(flow)
    expect(found(issues, 'duplicate-node-id')).toEqual([{ severity: 'error', nodeId: 'say', referenceId: 'say' }])
    expect(found(issues, 'duplicate-case-id')).toEqual([{ severity: 'error', nodeId: 'meet', referenceId: 'talk' }])
  })

  it('runs the reference checks of extension spec v2 on every node', () => {
    const flow = scenario([
      { id: 'start', kind: 'start' },
      { id: 'meet', kind: 'wait', cases: [
        { id: 'ghost', trigger: { eventType: 'interaction', actorId: 'ghost', targetId: 'envoy' } },
        { id: 'kill', trigger: { eventType: 'defeated', targetId: 'envoy' } },
        { id: 'enter', trigger: { eventType: 'area-enter', actorId: 'hero', targetId: 'nowhere' } },
      ] },
      { id: 'ask', kind: 'check', cases: [{ id: 'k', conditions: { mode: 'all', conditions: [
        { type: 'clue', entityId: 'nobody', clueId: 'secret' },
        { type: 'stage-status', scenarioId: 'flow', stageId: 'missing-node' },
      ] } }] },
      { id: 'say', kind: 'dialogue', lines: [{ id: 'x', speakerId: 'phantom', text: 'Boo', durationSeconds: 1 }],
        ai: { mode: 'choice', instruction: 'pick', speakerIds: ['spirit'] }, choices: [{ id: 'a', label: 'A' }], fallbackChoiceId: 'z' },
      { id: 'act', kind: 'action', action: { type: 'set-visibility', target: { kind: 'structure', id: 'castle' }, visible: false } },
      { id: 'end', kind: 'outcome', outcomeId: 'done' },
    ], [
      edge('start', 'meet'), edge('meet', 'ask', 'ghost'), edge('meet', 'ask', 'kill'), edge('meet', 'ask', 'enter'),
      edge('ask', 'say', 'k'), edge('ask', 'say', 'else'), edge('say', 'act'), edge('say', 'act', 'a'), edge('act', 'end'),
    ])
    const issues = check(flow)
    expect(found(issues, 'missing-entity').map((issue) => [issue.nodeId, issue.referenceId])).toEqual([
      ['meet', 'ghost'], ['ask', 'nobody'], ['say', 'phantom'], ['say', 'spirit'],
    ])
    expect(found(issues, 'defeated-essential-target')).toEqual([{ severity: 'error', nodeId: 'meet', referenceId: 'envoy' }])
    expect(found(issues, 'missing-area')).toEqual([{ severity: 'error', nodeId: 'meet', referenceId: 'nowhere' }])
    expect(found(issues, 'missing-stage')).toEqual([{ severity: 'error', nodeId: 'ask', referenceId: 'missing-node' }])
    expect(found(issues, 'missing-ai-fallback')).toEqual([{ severity: 'error', nodeId: 'say', referenceId: 'z' }])
    expect(found(issues, 'missing-structure')).toEqual([{ severity: 'error', nodeId: 'act', referenceId: 'castle' }])
  })

  it('counts clues and protection releases granted by graph action nodes', () => {
    const flow = valid()
    flow.graph!.nodes.push(
      { id: 'grant', kind: 'action', action: { type: 'grant-clue', entityId: 'hero', clue: { id: 'secret', text: 's', kind: 'fact', confidence: 1, tags: [] } } },
      { id: 'release', kind: 'action', action: { type: 'set-essential', entityId: 'envoy', essential: false } },
    )
    const wait = flow.graph!.nodes[1] as Extract<WorldScenarioGraphNode, { kind: 'wait' }>
    wait.cases.push({ id: 'kill', trigger: { eventType: 'defeated', targetId: 'envoy', conditions: { mode: 'all', conditions: [{ type: 'clue', entityId: 'hero', clueId: 'secret' }] } } })
    flow.graph!.edges.push(edge('meet', 'grant', 'kill'), edge('grant', 'release'), edge('release', 'end'))
    const issues = validateWorldScenario(flow, { ...context, grantedClueIds: [] })
    expect(found(issues, 'defeated-essential-target')).toEqual([])
    expect(found(issues, 'missing-clue-source')).toEqual([])
  })
})
