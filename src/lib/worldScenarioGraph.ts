/**
 * Node graph storylines (docs/world_scenario_node_graph_design_zh.md).
 *
 * A storyline is a directed graph of small nodes. Tokens sit on nodes: instant nodes
 * (start, check, action, join, outcome) pass the token on in the same step; wait,
 * dialogue and delay nodes hold it until their event, last line or time arrives.
 * An output port connected to several nodes forks the token (parallel paths).
 *
 * The runtime helpers it needs (trigger matching, conditions, actions, dialogue
 * bubbles) are injected by `worldScenarioRuntime` to avoid an import cycle.
 */
import type {
  WorldEvent,
  WorldScenarioAction,
  WorldScenarioAiConfig,
  WorldScenarioConditionGroup,
  WorldScenarioDialogueLine,
  WorldScenarioGraph,
  WorldScenarioGraphNode,
  WorldScenarioGraphState,
  WorldScenarioGraphToken,
  WorldScenarioRuntime,
  WorldScenarioTrigger,
  WorldState,
} from '../types/world'
import { makeScenarioDialogueStoryId } from './worldScenarioDialogueId'
import type { ScenarioEffect } from './worldScenarioExtensions'

export type WorldScenarioPendingAiView = {
  stageId: string
  eventId: string
  branchId?: string
  requestedAtSeconds: number
}

export type WorldScenarioActiveDialogueView = {
  stageId: string
  eventId: string
  branchId?: string
  generatedDialogue: WorldScenarioDialogueLine[]
  source: 'authored' | 'ai'
  lineIndex: number
  lineEndsAtSeconds: number
}

export type WorldScenarioAiNodeView = {
  id: string
  title: string
  description: string
  ai: WorldScenarioAiConfig
  dialogue: WorldScenarioDialogueLine[]
  branches: Array<{
    id: string
    title: string
    aiGuidance?: string
    dialogue?: WorldScenarioDialogueLine[]
  }>
}

export const maxGraphTransitionsPerStep = 64

type DialogueNode = Extract<WorldScenarioGraphNode, { kind: 'dialogue' }>

export type ScenarioGraphContext = {
  /** False during a dialogue read-ahead: wait nodes do not consume new events. */
  allowTransitions: boolean
  /** `advanceWorldScenarios({ enableAi: true })`: AI dialogue nodes request a model call. */
  aiRequests: boolean
  /** `enableAi: false`: pending AI requests resolve to their authored fallback. */
  aiDisabled: boolean
  /** Last event of the step input; new tokens only see events after it. */
  stepCutoffEventId?: string
  /** Event ids of the step input (become `processedEventIds` when a wait fires). */
  stepEventIds?: string[]
  /** Events already claimed by storylines of the same mutex group (shared, mutated). */
  claimedEventIds: Set<string>
  /**
   * Converted stages: the old event window. A wait sees every event its storyline has not
   * processed yet (events during a dialogue still count), firing marks all events of the step
   * as processed, and a token that reaches a wait only starts matching on the next step.
   */
  legacyEventWindow?: boolean
  /**
   * Converted stages: whether a matched case waits for a free dialogue lane ('check') and also
   * takes it in this step ('occupy': it plays dialogue or asks the AI; delayed actions only check).
   */
  waitLane?: (node: WorldScenarioGraphNode, caseId: string) => 'none' | 'check' | 'occupy'
  /** Where a wait node's cooldown starts (default: when the token arrived). */
  cooldownBase?: (token: WorldScenarioGraphToken, node: WorldScenarioGraphNode) => number | undefined
  laneOccupied: () => boolean
  occupyLane: () => void
  effects: ScenarioEffect[]
  matchesTrigger: (world: WorldState, event: WorldEvent, trigger: WorldScenarioTrigger, token: WorldScenarioGraphToken, node: WorldScenarioGraphNode) => boolean
  evaluateConditions: (world: WorldState, group: WorldScenarioConditionGroup, activatedAtSeconds: number) => boolean
  applyAction: (world: WorldState, scenario: WorldScenarioRuntime, action: WorldScenarioAction, event: WorldEvent) => WorldState
  showDialogueLine: (
    world: WorldState,
    scenario: WorldScenarioRuntime,
    lines: WorldScenarioDialogueLine[],
    lineIndex: number,
    lineEndsAtSeconds: number,
  ) => WorldState
}

/** Output ports of a node (see the type comment on `WorldScenarioGraphNode`). */
export const graphNodePorts = (node: WorldScenarioGraphNode): string[] => {
  switch (node.kind) {
    case 'wait': return [...node.cases.map((item) => item.id), ...(node.timeoutSeconds !== undefined ? ['timeout'] : [])]
    case 'check': return [...node.cases.map((item) => item.id), 'else']
    case 'dialogue': return ['out', ...(node.choices ?? []).map((choice) => choice.id)]
    default: return ['out']
  }
}

/** Entity ids a graph refers to directly (triggers, dialogue participants); used to infer the cast. */
export const graphReferencedEntityIds = (graph: WorldScenarioGraph): string[] => graph.nodes.flatMap((node) => {
  if (node.kind === 'wait') return node.cases.flatMap((item) => [item.trigger, ...(item.trigger.alternatives ?? [])]).flatMap((trigger) => [trigger.actorId, trigger.targetId])
  if (node.kind === 'dialogue') return [
    ...[...node.lines, ...(node.choices ?? []).flatMap((choice) => choice.lines ?? [])]
      .flatMap((line) => [line.speakerId, line.listenerId]),
    ...(node.ai?.speakerIds ?? []),
  ]
  return []
}).filter((id): id is string => typeof id === 'string' && id.length > 0)

export const createScenarioGraphState = (graph: WorldScenarioGraph, nowSeconds: number): WorldScenarioGraphState => {
  const starts = graph.nodes.filter((node) => node.kind === 'start')
  return {
    tokens: starts.map((node, index) => ({ id: `token-${index + 1}`, nodeId: node.id, status: 'running', activatedAtSeconds: nowSeconds })),
    nodeRunCounts: {},
    nodeLastFiredAt: {},
    joinArrivals: {},
    consumedEventIds: [],
    nextTokenSeq: starts.length,
  }
}

export const graphHasDialogueToken = (scenario: Pick<WorldScenarioRuntime, 'graphState'>) => (
  Boolean(scenario.graphState?.tokens.some((token) => token.status === 'dialogue'))
)

const nodeMap = (scenario: WorldScenarioRuntime) => new Map((scenario.graph?.nodes ?? []).map((node) => [node.id, node]))

/** Case triggers of the wait nodes that currently hold a token. */
export const activeGraphWaitTriggers = (scenario: WorldScenarioRuntime): WorldScenarioTrigger[] => {
  if (!scenario.graph || !scenario.graphState) return []
  const nodeById = nodeMap(scenario)
  return scenario.graphState.tokens.flatMap((token) => {
    const node = nodeById.get(token.nodeId)
    return node?.kind === 'wait' && token.status === 'waiting' ? node.cases.map((item) => item.trigger) : []
  })
}

/** Speakers of the dialogue nodes that are playing (locked during the performance). */
export const activeGraphDialogueSpeakerIds = (scenario: WorldScenarioRuntime): string[] => {
  if (!scenario.graph || !scenario.graphState) return []
  const nodeById = nodeMap(scenario)
  return scenario.graphState.tokens.flatMap((token) => {
    const node = nodeById.get(token.nodeId)
    if (node?.kind !== 'dialogue' || (token.status !== 'dialogue' && token.status !== 'ai')) return []
    return [...dialogueLines(node, token).map((line) => line.speakerId), ...(token.status === 'ai' ? node.ai?.speakerIds ?? [] : [])]
  })
}

/** Lines a dialogue token plays: generated lines, else the chosen choice's lines, else the node's. */
export const dialogueLines = (node: DialogueNode, token: Pick<WorldScenarioGraphToken, 'aiLines' | 'choiceId'>) => (
  token.aiLines?.length
    ? token.aiLines
    : (token.choiceId ? node.choices?.find((choice) => choice.id === token.choiceId)?.lines : undefined) ?? node.lines
)

const validFallback = (node: DialogueNode) => (
  node.fallbackChoiceId && node.choices?.some((choice) => choice.id === node.fallbackChoiceId) ? node.fallbackChoiceId : undefined
)

/**
 * Stage-like view of a graph node for code that still reads stages (AI prompts).
 * Node ids double as stage ids; converted graphs keep their real stages anyway.
 */
export const graphAiStageView = (scenario: WorldScenarioRuntime, nodeId: string): WorldScenarioAiNodeView | undefined => {
  const node = scenario.graph.nodes.find((candidate) => candidate.id === nodeId)
  if (node?.kind !== 'dialogue' || !node.ai) return undefined
  return {
    id: node.id,
    title: node.title ?? scenario.title,
    description: node.title ?? '',
    ai: { ...node.ai, ...(validFallback(node) ? { fallbackBranchId: validFallback(node) } : {}) },
    dialogue: node.lines,
    branches: (node.choices ?? []).map((choice) => ({
      id: choice.id, title: choice.label, aiGuidance: choice.aiGuidance, dialogue: choice.lines,
    })),
  }
}

/** Pending AI dialogue token view for the AI request loop. */
export const graphPendingAi = (scenario: WorldScenarioRuntime): WorldScenarioPendingAiView | undefined => {
  if (!scenario.graphState) return undefined
  const nodeById = nodeMap(scenario)
  for (const token of scenario.graphState.tokens) {
    if (token.status !== 'ai') continue
    const node = nodeById.get(token.nodeId)
    if (node?.kind !== 'dialogue') continue
    return {
      stageId: node.id,
      eventId: token.triggerEventId ?? `graph-${scenario.id}-${token.id}`,
      requestedAtSeconds: token.requestedAtSeconds ?? token.activatedAtSeconds,
    }
  }
  return undefined
}

/** Active dialogue token view for the story dock, live feed, and director. */
export const graphActiveDialogue = (world: WorldState, scenario: WorldScenarioRuntime): WorldScenarioActiveDialogueView | undefined => {
  if (!scenario.graphState) return undefined
  const nodeById = nodeMap(scenario)
  for (const token of scenario.graphState.tokens) {
    const node = nodeById.get(token.nodeId)
    if (node?.kind !== 'dialogue' || token.status !== 'dialogue' || !token.dialogue) continue
    const lines = visibleLines(world, dialogueLines(node, token))
    if (lines.length === 0) continue
    return {
      stageId: node.id,
      eventId: token.triggerEventId ?? `graph-${scenario.id}-${token.id}`,
      ...(token.choiceId ? { branchId: token.choiceId } : {}),
      generatedDialogue: lines,
      source: token.aiLines?.length ? 'ai' : 'authored',
      lineIndex: Math.min(token.dialogue.lineIndex, lines.length - 1),
      lineEndsAtSeconds: token.dialogue.lineEndsAtSeconds,
    }
  }
  return undefined
}

/** One active lane for both the transcript and its in-world speech bubble.
 * Do not infer the current line from camera ownership or expiring combat barks. */
export const getStoryDockDialogue = (world: WorldState) => {
  for (const scenario of world.scenarios) {
    if (scenario.enabled === false || !graphHasDialogueToken(scenario)) continue
    const active = graphActiveDialogue(world, scenario)
    if (active) return { scenario, active, line: active.generatedDialogue[active.lineIndex] }
  }
}

/** Records an AI resolution on the pending token; the next graph advance plays it. */
export const resolveScenarioGraphAiToken = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  resolution: { branchId?: string; dialogue?: Array<{ speakerId: string; text: string; durationSeconds?: number }> },
): WorldScenarioRuntime => {
  const state = scenario.graphState
  if (!scenario.graph || !state) return scenario
  const nodeById = nodeMap(scenario)
  const token = state.tokens.find((candidate) => candidate.status === 'ai')
  const node = token ? nodeById.get(token.nodeId) : undefined
  if (!token || node?.kind !== 'dialogue') return scenario
  const hidden = new Set(world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id))
  const configured = node.ai?.speakerIds?.length
    ? node.ai.speakerIds
    : scenario.castEntityIds?.length ? scenario.castEntityIds : world.entities.map((entity) => entity.id)
  const allowed = new Set(configured.filter((id) => !hidden.has(id) && world.entities.some((entity) => entity.id === id)))
  const maxLines = Math.max(1, Math.min(6, node.ai?.maxDialogueLines ?? 3))
  const aiLines = (resolution.dialogue ?? []).flatMap((line, index): WorldScenarioDialogueLine[] => {
    const text = line.text.trim().slice(0, 500)
    if (!text || !allowed.has(line.speakerId)) return []
    return [{
      id: `ai-${scenario.id}-${node.id}-${index + 1}`,
      speakerId: line.speakerId,
      text,
      durationSeconds: Math.max(1.5, Math.min(14, Number.isFinite(line.durationSeconds) ? line.durationSeconds! : text.length / 5)),
    }]
  }).slice(0, maxLines)
  const chosen = node.ai?.mode === 'choice'
    ? (resolution.branchId && node.choices?.some((choice) => choice.id === resolution.branchId) ? resolution.branchId : validFallback(node))
    : undefined
  return {
    ...scenario,
    graphState: {
      ...state,
      tokens: state.tokens.map((candidate) => candidate.id === token.id
        ? { ...candidate, status: 'running', aiResolved: true, ...(aiLines.length ? { aiLines } : {}), ...(chosen ? { choiceId: chosen } : {}) }
        : candidate),
    },
  }
}

const visibleLines = (world: WorldState, lines: WorldScenarioDialogueLine[]) => {
  const hidden = new Set(world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id))
  const existing = new Set(world.entities.map((entity) => entity.id))
  return lines.filter((line) => existing.has(line.speakerId) && !hidden.has(line.speakerId))
}

const clearSpeech = (world: WorldState, lines: WorldScenarioDialogueLine[]) => {
  const speakers = new Set(lines.map((line) => line.speakerId))
  let changed = false
  const entities = world.entities.map((entity) => {
    if (!speakers.has(entity.id) || entity.speech?.message !== 'scenario-dialogue') return entity
    changed = true
    return { ...entity, speech: undefined }
  })
  return changed ? { ...world, entities } : world
}

const allNodeLines = (node: DialogueNode, token: WorldScenarioGraphToken) => [
  ...node.lines, ...(node.choices ?? []).flatMap((choice) => choice.lines ?? []), ...(token.aiLines ?? []),
]

const persistDialogue = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  node: DialogueNode,
  token: WorldScenarioGraphToken,
  eventId: string,
): WorldState => {
  const lines = dialogueLines(node, token)
  if (lines.length === 0) return world
  const branchId = token.choiceId
  const id = makeScenarioDialogueStoryId(scenario.id, node.id, eventId, branchId)
  if (world.narrative.stories.some((story) => story.id === id)) return world
  const nameById = new Map(world.entities.map((entity) => [entity.id, entity.name]))
  const title = (token.choiceId ? node.choices?.find((choice) => choice.id === token.choiceId)?.label : undefined) ?? node.title ?? scenario.title
  return {
    ...world,
    narrative: {
      ...world.narrative,
      stories: [...world.narrative.stories, {
        id,
        title,
        body: lines.map((line) => `${nameById.get(line.speakerId) ?? line.speakerId}：“${line.text}”`).join('\n'),
        blocks: lines.map((line) => ({ type: 'dialogue' as const, speakerId: line.speakerId, text: line.text })),
        createdAtSeconds: world.elapsedSeconds,
        eventIds: [eventId],
        characterIds: Array.from(new Set(lines.map((line) => line.speakerId))),
        source: token.aiLines?.length ? 'ai' as const : 'local' as const,
      }].slice(-40),
    },
  }
}

/** Nodes from which `targetId` can be reached (excluding the target itself). */
const nodesReaching = (graph: WorldScenarioGraph, targetId: string) => {
  const incoming = new Map<string, string[]>()
  for (const edge of graph.edges) incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge.from.nodeId])
  const seen = new Set<string>()
  const queue = [targetId]
  while (queue.length > 0) {
    const id = queue.shift()!
    for (const from of incoming.get(id) ?? []) {
      if (from === targetId || seen.has(from)) continue
      seen.add(from)
      queue.push(from)
    }
  }
  return seen
}

/**
 * Progress of a graph node for `stage-status`.
 */
export const graphStageProgress = (scenario: WorldScenarioRuntime, stageId: string) => {
  const { graph } = scenario
  if (!graph.nodes.some((node) => node.id === stageId)) return undefined
  const state = scenario.graphState
  const tokens = state?.tokens.filter((token) => token.nodeId === stageId) ?? []
  const runs = state?.nodeRunCounts[stageId] ?? 0
  const status: 'locked' | 'active' | 'completed' = tokens.length > 0 ? 'active' : runs > 0 ? 'completed' : 'locked'
  return { status, runs, tokens }
}

const eventIndexAfter = (events: WorldEvent[], afterEventId: string | undefined) => {
  if (!afterEventId) return -1
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].id === afterEventId) return index
  }
  // The cutoff event has rotated out of the history window: every remaining event is newer.
  return -1
}

export const advanceScenarioGraph = (
  world: WorldState,
  scenario: WorldScenarioRuntime,
  context: ScenarioGraphContext,
): { world: WorldState; scenario: WorldScenarioRuntime } => {
  const graph = scenario.graph
  if (!graph || scenario.graphState?.ended) return { world, scenario }
  const now = world.elapsedSeconds
  const initial = scenario.graphState ?? createScenarioGraphState(graph, now)
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))

  let changed = !scenario.graphState
  let nextWorld = world
  let tokens = [...initial.tokens]
  const nodeRunCounts = { ...initial.nodeRunCounts }
  const nodeLastFiredAt = { ...initial.nodeLastFiredAt }
  const joinArrivals = { ...initial.joinArrivals }
  const consumed = new Set(initial.consumedEventIds)
  const claimedNow: string[] = []
  let waitFired = false
  const arrivedThisStep = new Set<string>()
  let seq = initial.nextTokenSeq
  let ended = false
  let transitions = 0

  const currentState = (): WorldScenarioGraphState => ({
    tokens, nodeRunCounts, nodeLastFiredAt, joinArrivals, consumedEventIds: [...consumed], nextTokenSeq: seq,
  })
  /** Conditions read the storyline's own counters as of this moment, not as of the step start. */
  const snapshotWorld = (): WorldState => ({
    ...nextWorld,
    scenarios: nextWorld.scenarios.map((candidate) => candidate.id === scenario.id ? { ...candidate, graphState: currentState() } : candidate),
  })
  const patchToken = (id: string, patch: Partial<WorldScenarioGraphToken>) => {
    tokens = tokens.map((token) => token.id === id ? { ...token, ...patch } : token)
    changed = true
  }
  const dropTokens = (predicate: (token: WorldScenarioGraphToken) => boolean) => {
    for (const token of tokens) {
      if (!predicate(token) || token.status !== 'dialogue') continue
      const node = nodeById.get(token.nodeId)
      if (node?.kind === 'dialogue') nextWorld = clearSpeech(nextWorld, allNodeLines(node, token))
    }
    const before = tokens.length
    tokens = tokens.filter((token) => !predicate(token))
    if (tokens.length !== before) changed = true
  }
  const markFired = (nodeId: string) => {
    transitions += 1
    changed = true
    nodeRunCounts[nodeId] = (nodeRunCounts[nodeId] ?? 0) + 1
    nodeLastFiredAt[nodeId] = now
  }
  const fire = (token: WorldScenarioGraphToken, port: string, eventId?: string, lane = token.lane) => {
    markFired(token.nodeId)
    tokens = tokens.filter((candidate) => candidate.id !== token.id)
    const triggerEventId = eventId ?? token.triggerEventId
    const spawned: string[] = []
    for (const edge of graph.edges) {
      if (edge.from.nodeId !== token.nodeId || edge.from.port !== port || !nodeById.has(edge.to)) continue
      seq += 1
      const id = `token-${seq}`
      spawned.push(id)
      tokens.push({
        id,
        nodeId: edge.to,
        status: 'running',
        activatedAtSeconds: now,
        fromNodeId: token.nodeId,
        ...(lane ? { lane: true } : {}),
        // Paths leaving the start node see the events of the step the storyline starts in (only
        // events from before it started are history); later paths only see newer events.
        ...(context.stepCutoffEventId && nodeById.get(token.nodeId)?.kind !== 'start' ? { afterEventId: context.stepCutoffEventId } : {}),
        ...(triggerEventId ? { triggerEventId } : {}),
      })
    }
    return spawned
  }
  const eventFor = (token: WorldScenarioGraphToken): WorldEvent => (
    (token.triggerEventId ? nextWorld.events.find((event) => event.id === token.triggerEventId) : undefined)
    ?? { id: token.triggerEventId ?? `graph-${scenario.id}-${token.id}`, timeSeconds: now, type: 'interaction', actorId: 'scenario' }
  )

  const stepWait = (token: WorldScenarioGraphToken, node: Extract<WorldScenarioGraphNode, { kind: 'wait' }>) => {
    if (token.status !== 'waiting' && token.status !== 'queued') {
      patchToken(token.id, { status: 'waiting' })
      arrivedThisStep.add(token.id)
      return true
    }
    if (!context.allowTransitions) return false
    if (context.legacyEventWindow && arrivedThisStep.has(token.id)) return false
    // Cooldown: after the node has passed a token once, events in the first N seconds of a
    // re-entry do not count (and are not picked up later either).
    const cooldownEnd = node.cooldownSeconds && (nodeRunCounts[node.id] ?? 0) > 0
      ? (context.cooldownBase?.(token, node) ?? token.activatedAtSeconds) + node.cooldownSeconds
      : undefined
    if (cooldownEnd !== undefined && now < cooldownEnd) return false
    if (token.queuedCaseId) {
      const trigger = node.cases.find((item) => item.id === token.queuedCaseId)?.trigger
      const guarded = Boolean(trigger?.readyWhen || trigger?.cancelWhen)
      const opensDialogue = guarded && graph.edges.some(edge => edge.from.nodeId === node.id
        && edge.from.port === token.queuedCaseId && nodeById.get(edge.to)?.kind === 'dialogue')
      if (!trigger || trigger.readyWhen || trigger.cancelWhen) {
        const state = snapshotWorld()
        if (!trigger || (trigger.cancelWhen && context.evaluateConditions(state, trigger.cancelWhen, token.activatedAtSeconds))) {
          // This occurrence was already claimed. Do not replay it after leaving
          // the area or after a save/load; a fresh event can arm this wait again.
          patchToken(token.id, {
            status: 'waiting', queuedCaseId: undefined, queuedAtSeconds: undefined, triggerEventId: undefined,
            afterEventId: nextWorld.events.at(-1)?.id ?? token.afterEventId,
          })
          return true
        }
        if (node.timeoutSeconds !== undefined && now >= token.activatedAtSeconds + node.timeoutSeconds) {
          fire({ ...token, triggerEventId: undefined }, 'timeout')
          return true
        }
        if (trigger.readyWhen && !context.evaluateConditions(state, trigger.readyWhen, token.activatedAtSeconds)) {
          if (token.status !== 'queued') return false
          patchToken(token.id, { status: 'waiting', queuedAtSeconds: undefined })
          return true
        }
        if (context.laneOccupied() && token.status !== 'queued') {
          patchToken(token.id, { status: 'queued', queuedAtSeconds: now })
          return true
        }
      }
      if (context.laneOccupied()) return false
      // Keep the guard at the source until the downstream line can start in
      // this evaluation step, not on the far side of a transition-budget cut.
      if (opensDialogue && transitions + 1 >= maxGraphTransitionsPerStep) return false
      const occupy = opensDialogue || context.waitLane?.(node, token.queuedCaseId) === 'occupy'
      if (occupy) context.occupyLane()
      waitFired = true
      if (context.legacyEventWindow) for (const id of context.stepEventIds ?? []) consumed.add(id)
      fire(token, token.queuedCaseId, token.triggerEventId, occupy)
      return true
    }
    if (node.timeoutSeconds !== undefined && now >= token.activatedAtSeconds + node.timeoutSeconds) {
      fire(token, 'timeout')
      return true
    }
    const state = snapshotWorld()
    const events = nextWorld.events
    const firstIndex = token.afterEventId && !context.legacyEventWindow ? eventIndexAfter(events, token.afterEventId) + 1 : 0
    // Seeded tokens (no source node) see every unconsumed event, like an old active stage.
    const minTime = Math.max(
      token.afterEventId || token.fromNodeId === undefined || context.legacyEventWindow ? Number.NEGATIVE_INFINITY : token.activatedAtSeconds,
      cooldownEnd ?? Number.NEGATIVE_INFINITY,
    )
    let best: { caseId: string; event: WorldEvent; trigger: WorldScenarioTrigger } | undefined
    for (const item of node.cases) {
      for (let index = events.length - 1; index >= firstIndex; index -= 1) {
        const event = events[index]
        if (event.timeSeconds < minTime) continue
        if (consumed.has(event.id) || context.claimedEventIds.has(event.id)) continue
        if (!context.matchesTrigger(state, event, item.trigger, token, node)) continue
        if (!best || event.timeSeconds > best.event.timeSeconds) best = { caseId: item.id, event, trigger: item.trigger }
        break
      }
    }
    if (!best) {
      // Hand-built graphs look at each event once: an event that did not match (for example
      // because a condition was false when it happened) does not count later either.
      const newest = events[events.length - 1]?.id
      if (!context.legacyEventWindow && newest && token.afterEventId !== newest && firstIndex < events.length) {
        patchToken(token.id, { afterEventId: newest })
      }
      return false
    }
    consumed.add(best.event.id)
    context.claimedEventIds.add(best.event.id)
    claimedNow.push(best.event.id)
    if (best.trigger.readyWhen || best.trigger.cancelWhen) {
      patchToken(token.id, { status: 'waiting', queuedCaseId: best.caseId, triggerEventId: best.event.id })
      return true
    }
    const lane = context.waitLane?.(node, best.caseId) ?? 'none'
    if (lane !== 'none' && context.laneOccupied()) {
      patchToken(token.id, { status: 'queued', queuedCaseId: best.caseId, triggerEventId: best.event.id, queuedAtSeconds: now })
      return true
    }
    if (lane === 'occupy') context.occupyLane()
    waitFired = true
    if (context.legacyEventWindow) for (const id of context.stepEventIds ?? []) consumed.add(id)
    fire(token, best.caseId, best.event.id, lane === 'occupy' || token.lane)
    return true
  }

  const stepDialogue = (token: WorldScenarioGraphToken, node: DialogueNode) => {
    const finish = (current: WorldScenarioGraphToken) => {
      nextWorld = clearSpeech(nextWorld, allNodeLines(node, current))
      nextWorld = persistDialogue(nextWorld, scenario, node, current, eventFor(current).id)
      fire(current, current.choiceId ?? 'out')
      return true
    }
    if (token.status === 'ai') {
      if (!context.aiDisabled) return false
      const fallback = node.ai?.mode === 'choice' ? validFallback(node) : undefined
      patchToken(token.id, { status: 'running', aiResolved: true, ...(fallback ? { choiceId: fallback } : {}) })
      return true
    }
    if (token.status !== 'dialogue') {
      if (node.ai && !token.aiResolved) {
        if (context.aiRequests) {
          if (context.laneOccupied() && !token.lane) {
            if (token.status === 'queued') return false
            patchToken(token.id, { status: 'queued', queuedAtSeconds: now })
            return true
          }
          context.occupyLane()
          patchToken(token.id, { status: 'ai', lane: true, requestedAtSeconds: now })
          return true
        }
        const fallback = node.ai.mode === 'choice' ? validFallback(node) : undefined
        patchToken(token.id, { aiResolved: true, ...(fallback ? { choiceId: fallback } : {}) })
        return true
      }
      const lines = visibleLines(nextWorld, dialogueLines(node, token))
      if (lines.length === 0) return finish(token)
      if (context.laneOccupied() && !token.lane && token.requestedAtSeconds === undefined) {
        if (token.status === 'queued') return false
        patchToken(token.id, { status: 'queued', queuedAtSeconds: now })
        return true
      }
      context.occupyLane()
      const lineEndsAtSeconds = now + Math.max(0.5, lines[0].durationSeconds)
      nextWorld = context.showDialogueLine(nextWorld, scenario, lines, 0, lineEndsAtSeconds)
      patchToken(token.id, { status: 'dialogue', lane: true, dialogue: { lineIndex: 0, lineEndsAtSeconds } })
      return true
    }
    const lines = visibleLines(nextWorld, dialogueLines(node, token))
    if (lines.length === 0) return finish(token)
    const playback = token.dialogue ?? { lineIndex: 0, lineEndsAtSeconds: now }
    const lineIndex = Math.min(playback.lineIndex, lines.length - 1)
    nextWorld = context.showDialogueLine(nextWorld, scenario, lines, lineIndex, playback.lineEndsAtSeconds)
    if (now < playback.lineEndsAtSeconds) return false
    if (lineIndex + 1 < lines.length) {
      const lineEndsAtSeconds = now + Math.max(0.5, lines[lineIndex + 1].durationSeconds)
      nextWorld = context.showDialogueLine(nextWorld, scenario, lines, lineIndex + 1, lineEndsAtSeconds)
      patchToken(token.id, { dialogue: { lineIndex: lineIndex + 1, lineEndsAtSeconds } })
      return true
    }
    return finish(token)
  }

  const stepTimed = (token: WorldScenarioGraphToken, node: Extract<WorldScenarioGraphNode, { kind: 'action' | 'delay' }>) => {
    const waitSeconds = node.kind === 'delay' ? Math.max(0, node.seconds) : Math.max(0, node.action.delaySeconds ?? 0)
    if (waitSeconds > 0 && token.readyAtSeconds === undefined) {
      patchToken(token.id, { status: 'delay', readyAtSeconds: token.activatedAtSeconds + waitSeconds })
      return true
    }
    if (token.readyAtSeconds !== undefined && now < token.readyAtSeconds) return false
    if (node.kind === 'action') {
      nextWorld = context.applyAction(nextWorld, scenario, { ...node.action, delaySeconds: undefined }, eventFor(token))
    }
    fire(token, 'out')
    return true
  }

  const stepJoin = (token: WorldScenarioGraphToken, node: Extract<WorldScenarioGraphNode, { kind: 'join' }>) => {
    const sources = [...new Set(graph.edges.filter((edge) => edge.to === node.id).map((edge) => edge.from.nodeId))]
    const before = joinArrivals[node.id] ?? []
    const arrived = new Set([...before, token.fromNodeId ?? token.id])
    const complete = sources.length > 0 && sources.every((source) => arrived.has(source))
    const passes = node.mode === 'any' ? before.length === 0 : complete
    joinArrivals[node.id] = complete ? [] : [...arrived]
    if (!passes) {
      transitions += 1
      dropTokens((candidate) => candidate.id === token.id)
      return true
    }
    const spawned = fire(token, 'out')
    if (node.mode === 'any' && node.cancelOthers) {
      const upstream = nodesReaching(graph, node.id)
      dropTokens((candidate) => !spawned.includes(candidate.id) && upstream.has(candidate.nodeId))
      joinArrivals[node.id] = []
    }
    return true
  }

  const stepToken = (token: WorldScenarioGraphToken, node: WorldScenarioGraphNode): boolean => {
    switch (node.kind) {
      case 'start':
        fire(token, 'out')
        return true
      case 'check': {
        const state = snapshotWorld()
        const match = node.cases.find((item) => context.evaluateConditions(state, item.conditions, token.activatedAtSeconds))
        fire(token, match?.id ?? 'else')
        return true
      }
      case 'wait': return stepWait(token, node)
      case 'dialogue': return stepDialogue(token, node)
      case 'action':
      case 'delay':
        return stepTimed(token, node)
      case 'join': return stepJoin(token, node)
      case 'outcome':
        context.effects.push({
          kind: 'outcome',
          scenarioId: scenario.id,
          outcomeId: node.outcomeId,
          lock: node.lock ?? true,
          haltCampaign: node.haltCampaign ?? false,
        })
        if (node.endStoryline === false) {
          fire(token, 'out')
          return true
        }
        markFired(node.id)
        dropTokens(() => true)
        ended = true
        return true
    }
  }

  let progressed = true
  while (progressed && !ended && transitions < maxGraphTransitionsPerStep) {
    progressed = false
    for (const { id } of [...tokens]) {
      if (ended || transitions >= maxGraphTransitionsPerStep) break
      const token = tokens.find((candidate) => candidate.id === id)
      if (!token) continue
      const node = nodeById.get(token.nodeId)
      if (!node) {
        dropTokens((candidate) => candidate.id === id)
        progressed = true
        continue
      }
      if (stepToken(token, node)) progressed = true
    }
  }

  if (!changed && nextWorld === world) return { world, scenario }
  const finished = ended || tokens.length === 0
  const graphState: WorldScenarioGraphState = {
    ...currentState(),
    consumedEventIds: [...consumed].slice(-500),
    ...(finished ? { ended: true } : {}),
  }
  const nextScenario: WorldScenarioRuntime = {
    ...scenario,
    graphState,
    ...(claimedNow.length ? { claimedEventIds: Array.from(new Set([...(scenario.claimedEventIds ?? []), ...claimedNow])).slice(-500) } : {}),
    ...(waitFired
      ? {
          processedEventIds: Array.from(new Set([...scenario.processedEventIds, ...(context.stepEventIds ?? world.events.map((event) => event.id))])).slice(-500),
        }
      : {}),
    ...(finished && !scenario.outcomeLocked ? { outcomeId: scenario.outcomeId ?? 'completed' } : {}),
  }
  return {
    world: nextWorld,
    scenario: nextScenario,
  }
}
