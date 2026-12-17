import { cloneElement, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type {
  WorldEvent,
  WorldScenarioGraph,
  WorldScenarioGraphNode,
  WorldScenarioRuntime,
  WorldState,
} from '../types/world'
import { WorldScenarioGraphEditor } from '../components/WorldScenarioGraphEditor'
import { WorldScenarioGraphInspector } from '../components/WorldScenarioGraphInspector'
import { createEmptyWorldState, createWorldEntity, parseStoredWorldState } from './worldEntity'
import {
  addGraphNode,
  canConnectGraph,
  connectGraph,
  createGraphNode,
  createWorldScenarioGraphFlow,
  deleteGraphNodes,
  duplicateGraphNode,
  graphNodeGeometry,
  graphNodeKinds,
  layoutScenarioGraph,
  replaceGraphNode,
  resolveGraphPositions,
  startGraphAtNode,
  suggestGraphPort,
} from './worldScenarioGraphAuthoring'
import { graphActiveDialogue } from './worldScenarioGraph'
import { graphNodeRowTexts } from './worldScenarioGraphText'
import { beginWorldScenarioPlaytest } from './worldScenarioPlaytest'
import { advanceWorldScenarios } from './worldScenarioRuntime'
import { validateWorldScenario } from './worldScenarioValidation'
import { buildWorldNarrativeFeed } from './worldNarrativeFeed'
import { beginWorldDirectorPlayback, finishWorldDirectorPlayback } from './worldDirectorPlayback'
import { inspectWorldScenarioRuntime } from './worldScenarioDiagnostics'

const knight = worldEntityDefinitionById.get('knight')!
const zh = true
const defaults = { zh, entityIds: ['roland', 'envoy'] }

const node = <K extends WorldScenarioGraphNode['kind']>(graph: WorldScenarioGraph, id: string) => (
  graph.nodes.find((candidate) => candidate.id === id) as Extract<WorldScenarioGraphNode, { kind: K }>
)
/** Same as dropping a node from the palette onto a port: create, connect, return its id. */
const add = <K extends WorldScenarioGraphNode['kind']>(
  graph: WorldScenarioGraph,
  kind: K,
  from: { nodeId: string; port: string } | undefined,
  edit: (node: Extract<WorldScenarioGraphNode, { kind: K }>) => WorldScenarioGraphNode = (item) => item,
) => {
  const created = edit(createGraphNode(kind, graph, defaults, { x: 0, y: 0 }) as Extract<WorldScenarioGraphNode, { kind: K }>)
  return { graph: addGraphNode(graph, created, from), id: created.id }
}

const world = (scenario: WorldScenarioRuntime, entityIds: string[], extra: Partial<WorldState> = {}): WorldState => ({
  ...createEmptyWorldState('graph-authoring'),
  entities: entityIds.map((id, index) => createWorldEntity(knight, { id, name: { roland: '罗兰', envoy: '黑岩使者', tang: '唐僧' }[id] ?? id, factionId: 'blue', transform: { x: index * 6, z: 0 } })),
  scenarios: [scenario],
  ...extra,
})
const step = (state: WorldState, timeSeconds: number, ...events: WorldEvent[]) => advanceWorldScenarios({ ...state, elapsedSeconds: timeSeconds, events: [...state.events, ...events] })
const roundTrip = (state: WorldState) => parseStoredWorldState(JSON.parse(JSON.stringify(state)), state.planId)!

/** Design doc ch. 2, example 1: confronting the Black Rock envoy. */
const buildConfrontation = () => {
  let flow = createWorldScenarioGraphFlow([], ['roland', 'envoy'], [], 'zh-CN')
  let graph = flow.graph!
  const wait = graph.nodes.find((item) => item.kind === 'wait')!
  const say = add(graph, 'dialogue', { nodeId: wait.id, port: 'c1' }, (item) => ({
    ...item,
    title: '对质',
    lines: [
      { id: 'l1', speakerId: 'roland', text: '商队在哪？', durationSeconds: 1 },
      { id: 'l2', speakerId: 'envoy', text: '你永远不会知道。', durationSeconds: 1 },
      { id: 'l3', speakerId: 'roland', text: '那就打到你说。', durationSeconds: 1 },
      { id: 'l4', speakerId: 'envoy', text: '来吧。', durationSeconds: 1 },
    ],
  }))
  graph = say.graph
  const hostile = add(graph, 'action', { nodeId: say.id, port: 'out' }, (item) => ({ ...item, action: { type: 'set-faction', entityId: 'envoy', factionId: 'red' } }))
  graph = hostile.graph
  // Second connection from the same port: both actions run at once.
  const reveal = add(graph, 'action', { nodeId: say.id, port: 'out' }, (item) => ({ ...item, action: { type: 'set-visibility', target: { kind: 'structure', id: 'outpost' }, visible: true } }))
  graph = reveal.graph
  const join = add(graph, 'join', { nodeId: hostile.id, port: 'out' })
  graph = connectGraph(join.graph, { nodeId: reveal.id, port: 'out' }, join.id)
  const next = add(graph, 'wait', { nodeId: join.id, port: 'out' }, (item) => ({
    ...item,
    title: '怎么打',
    cases: [
      { id: 'c1', label: '原地迎战', trigger: { eventType: 'defeated', targetId: 'envoy' } },
      { id: 'c2', label: '奇袭前哨', trigger: { eventType: 'area-enter', actorId: 'roland', targetId: 'courtyard' } },
    ],
  }))
  graph = next.graph
  const fought = add(graph, 'outcome', { nodeId: next.id, port: 'c1' }, (item) => ({ ...item, outcomeId: 'fought' }))
  graph = fought.graph
  const raid = add(graph, 'outcome', { nodeId: next.id, port: 'c2' }, (item) => ({ ...item, outcomeId: 'raid' }))
  graph = raid.graph
  graph = replaceGraphNode(graph, { ...node<'wait'>(graph, wait.id), title: '罗兰 ↔ 使者' })
  flow = {
    ...flow,
    enabled: true,
    areas: [{ id: 'courtyard', name: '庭院', shape: { kind: 'box', minX: 20, maxX: 30, minZ: -5, maxZ: 5 } }],
    graph: { ...graph, nodes: graph.nodes.map((item) => ({ ...item, position: layoutScenarioGraph(graph)[item.id] })) },
  }
  return { flow, ids: { wait: wait.id, say: say.id, hostile: hostile.id, reveal: reveal.id, join: join.id, next: next.id } }
}

/** Design doc ch. 2, example 2: the temple guardians revive the monk up to four times. */
const buildGuardians = () => {
  let flow = createWorldScenarioGraphFlow([], ['tang'], [], 'zh-CN')
  let graph = flow.graph!
  const wait = graph.nodes.find((item) => item.kind === 'wait')!
  graph = replaceGraphNode(graph, { ...node<'wait'>(graph, wait.id), title: '唐僧倒地', cooldownSeconds: 20, cases: [{ id: 'c1', trigger: { eventType: 'downed', targetId: 'tang' } }] })
  const check = add(graph, 'check', { nodeId: wait.id, port: 'c1' }, (item) => ({
    ...item,
    cases: [{ id: 'c1', label: '是', conditions: { mode: 'all', conditions: [{ type: 'stage-status', scenarioId: flow.id, stageId: wait.id, minRuns: 4 }] } }],
  }))
  graph = check.graph
  const end = add(graph, 'outcome', { nodeId: check.id, port: 'c1' }, (item) => ({ ...item, outcomeId: 'pilgrimage-broken', haltCampaign: true }))
  graph = end.graph
  const delay = add(graph, 'delay', { nodeId: check.id, port: 'else' }, (item) => ({ ...item, seconds: 8.5 }))
  graph = delay.graph
  const heal = add(graph, 'action', { nodeId: delay.id, port: 'out' }, (item) => ({ ...item, action: { type: 'set-health', entityId: 'tang', mode: 'set-ratio', value: 0.7 } }))
  // The loop: one connection back to the wait node.
  graph = connectGraph(heal.graph, { nodeId: heal.id, port: 'out' }, wait.id)
  flow = { ...flow, enabled: true, campaignId: 'xy', graph }
  return { flow, ids: { wait: wait.id, check: check.id, delay: delay.id, heal: heal.id } }
}

const context = (extra: { structureIds?: string[]; areaIds?: string[] } = {}) => ({
  entityIds: ['roland', 'envoy', 'tang'], structureIds: extra.structureIds ?? [], areaIds: extra.areaIds ?? [],
})

describe('node graph authoring (G4)', () => {
  it('builds the envoy confrontation from scratch: valid, saved, reopened and played', () => {
    const { flow, ids } = buildConfrontation()
    expect(validateWorldScenario(flow, context({ structureIds: ['outpost'] }))).toEqual([])

    let state = world(flow, ['roland', 'envoy'], { hiddenTargets: [{ kind: 'structure', id: 'outpost' }] })
    // Save and reopen before playing.
    state = roundTrip(state)
    expect(state.scenarios[0].graph).toEqual(flow.graph)

    state = step(state, 0)
    state = step(state, 1, { id: 'talk', timeSeconds: 1, type: 'interaction', actorId: 'roland', targetId: 'envoy' })
    expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual([ids.say])
    // The story dock, the live feed and the director see the graph dialogue.
    expect(graphActiveDialogue(state, state.scenarios[0])).toMatchObject({ stageId: ids.say, eventId: 'talk', lineIndex: 0, source: 'authored' })
    expect(graphActiveDialogue(state, state.scenarios[0])?.generatedDialogue?.map((line) => line.id)).toEqual(['l1', 'l2', 'l3', 'l4'])
    expect(buildWorldNarrativeFeed(state).find((item) => item.kind === 'active-dialogue')).toMatchObject({ title: '对质', blocks: [{ text: '商队在哪？' }] })
    expect(inspectWorldScenarioRuntime(state)).toEqual([])
    // A director turn pauses the dialogue; the line resumes with its remaining time.
    const lineEnds = state.scenarios[0].graphState!.tokens[0].dialogue!.lineEndsAtSeconds
    const playback = beginWorldDirectorPlayback(state)
    expect(playback.session.suspendedScenarioIds).toEqual([flow.id])
    const resumed = finishWorldDirectorPlayback({ ...playback.world, elapsedSeconds: state.elapsedSeconds + 10 }, playback.session)
    expect(resumed.scenarios[0].graphState?.tokens[0].dialogue?.lineEndsAtSeconds).toBe(lineEnds + 10)
    for (let time = 1.5; time <= 6; time += 0.5) state = step(state, time)
    expect(graphActiveDialogue(state, state.scenarios[0])).toBeUndefined()
    expect(state.entities.find((entity) => entity.id === 'envoy')?.factionId).toBe('red')
    expect(state.hiddenTargets).toEqual([])
    expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual([ids.next])

    // Reopen mid-run: the token stays on the second wait node.
    state = roundTrip(state)
    state = step(state, 7, { id: 'enter', timeSeconds: 7, type: 'area-enter', actorId: 'roland', targetId: 'courtyard' })
    expect(state.scenarios[0].outcomeId).toBe('raid')
    expect(state.scenarios[0].graphState?.ended).toBe(true)
  })

  it('playtests the confrontation from its second wait node', () => {
    const { flow, ids } = buildConfrontation()
    let state = world(flow, ['roland', 'envoy'], {
      events: [{ id: 'old-defeat', timeSeconds: 0, type: 'defeated', actorId: 'roland', targetId: 'envoy' }],
      elapsedSeconds: 1,
    })
    const playtest = beginWorldScenarioPlaytest(state, flow, ids.next)!
    expect(playtest.world.scenarios[0].graphState?.tokens).toMatchObject([{ nodeId: ids.next }])
    state = { ...playtest.world, paused: false }
    // An event from before the playtest does not count.
    state = step(state, 2)
    expect(state.scenarios[0].outcomeId).toBeUndefined()
    state = step(state, 3, { id: 'win', timeSeconds: 3, type: 'defeated', actorId: 'roland', targetId: 'envoy' })
    expect(state.scenarios[0].outcomeId).toBe('fought')
    expect(beginWorldScenarioPlaytest(state, flow, 'missing-node')).toBeUndefined()
  })

  it('builds the temple guardians loop from scratch and stops after the fourth fall', () => {
    const { flow, ids } = buildGuardians()
    expect(validateWorldScenario(flow, context())).toEqual([])
    const sideQuest = { ...createWorldScenarioGraphFlow([flow], ['tang'], [], 'zh-CN'), enabled: true, campaignId: 'xy' }
    let state = roundTrip({ ...world(flow, ['tang']), scenarios: [flow, sideQuest] })
    expect(state.scenarios[0].graph).toEqual(flow.graph)
    state = step(state, 0)
    const fall = (time: number) => ({ id: `fall-${time}`, timeSeconds: time, type: 'downed' as const, actorId: 'tang', targetId: 'tang' })
    for (const [index, time] of [1, 40, 80].entries()) {
      state = step(state, time, fall(time))
      expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual([ids.delay])
      state = step(state, time + 9)
      expect(state.scenarios[0].graphState?.nodeRunCounts[ids.heal]).toBe(index + 1)
      state = step(state, time + 9.5)
      expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual([ids.wait])
    }
    // During the cooldown a fall does not count.
    state = step(state, 95, fall(95))
    expect(state.scenarios[0].graphState?.nodeRunCounts[ids.wait]).toBe(3)
    state = step(state, 120, fall(120))
    expect(state.scenarios[0].outcomeId).toBe('pilgrimage-broken')
    expect(state.scenarios[0].graphState?.ended).toBe(true)
    // "Halt the campaign" stops the other storylines of the same campaign.
    expect(state.scenarios[1].haltedAtSeconds).toBe(120)
  })

  it('connects ports, refuses invalid connections and keeps parallel ones', () => {
    const { flow, ids } = buildConfrontation()
    const graph = flow.graph!
    const start = graph.nodes.find((item) => item.kind === 'start')!
    expect(canConnectGraph(graph, { nodeId: ids.say, port: 'out' }, ids.hostile)).toBe(false) // duplicate
    expect(canConnectGraph(graph, { nodeId: ids.say, port: 'out' }, start.id)).toBe(false) // start has no input
    expect(canConnectGraph(graph, { nodeId: ids.say, port: 'nope' }, ids.join)).toBe(false) // missing port
    expect(canConnectGraph(graph, { nodeId: ids.join, port: 'out' }, ids.wait)).toBe(true) // loop back is fine
    expect(graph.edges.filter((edge) => edge.from.nodeId === ids.say && edge.from.port === 'out')).toHaveLength(2)
  })

  it('drops the connections of a removed case, a deleted node and keeps a duplicate unconnected', () => {
    const { flow, ids } = buildConfrontation()
    let graph = flow.graph!
    const next = node<'wait'>(graph, ids.next)
    graph = replaceGraphNode(graph, { ...next, cases: next.cases.filter((item) => item.id !== 'c2') })
    expect(graph.edges.some((edge) => edge.from.nodeId === ids.next && edge.from.port === 'c2')).toBe(false)
    expect(graph.edges.some((edge) => edge.from.nodeId === ids.next && edge.from.port === 'c1')).toBe(true)
    const deleted = deleteGraphNodes(graph, [ids.join])
    expect(deleted.edges.some((edge) => edge.to === ids.join || edge.from.nodeId === ids.join)).toBe(false)
    const copy = duplicateGraphNode(graph, ids.say)
    expect(copy.nodeId).not.toBe(ids.say)
    expect(copy.graph.edges).toEqual(graph.edges)
    expect(node<'dialogue'>(copy.graph, copy.nodeId!).lines.map((line) => line.id)).toEqual([`${copy.nodeId}-l1`, `${copy.nodeId}-l2`, `${copy.nodeId}-l3`, `${copy.nodeId}-l4`])
    expect(suggestGraphPort(graph, ids.next)).toEqual({ nodeId: ids.next, port: 'c1' })
    expect(suggestGraphPort(graph, 'outcome-1')).toBeUndefined()
  })

  it('lays the graph out in layers without overlaps and ignores the loop back', () => {
    const { flow, ids } = buildGuardians()
    const positions = layoutScenarioGraph(flow.graph!)
    const column = (id: string) => Math.round((positions[id].x - 40) / 288)
    const start = flow.graph!.nodes.find((item) => item.kind === 'start')!.id
    expect([start, ids.wait, ids.check, ids.delay, ids.heal].map(column)).toEqual([0, 1, 2, 3, 4])
    const boxes = flow.graph!.nodes.map((item) => ({ ...positions[item.id], ...graphNodeGeometry(item) }))
    for (const a of boxes) for (const b of boxes) {
      if (a === b) continue
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      expect(overlap).toBe(false)
    }
    expect(Object.keys(resolveGraphPositions(flow.graph!))).toHaveLength(flow.graph!.nodes.length)
  })

  it('writes readable text on the cards', () => {
    const { flow, ids } = buildConfrontation()
    const names = new Map([['roland', '罗兰'], ['envoy', '黑岩使者'], ['outpost', '黑岩前哨'], ['courtyard', '庭院']])
    const text = (id: string) => graphNodeRowTexts(node(flow.graph!, id), { zh, names })
    expect(text(ids.wait)).toEqual(['罗兰 ↔ 黑岩使者 交谈'])
    expect(text(ids.say)).toEqual(['罗兰：商队在哪？ · 共 4 句', '结束'])
    expect(text(ids.hostile)).toEqual(['黑岩使者 → 红方'])
    expect(text(ids.reveal)).toEqual(['显示 黑岩前哨'])
    expect(text(ids.join)).toEqual(['全部到达'])
    expect(text(ids.next)).toEqual(['原地迎战 · 黑岩使者 被击败', '奇袭前哨 · 罗兰 进入 庭院'])
    const outcome = flow.graph!.nodes.find((item) => item.kind === 'outcome')!
    expect(graphNodeRowTexts(outcome, { zh, names })).toEqual(['fought · 锁定'])
  })

  it('warns about a command to a character hidden earlier on the same action chain', () => {
    const flow = createWorldScenarioGraphFlow([], ['roland', 'envoy'], [], 'zh-CN')
    let graph = flow.graph!
    const wait = graph.nodes.find((item) => item.kind === 'wait')!
    const hide = add(graph, 'action', { nodeId: wait.id, port: 'c1' }, (item) => ({ ...item, action: { type: 'set-visibility', target: { kind: 'entity', id: 'envoy' }, visible: false } }))
    const pause = add(hide.graph, 'delay', { nodeId: hide.id, port: 'out' })
    const order = add(pause.graph, 'action', { nodeId: pause.id, port: 'out' }, (item) => ({ ...item, action: { type: 'issue-command', entityId: 'envoy', command: { type: 'stop' } } }))
    graph = order.graph
    const issues = validateWorldScenario({ ...flow, graph }, context())
    expect(issues.filter((issue) => issue.code === 'command-after-hide')).toEqual([{ code: 'command-after-hide', severity: 'warning', nodeId: order.id, referenceId: 'envoy' }])
  })

  it('starts a playtest token that ignores events from before it', () => {
    const { flow, ids } = buildGuardians()
    const started = startGraphAtNode(flow, ids.wait, { elapsedSeconds: 5, events: [{ id: 'old', timeSeconds: 4, type: 'downed', actorId: 'tang', targetId: 'tang' }] })!
    expect(started.graphState).toMatchObject({ tokens: [{ nodeId: ids.wait, activatedAtSeconds: 5, afterEventId: 'old' }], consumedEventIds: ['old'] })
    let state = step(world(started, ['tang'], { events: [{ id: 'old', timeSeconds: 4, type: 'downed', actorId: 'tang', targetId: 'tang' }], elapsedSeconds: 5 }), 6)
    expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual([ids.wait])
    state = step(state, 7, { id: 'new', timeSeconds: 7, type: 'downed', actorId: 'tang', targetId: 'tang' })
    expect(state.scenarios[0].graphState?.tokens.map((token) => token.nodeId)).toEqual([ids.delay])
  })

  it('renders the canvas and an inspector for every node kind', () => {
    const { flow } = buildConfrontation()
    const guardians = { ...buildGuardians().flow, id: 'guardian-secondary' }
    const entities = world(flow, ['roland', 'envoy', 'tang']).entities
    const graph: WorldScenarioGraph = {
      nodes: [...flow.graph!.nodes, ...graphNodeKinds.filter((kind) => kind !== 'start').map((kind, index) => createGraphNode(kind, flow.graph!, defaults, { x: 900, y: 40 + index * 80 }))
        .map((item, index) => ({ ...item, id: `extra-${index}` }))],
      edges: flow.graph!.edges,
    }
    const state = step(step(world({ ...flow, graph }, ['roland', 'envoy']), 0), 1, { id: 'talk', timeSeconds: 1, type: 'interaction', actorId: 'roland', targetId: 'envoy' })
    const running = state.scenarios[0]
    const editor = createElement(WorldScenarioGraphEditor, {
      scenarios: [running, guardians],
      selectedScenarioId: running.id,
      selectedNodeId: running.graph!.nodes[1].id,
      issuesByScenarioId: {
        [running.id]: validateWorldScenario(running, context({ structureIds: ['outpost'] })),
        [guardians.id]: validateWorldScenario(guardians, context()),
      },
      textContext: { zh, names: new Map([['roland', '罗兰'], ['envoy', '黑岩使者']]) },
      entities,
      locale: 'zh-CN',
      elapsedSeconds: 2,
      inspectorOpen: true,
      canContinueStory: true,
      onToggleInspector: () => undefined,
      onContinueStory: () => undefined,
      onSelectNode: () => undefined,
      onOpenNode: () => undefined,
      onSelectScenario: () => undefined,
      onChangeScenarioGraph: () => undefined,
      onUpdateScenarioGroups: () => undefined,
      onMoveScenarioLane: () => undefined,
      onResetAllLanesLayout: () => undefined,
      onAddScenario: () => undefined,
      onRenameScenario: () => undefined,
      onToggleScenarioEnabled: () => undefined,
      onRestartScenario: () => undefined,
      onDuplicateScenario: () => undefined,
      onDeleteScenario: () => undefined,
      onPlaytestNode: () => undefined,
    })
    const html = renderToStaticMarkup(editor)
    expect(html).not.toContain('scenario-trace-jump')
    expect(html).not.toContain('data-trace-state')
    const playing = renderToStaticMarkup(cloneElement(editor, { playMode: true }))
    expect(playing).toContain('aria-label="定位当前节点"')
    expect(playing).toContain('aria-label="节点执行状态"')
    expect(playing).toContain('data-trace-state="active"')
    expect(playing).toContain('data-trace-state="completed"')
    expect(playing).toContain('data-trace-state="pending"')
    expect(playing).toContain('本线暂无执行或等待中的节点')
    const english = renderToStaticMarkup(cloneElement(editor, { playMode: true, locale: 'en-US' }))
    expect(english).toContain('aria-label="Locate current node"')
    expect(english).toContain('aria-label="Execution states"')
    for (const item of graph.nodes) expect(html).toContain(`data-node-id="${item.id}"`)
    for (const item of guardians.graph!.nodes) expect(html).toContain(`data-node-id="${item.id}"`)
    expect(html).toContain('has-token')
    expect(html).toContain('罗兰 ↔ 黑岩使者 交谈')
    expect(html).toContain('节点面板')
    expect(html).toContain('scenario-swimlane')

    const authoring = { entities, structures: [], bricks: [], areas: flow.areas ?? [], scenarios: [running], zh }
    for (const item of graph.nodes) {
      const inspector = renderToStaticMarkup(createElement(WorldScenarioGraphInspector, {
        scenario: running, node: item, context: authoring, issues: [{ severity: 'warning', text: '提醒' }],
        tokens: running.graphState?.tokens.filter((token) => token.nodeId === item.id) ?? [], runCount: 1, elapsedSeconds: 2,
        onChange: () => undefined, onDelete: () => undefined, onDuplicate: () => undefined, onPlaytest: () => undefined,
      }))
      expect(inspector).toContain(item.id)
      expect(inspector).toContain('删除节点')
    }
    const choice: WorldScenarioGraphNode = { id: 'ask', kind: 'dialogue', lines: [], ai: { mode: 'choice', instruction: '选', speakerIds: ['envoy'] }, choices: [{ id: 'c1', label: '交易' }], fallbackChoiceId: 'c1' }
    expect(renderToStaticMarkup(createElement(WorldScenarioGraphInspector, {
      scenario: running, node: choice, context: authoring, issues: [], tokens: [], runCount: 0,
      onChange: () => undefined, onDelete: () => undefined, onDuplicate: () => undefined,
    }))).toContain('保底选项')
  })
})
