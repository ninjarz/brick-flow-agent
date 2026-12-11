/**
 * Pure multi-swimlane canvas layout and cross-storyline dependency analysis
 * for the unified World Scenario Node Graph editor.
 */
import type {
  WorldScenarioCondition,
  WorldScenarioConditionGroup,
  WorldScenarioGraphNode,
  WorldScenarioGroup,
  WorldScenarioRuntime,
} from '../types/world'
import { graphNodeGeometry, resolveGraphPositions } from './worldScenarioGraphAuthoring'

export type CanvasPoint = { x: number; y: number }

export type SwimlaneAccent = 'cobalt' | 'amber' | 'emerald' | 'plum' | 'rose' | 'teal'

export const SWIMLANE_ACCENTS: readonly SwimlaneAccent[] = ['cobalt', 'amber', 'emerald', 'plum', 'rose', 'teal']

export const LANE_START_X = 28
export const LANE_START_Y = 24
export const LANE_HEADER_HEIGHT = 44
export const LANE_COLLAPSED_HEIGHT = 48
export const LANE_PAD_X = 20
export const LANE_PAD_TOP = 16
export const LANE_PAD_BOTTOM = 28
export const LANE_GAP_Y = 26
export const LANE_MIN_WIDTH = 640
export const LANE_MIN_BODY_HEIGHT = 188

export type ComputedSwimlane = {
  scenario: WorldScenarioRuntime
  index: number
  accent: SwimlaneAccent
  collapsed: boolean
  hasCustomPosition: boolean
  x: number
  y: number
  width: number
  height: number
  bodyOriginX: number
  bodyOriginY: number
  localPositions: Record<string, CanvasPoint>
  globalPositions: Record<string, CanvasPoint>
  groups: WorldScenarioGroup[]
}

export type UnifiedCanvasLayout = {
  lanes: ComputedSwimlane[]
  laneById: Map<string, ComputedSwimlane>
  bounds: { width: number; height: number }
}

export type ComputeSwimlanesOptions = {
  collapsedIds?: ReadonlySet<string>
  draftLanePositions?: Record<string, CanvasPoint> | null
  draftNodePositions?: { scenarioId: string; positions: Record<string, CanvasPoint> } | null
  draftGroups?: { scenarioId: string; groups: WorldScenarioGroup[] } | null
  extraPoint?: CanvasPoint
}

/**
 * Computes swimlane rectangles and global node positions for all storylines on one canvas.
 * Storylines without `lanePosition` stack vertically by default; storylines with `lanePosition`
 * (or active drag draft) sit freely at their 2D canvas coordinates.
 */
export const computeScenarioSwimlanes = (
  scenarios: WorldScenarioRuntime[],
  options: ComputeSwimlanesOptions = {},
): UnifiedCanvasLayout => {
  const collapsedIds = options.collapsedIds ?? new Set<string>()
  const lanes: ComputedSwimlane[] = []
  const laneById = new Map<string, ComputedSwimlane>()

  let stackY = LANE_START_Y
  let maxRight = 980
  let maxBottom = 540

  for (let index = 0; index < scenarios.length; index += 1) {
    const scenario = scenarios[index]
    const accent = SWIMLANE_ACCENTS[index % SWIMLANE_ACCENTS.length]
    const collapsed = collapsedIds.has(scenario.id)
    const basePositions = resolveGraphPositions(scenario.graph)
    const draftNodes = options.draftNodePositions?.scenarioId === scenario.id ? options.draftNodePositions.positions : null
    const localPositions: Record<string, CanvasPoint> = draftNodes ? { ...basePositions, ...draftNodes } : basePositions
    const groups = options.draftGroups?.scenarioId === scenario.id ? options.draftGroups.groups : (scenario.groups ?? [])

    let maxLocalX = LANE_MIN_WIDTH - LANE_PAD_X * 2
    let maxLocalY = LANE_MIN_BODY_HEIGHT - LANE_PAD_TOP - LANE_PAD_BOTTOM
    for (const node of scenario.graph.nodes) {
      const pos = localPositions[node.id] ?? { x: 40, y: 40 }
      const size = graphNodeGeometry(node)
      maxLocalX = Math.max(maxLocalX, pos.x + size.width + 64)
      maxLocalY = Math.max(maxLocalY, pos.y + size.height + 36)
    }
    for (const group of groups) {
      maxLocalX = Math.max(maxLocalX, group.x + group.width + 40)
      maxLocalY = Math.max(maxLocalY, group.y + group.height + 32)
    }

    const width = Math.ceil(Math.max(LANE_MIN_WIDTH, maxLocalX + LANE_PAD_X * 2))
    const height = collapsed
      ? LANE_COLLAPSED_HEIGHT
      : Math.ceil(LANE_HEADER_HEIGHT + Math.max(LANE_MIN_BODY_HEIGHT, maxLocalY + LANE_PAD_TOP + LANE_PAD_BOTTOM))

    const custom = options.draftLanePositions?.[scenario.id] ?? scenario.lanePosition
    const hasCustomPosition = Boolean(scenario.lanePosition)
    const x = custom ? Math.max(8, Math.round(custom.x)) : LANE_START_X
    const y = custom ? Math.max(8, Math.round(custom.y)) : stackY

    if (!custom) {
      stackY = y + height + LANE_GAP_Y
    } else {
      stackY = Math.max(stackY, y + height + LANE_GAP_Y)
    }

    const bodyOriginX = x + LANE_PAD_X
    const bodyOriginY = y + LANE_HEADER_HEIGHT + LANE_PAD_TOP
    const globalPositions: Record<string, CanvasPoint> = {}
    for (const node of scenario.graph.nodes) {
      const local = localPositions[node.id] ?? { x: 40, y: 40 }
      globalPositions[node.id] = { x: bodyOriginX + local.x, y: bodyOriginY + local.y }
    }

    const lane: ComputedSwimlane = {
      scenario,
      index,
      accent,
      collapsed,
      hasCustomPosition,
      x,
      y,
      width,
      height,
      bodyOriginX,
      bodyOriginY,
      localPositions,
      globalPositions,
      groups,
    }
    lanes.push(lane)
    laneById.set(scenario.id, lane)
    maxRight = Math.max(maxRight, x + width + 180)
    maxBottom = Math.max(maxBottom, y + height + 160)
  }

  if (options.extraPoint) {
    maxRight = Math.max(maxRight, options.extraPoint.x + 160)
    maxBottom = Math.max(maxBottom, options.extraPoint.y + 160)
  }

  return {
    lanes,
    laneById,
    bounds: { width: Math.ceil(maxRight), height: Math.ceil(maxBottom) },
  }
}

export const toLaneLocalPoint = (lane: ComputedSwimlane, globalPoint: CanvasPoint): CanvasPoint => ({
  x: Math.max(8, globalPoint.x - lane.bodyOriginX),
  y: Math.max(8, globalPoint.y - lane.bodyOriginY),
})

/** Finds the swimlane containing a canvas point (prefers topmost lane in paint order). */
export const findSwimlaneAtPoint = (lanes: ComputedSwimlane[], point: CanvasPoint): ComputedSwimlane | undefined => {
  for (let index = lanes.length - 1; index >= 0; index -= 1) {
    const lane = lanes[index]
    if (point.x >= lane.x && point.x <= lane.x + lane.width && point.y >= lane.y && point.y <= lane.y + lane.height) {
      return lane
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Cross-storyline dependency links

export type CrossScenarioLinkKind = 'clue' | 'stage' | 'outcome' | 'control'
export type CrossLinksDisplayMode = 'off' | 'focus' | 'all'

export type CrossScenarioLink = {
  id: string
  kind: CrossScenarioLinkKind
  fromScenarioId: string
  fromNodeId?: string
  toScenarioId: string
  toNodeId?: string
  label: string
}

const collectNodeConditions = (node: WorldScenarioGraphNode): WorldScenarioCondition[] => {
  const out: WorldScenarioCondition[] = []
  const pushGroup = (group?: WorldScenarioConditionGroup) => {
    if (!group) return
    for (const condition of group.conditions) out.push(condition)
  }
  if (node.kind === 'wait') {
    for (const item of node.cases) {
      pushGroup(item.trigger.conditions)
      for (const alt of item.trigger.alternatives ?? []) pushGroup(alt.conditions)
    }
  } else if (node.kind === 'check') {
    for (const item of node.cases) pushGroup(item.conditions)
  }
  return out
}

const firstStartOrNodeId = (scenario: WorldScenarioRuntime) => (
  scenario.graph.nodes.find((node) => node.kind === 'start')?.id ?? scenario.graph.nodes[0]?.id
)

/**
 * Extracts all cross-storyline dependencies across the world's storylines:
 * - clue grants -> clue conditions
 * - stage-status conditions -> referenced node in another storyline
 * - scenario-outcome conditions -> matching outcome node in another storyline
 * - set-scenario-state / haltCampaign -> controlled sibling storylines
 */
export const extractCrossScenarioLinks = (
  scenarios: WorldScenarioRuntime[],
  zh: boolean,
): CrossScenarioLink[] => {
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]))
  const clueGranters = new Map<string, Array<{ scenarioId: string; nodeId: string; clueText: string }>>()
  const outcomeWriters = new Map<string, Array<{ scenarioId: string; nodeId: string }>>()

  for (const scenario of scenarios) {
    for (const node of scenario.graph.nodes) {
      if (node.kind === 'action' && node.action.type === 'grant-clue') {
        const clueId = node.action.clue.id
        const list = clueGranters.get(clueId) ?? []
        list.push({ scenarioId: scenario.id, nodeId: node.id, clueText: node.action.clue.text || clueId })
        clueGranters.set(clueId, list)
      }
      if (node.kind === 'outcome') {
        const key = `${scenario.id}::${node.outcomeId}`
        const list = outcomeWriters.get(key) ?? []
        list.push({ scenarioId: scenario.id, nodeId: node.id })
        outcomeWriters.set(key, list)
      }
      if (node.kind === 'action' && node.action.type === 'set-outcome') {
        const key = `${scenario.id}::${node.action.outcomeId}`
        const list = outcomeWriters.get(key) ?? []
        list.push({ scenarioId: scenario.id, nodeId: node.id })
        outcomeWriters.set(key, list)
      }
    }
  }

  const seen = new Set<string>()
  const links: CrossScenarioLink[] = []
  const addLink = (link: Omit<CrossScenarioLink, 'id'>) => {
    if (link.fromScenarioId === link.toScenarioId) return
    const key = `${link.kind}|${link.fromScenarioId}|${link.fromNodeId ?? ''}|${link.toScenarioId}|${link.toNodeId ?? ''}|${link.label}`
    if (seen.has(key)) return
    seen.add(key)
    links.push({ id: `xlink-${links.length + 1}`, ...link })
  }

  for (const scenario of scenarios) {
    for (const node of scenario.graph.nodes) {
      for (const condition of collectNodeConditions(node)) {
        if (condition.type === 'clue') {
          for (const source of clueGranters.get(condition.clueId) ?? []) {
            if (source.scenarioId === scenario.id) continue
            addLink({
              kind: 'clue',
              fromScenarioId: source.scenarioId,
              fromNodeId: source.nodeId,
              toScenarioId: scenario.id,
              toNodeId: node.id,
              label: zh ? `线索：${condition.clueId}` : `Clue: ${condition.clueId}`,
            })
          }
        } else if (condition.type === 'stage-status' && condition.scenarioId !== scenario.id) {
          const targetScenario = byId.get(condition.scenarioId)
          if (!targetScenario) continue
          const sourceNode = targetScenario.graph.nodes.find((candidate) => candidate.id === condition.stageId)
          addLink({
            kind: 'stage',
            fromScenarioId: targetScenario.id,
            fromNodeId: sourceNode?.id,
            toScenarioId: scenario.id,
            toNodeId: node.id,
            label: sourceNode?.title
              ? (zh ? `进度：${sourceNode.title}` : `Progress: ${sourceNode.title}`)
              : (zh ? `进度：${condition.stageId}` : `Progress: ${condition.stageId}`),
          })
        } else if (condition.type === 'scenario-outcome' && condition.scenarioId !== scenario.id) {
          const targetScenario = byId.get(condition.scenarioId)
          if (!targetScenario) continue
          const writers = outcomeWriters.get(`${targetScenario.id}::${condition.outcomeId}`) ?? []
          if (writers.length > 0) {
            for (const writer of writers) {
              addLink({
                kind: 'outcome',
                fromScenarioId: writer.scenarioId,
                fromNodeId: writer.nodeId,
                toScenarioId: scenario.id,
                toNodeId: node.id,
                label: zh ? `结局：${condition.outcomeId}` : `Outcome: ${condition.outcomeId}`,
              })
            }
          } else {
            addLink({
              kind: 'outcome',
              fromScenarioId: targetScenario.id,
              toScenarioId: scenario.id,
              toNodeId: node.id,
              label: zh ? `结局：${condition.outcomeId}` : `Outcome: ${condition.outcomeId}`,
            })
          }
        }
      }

      if (node.kind === 'action' && node.action.type === 'set-scenario-state' && node.action.scenarioId !== scenario.id) {
        const targetScenario = byId.get(node.action.scenarioId)
        if (!targetScenario) continue
        const stateText = node.action.state === 'halted'
          ? (zh ? '终止剧情线' : 'Halt')
          : node.action.state === 'disabled'
            ? (zh ? '暂停剧情线' : 'Pause')
            : (zh ? '启用剧情线' : 'Enable')
        addLink({
          kind: 'control',
          fromScenarioId: scenario.id,
          fromNodeId: node.id,
          toScenarioId: targetScenario.id,
          toNodeId: firstStartOrNodeId(targetScenario),
          label: stateText,
        })
      }

      const haltsCampaign = (node.kind === 'outcome' && node.haltCampaign)
        || (node.kind === 'action' && node.action.type === 'set-outcome' && node.action.haltCampaign)
      if (haltsCampaign && scenario.campaignId) {
        for (const sibling of scenarios) {
          if (sibling.id === scenario.id || sibling.campaignId !== scenario.campaignId) continue
          addLink({
            kind: 'control',
            fromScenarioId: scenario.id,
            fromNodeId: node.id,
            toScenarioId: sibling.id,
            toNodeId: firstStartOrNodeId(sibling),
            label: zh ? '终止战役' : 'Halt campaign',
          })
        }
      }
    }
  }

  return links
}

/** Filters cross-storyline links according to display mode and current hover/selection focus. */
export const filterCrossScenarioLinks = (
  links: CrossScenarioLink[],
  mode: CrossLinksDisplayMode,
  focus: { scenarioId?: string; nodeId?: string },
): CrossScenarioLink[] => {
  if (mode === 'off') return []
  if (mode === 'all') return links
  if (focus.nodeId && focus.scenarioId) {
    return links.filter((link) => (
      (link.fromScenarioId === focus.scenarioId && link.fromNodeId === focus.nodeId)
      || (link.toScenarioId === focus.scenarioId && link.toNodeId === focus.nodeId)
    ))
  }
  if (focus.scenarioId) {
    return links.filter((link) => link.fromScenarioId === focus.scenarioId || link.toScenarioId === focus.scenarioId)
  }
  return []
}

/** Counts cross-storyline links attached to each `(scenarioId, nodeId)` for node badges. */
export const countCrossLinksByNode = (links: CrossScenarioLink[]): Map<string, number> => {
  const counts = new Map<string, number>()
  const bump = (scenarioId: string, nodeId?: string) => {
    if (!nodeId) return
    const key = `${scenarioId}::${nodeId}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  for (const link of links) {
    bump(link.fromScenarioId, link.fromNodeId)
    bump(link.toScenarioId, link.toNodeId)
  }
  return counts
}
