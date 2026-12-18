import { ScenarioHistoryButtons } from './ScenarioHistoryButtons'
import { type GraphHistory } from './ScenarioStudioControls'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  FolderPlus,
  GitBranch,
  GripVertical,
  Layers,
  LayoutGrid,
  Link2,
  Maximize2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type {
  WorldEntity,
  WorldScenarioGraph,
  WorldScenarioGraphEdge,
  WorldScenarioGraphNode,
  WorldScenarioGroup,
  WorldScenarioGroupColor,
  WorldScenarioRuntime,
} from '../types/world'
import type { WorldScenarioValidationIssue } from '../lib/worldScenarioValidation'
import { scenarioCampaignLabels } from '../lib/worldScenarioAuthoringOptions'
import {
  addGraphNode,
  canConnectGraph,
  connectGraph,
  createGraphNode,
  deleteGraphNodes,
  disconnectGraphEdge,
  duplicateGraphNode,
  graphNodeGeometry,
  graphNodeKindLabel,
  graphNodeKinds,
  graphNodeRowHeight,
  layoutScenarioGraph,
  moveGraphNodes,
  suggestGraphPort,
  type GraphNodeGeometry,
  type GraphNodeKind,
  type GraphPortRef,
} from '../lib/worldScenarioGraphAuthoring'
import {
  computeScenarioSwimlanes,
  countCrossLinksByNode,
  crossAnchorsForLine,
  extractCrossScenarioLinks,
  findSwimlaneAtPoint,
  toLaneLocalPoint,
  type CanvasPoint,
  type ComputedSwimlane,
} from '../lib/worldScenarioCanvasLayout'
import { graphNodeRowTexts, graphTokenStatusText, type GraphTextContext } from '../lib/worldScenarioGraphText'
import { scenarioTrace, type ScenarioTraceStatus } from '../lib/worldScenarioTrace'
import { TraceJump, TraceLegend, TraceMark } from './ScenarioTraceControls'

type Props = {
  history?: GraphHistory
  playMode?: boolean
  scenarios: WorldScenarioRuntime[]
  selectedScenarioId: string
  selectedNodeId: string
  issuesByScenarioId: Record<string, WorldScenarioValidationIssue[]>
  textContext: GraphTextContext
  entities: WorldEntity[]
  locale: 'zh-CN' | 'en-US'
  elapsedSeconds?: number
  inspectorOpen: boolean
  canContinueStory: boolean
  focusRequest?: { scenarioId: string; nodeId?: string; seq: number }
  onToggleInspector: () => void
  onContinueStory: () => void
  onSelectNode: (scenarioId: string, nodeId: string) => void
  onOpenNode: (scenarioId: string, nodeId: string) => void
  onSelectScenario: (scenarioId: string, openSettings?: boolean) => void
  onChangeScenarioGraph: (scenarioId: string, graph: WorldScenarioGraph, selectNodeId?: string) => void
  onUpdateScenarioGroups: (scenarioId: string, groups: WorldScenarioGroup[]) => void
  onMoveScenarioLane: (scenarioId: string, lanePosition: CanvasPoint | undefined) => void
  onResetAllLanesLayout: () => void
  onAddScenario: () => void
  onRenameScenario: (scenarioId: string, title: string) => void
  onToggleScenarioEnabled: (scenarioId: string) => void
  onRestartScenario: (scenarioId: string) => void
  onDuplicateScenario: (scenarioId: string) => void
  onDeleteScenario: (scenarioId: string) => void
  onPlaytestNode?: (scenario: WorldScenarioRuntime, nodeId: string) => void
}

const GRID = 10
const snap = (value: number) => Math.round(value / GRID) * GRID
const GROUP_COLORS: readonly WorldScenarioGroupColor[] = ['amber', 'blue', 'green', 'purple']
const OVERVIEW_ZOOM_THRESHOLD = 0.62

/** Horizontal bezier for intra-storyline flow; loop-back edges arc cleanly below both nodes. */
const edgePath = (from: CanvasPoint, to: CanvasPoint, bottom: number) => {
  if (to.x > from.x + 24) {
    const control = Math.max(40, (to.x - from.x) * 0.45)
    return {
      d: `M ${from.x} ${from.y} C ${from.x + control} ${from.y}, ${to.x - control} ${to.y}, ${to.x} ${to.y}`,
      mid: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    }
  }
  const midX = (from.x + to.x) / 2
  return {
    d: `M ${from.x} ${from.y} C ${from.x + 70} ${from.y}, ${from.x + 70} ${bottom}, ${midX} ${bottom} C ${to.x - 70} ${bottom}, ${to.x - 70} ${to.y}, ${to.x} ${to.y}`,
    mid: { x: midX, y: bottom },
  }
}

/** Vertical S-curve for cross-storyline dependency links so they never collide visually with horizontal flow edges. */
const crossLinkPath = (
  src: { x: number; y: number; width: number; height: number },
  dst: { x: number; y: number; width: number; height: number },
  curveIndex: number,
) => {
  const srcCenterY = src.y + src.height / 2
  const dstCenterY = dst.y + dst.height / 2
  const jitter = ((curveIndex % 5) - 2) * 14
  const goingDown = dstCenterY >= srcCenterY
  const start = {
    x: src.x + src.width / 2 + jitter,
    y: goingDown ? src.y + src.height : src.y,
  }
  const end = {
    x: dst.x + dst.width / 2 - jitter * 0.5,
    y: goingDown ? dst.y : dst.y + dst.height,
  }
  const bend = Math.max(48, Math.min(180, Math.abs(end.y - start.y) * 0.46 + 24))
  const c1y = goingDown ? start.y + bend : start.y - bend
  const c2y = goingDown ? end.y - bend : end.y + bend
  return {
    d: `M ${start.x} ${start.y} C ${start.x} ${c1y}, ${end.x} ${c2y}, ${end.x} ${end.y}`,
    mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
  }
}

const altPorts = new Set(['timeout', 'else'])

const storylineStatusInfo = (scenario: WorldScenarioRuntime, zh: boolean) => {
  if (scenario.haltedAtSeconds !== undefined) return { label: zh ? '已终止' : 'Halted', tone: 'halted' as const }
  if (scenario.enabled === false) {
    return {
      label: scenario.graphState ? (zh ? '已暂停' : 'Paused') : (zh ? '未启用' : 'Draft'),
      tone: 'paused' as const,
    }
  }
  if (scenario.graphState?.ended) return { label: zh ? '已完成' : 'Completed', tone: 'done' as const }
  return { label: zh ? '进行中' : 'Running', tone: 'running' as const }
}

const storylineLocationSummary = (scenario: WorldScenarioRuntime, zh: boolean) => {
  const tokens = scenario.graphState?.tokens ?? []
  if (tokens.length > 0) {
    const names = [...new Set(tokens.map((token) => scenario.graph.nodes.find((node) => node.id === token.nodeId)?.title || token.nodeId))]
    return zh ? `当前：${names.join('、')}` : `Now: ${names.join(', ')}`
  }
  if (scenario.graphState?.ended) return zh ? '已走完' : 'Finished'
  return zh ? '尚未开始' : 'Not started'
}

export const WorldScenarioGraphEditor = ({
  history,
  playMode,
  scenarios,
  selectedScenarioId,
  selectedNodeId,
  issuesByScenarioId,
  textContext,
  entities,
  locale,
  elapsedSeconds,
  inspectorOpen,
  canContinueStory,
  focusRequest,
  onToggleInspector,
  onContinueStory,
  onSelectNode,
  onOpenNode,
  onSelectScenario,
  onChangeScenarioGraph,
  onUpdateScenarioGroups,
  onMoveScenarioLane,
  onResetAllLanesLayout,
  onAddScenario,
  onRenameScenario,
  onToggleScenarioEnabled,
  onRestartScenario,
  onDuplicateScenario,
  onDeleteScenario,
  onPlaytestNode,
}: Props) => {
  const zh = locale === 'zh-CN'
  const [zoom, setZoom] = useState(0.85)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())
  const [showCrossLinks, setShowCrossLinks] = useState(false)
  const [selectedEdge, setSelectedEdge] = useState<{ scenarioId: string; edgeId: string } | null>(null)
  const [draftLanePositions, setDraftLanePositions] = useState<Record<string, CanvasPoint> | null>(null)
  const [draftNodePositions, setDraftNodePositions] = useState<{ scenarioId: string; positions: Record<string, CanvasPoint> } | null>(null)
  const [draftGroups, setDraftGroups] = useState<{ scenarioId: string; groups: WorldScenarioGroup[] } | null>(null)
  const [connecting, setConnecting] = useState<{
    scenarioId: string
    from: GraphPortRef
    start: CanvasPoint
    current: CanvasPoint
    hover?: { scenarioId: string; nodeId: string }
    crossRefused?: boolean
  } | null>(null)
  const [createMenu, setCreateMenu] = useState<{ scenarioId: string; localAt: CanvasPoint; globalAt: CanvasPoint; from?: GraphPortRef } | null>(null)
  const [paletteGhost, setPaletteGhost] = useState<{ kind: GraphNodeKind; clientX: number; clientY: number } | null>(null)
  const [editingTitle, setEditingTitle] = useState<{ scenarioId: string; value: string } | null>(null)
  const [editingGroup, setEditingGroup] = useState<{ scenarioId: string; groupId: string; value: string } | null>(null)
  const [confirmRestartId, setConfirmRestartId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  const isOverview = zoom < OVERVIEW_ZOOM_THRESHOLD
  const activeScenario = scenarios.find((item) => item.id === selectedScenarioId) ?? scenarios[0]
  const activeScenarioHasStart = Boolean(activeScenario?.graph.nodes.some((node) => node.kind === 'start'))
  const allScenariosHaveStart = scenarios.length > 0 && scenarios.every((item) => item.graph.nodes.some((node) => node.kind === 'start'))

  const traces = useMemo(() => playMode ? new Map(scenarios.map(item => [item.id, scenarioTrace(item)])) : undefined, [playMode, scenarios])
  const [traceFocus, setTraceFocus] = useState<{ scenarioId: string; nodeId: string }>()
  const locateCurrent = (scenarioId: string, nodeId: string) => {
    setSelectedEdge(null)
    setCreateMenu(null)
    if (collapsedIds.has(scenarioId)) {
      const next = new Set(collapsedIds)
      next.delete(scenarioId)
      setCollapsedIds(next)
    }
    if (isOverview) setZoom(0.85)
    if (sidebarOpen && (viewportRef.current?.clientWidth ?? 0) < 330) setSidebarOpen(false)
    onSelectNode(scenarioId, nodeId)
    setTraceFocus({ scenarioId, nodeId })
  }

  // Measure after expanding the lane and leaving overview. Do not track tokens
  // continuously: switching branches or a game tick must never steal the viewport.
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!traceFocus || !viewport) return
    const { scenarioId, nodeId } = traceFocus
    const card = viewport.querySelector<HTMLElement>(`[data-scenario-id="${CSS.escape(scenarioId)}"][data-node-id="${CSS.escape(nodeId)}"]`)
    if (!card) return
    const box = card.getBoundingClientRect()
    const view = viewport.getBoundingClientRect()
    const usableHeight = Math.max(0, viewport.clientHeight - 56)
    viewport.scrollTo({
      left: viewport.scrollLeft + box.left - view.left + (box.width - viewport.clientWidth) / 2,
      top: viewport.scrollTop + box.top - view.top + Math.min(-16, (box.height - usableHeight) / 2),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [traceFocus])

  const defaultsFor = useCallback((scenario: WorldScenarioRuntime) => {
    const validIds = (scenario.castEntityIds?.length ? scenario.castEntityIds : entities.map((entity) => entity.id))
      .filter((id) => entities.some((entity) => entity.id === id))
    return { zh, entityIds: validIds }
  }, [entities, zh])

  const layout = useMemo(() => computeScenarioSwimlanes(scenarios, {
    collapsedIds,
    draftLanePositions,
    draftNodePositions,
    draftGroups,
    extraPoint: connecting?.current,
  }), [collapsedIds, connecting, draftGroups, draftLanePositions, draftNodePositions, scenarios])

  const geometryByKey = useMemo(() => {
    const map = new Map<string, GraphNodeGeometry>()
    for (const scenario of scenarios) {
      for (const node of scenario.graph.nodes) {
        map.set(`${scenario.id}::${node.id}`, graphNodeGeometry(node))
      }
    }
    return map
  }, [scenarios])

  const nodeByKey = useMemo(() => {
    const map = new Map<string, WorldScenarioGraphNode>()
    for (const scenario of scenarios) {
      for (const node of scenario.graph.nodes) {
        map.set(`${scenario.id}::${node.id}`, node)
      }
    }
    return map
  }, [scenarios])

  const issuesByNodeKey = useMemo(() => {
    const map = new Map<string, WorldScenarioValidationIssue[]>()
    for (const scenario of scenarios) {
      for (const issue of issuesByScenarioId[scenario.id] ?? []) {
        if (!issue.nodeId) continue
        const key = `${scenario.id}::${issue.nodeId}`
        map.set(key, [...(map.get(key) ?? []), issue])
      }
    }
    return map
  }, [issuesByScenarioId, scenarios])

  const tokensByNodeKey = useMemo(() => {
    const map = new Map<string, NonNullable<WorldScenarioRuntime['graphState']>['tokens']>()
    for (const scenario of scenarios) {
      for (const token of scenario.graphState?.tokens ?? []) {
        const key = `${scenario.id}::${token.nodeId}`
        map.set(key, [...(map.get(key) ?? []), token])
      }
    }
    return map
  }, [scenarios])

  const allCrossLinks = useMemo(() => extractCrossScenarioLinks(scenarios, zh), [scenarios, zh])
  const crossLinkCountByNodeKey = useMemo(() => countCrossLinksByNode(allCrossLinks), [allCrossLinks])
  const portPoint = useCallback((lane: ComputedSwimlane, nodeId: string, port: string): CanvasPoint | undefined => {
    const position = lane.globalPositions[nodeId]
    const size = geometryByKey.get(`${lane.scenario.id}::${nodeId}`)
    if (!position || !size) return undefined
    const row = size.rows.find((candidate) => candidate.port === port)
    return { x: position.x + size.width, y: position.y + (row?.y ?? size.height / 2) }
  }, [geometryByKey])

  const inputPoint = useCallback((lane: ComputedSwimlane, nodeId: string): CanvasPoint | undefined => {
    const position = lane.globalPositions[nodeId]
    const size = geometryByKey.get(`${lane.scenario.id}::${nodeId}`)
    return position && size ? { x: position.x, y: position.y + size.inputY } : undefined
  }, [geometryByKey])

  const renderedEdges = useMemo(() => {
    const out: Array<{
      scenarioId: string
      edge: WorldScenarioGraphEdge
      d: string
      mid: CanvasPoint
      className: string
      fromLabel: string
      toLabel: string
    }> = []
    for (const lane of layout.lanes) {
      if (lane.collapsed) continue
      const { scenario } = lane
      scenario.graph.edges.forEach((edge, index) => {
        const from = portPoint(lane, edge.from.nodeId, edge.from.port)
        const to = inputPoint(lane, edge.to)
        const source = nodeByKey.get(`${scenario.id}::${edge.from.nodeId}`)
        const sourceSize = geometryByKey.get(`${scenario.id}::${edge.from.nodeId}`)
        const targetSize = geometryByKey.get(`${scenario.id}::${edge.to}`)
        if (!from || !to || !source || !sourceSize || !targetSize) return
        const sourceBottom = lane.globalPositions[edge.from.nodeId].y + sourceSize.height
        const targetBottom = lane.globalPositions[edge.to].y + targetSize.height
        const target = nodeByKey.get(`${scenario.id}::${edge.to}`)
        const src = lane.globalPositions[edge.from.nodeId], dst = lane.globalPositions[edge.to]
        const gap = dst.y - sourceBottom
        const stacked = source.kind === 'action' && target?.kind === 'action' && edge.from.port === 'out'
          && src.x === dst.x && gap > 0 && gap <= 32
        const midX = src.x + Math.min(sourceSize.width, targetSize.width) / 2
        const path = stacked ? { d: `M ${midX} ${sourceBottom} V ${dst.y}`, mid: { x: midX, y: sourceBottom + gap / 2 } }
          : edgePath(from, to, Math.max(sourceBottom, targetBottom) + 28 + (index % 4) * 8)
        out.push({
          scenarioId: scenario.id,
          edge,
          ...path,
          className: `from-${source.kind}${altPorts.has(edge.from.port) ? ' alt' : ''}${!stacked && to.x <= from.x + 24 ? ' back' : ''}`,
          fromLabel: source.title || edge.from.nodeId,
          toLabel: target?.title || edge.to,
        })
      })
    }
    return out
  }, [geometryByKey, inputPoint, layout.lanes, nodeByKey, portPoint])

  const renderedCrossLinks = useMemo(() => {
    if (!showCrossLinks) return []
    const resolveRect = (scenarioId: string, nodeId?: string) => {
      const lane = layout.laneById.get(scenarioId)
      if (!lane) return undefined
      if (!lane.collapsed && nodeId) {
        const pos = lane.globalPositions[nodeId]
        const size = geometryByKey.get(`${scenarioId}::${nodeId}`)
        if (pos && size) return { x: pos.x, y: pos.y, width: size.width, height: size.height }
      }
      return { x: lane.x + 28, y: lane.y + 4, width: Math.min(280, lane.width - 56), height: lane.height - 8 }
    }
    return allCrossLinks.flatMap((link, index) => {
      const src = resolveRect(link.fromScenarioId, link.fromNodeId)
      const dst = resolveRect(link.toScenarioId, link.toNodeId)
      if (!src || !dst) return []
      return [{ link, ...crossLinkPath(src, dst, index) }]
    })
  }, [allCrossLinks, geometryByKey, layout.laneById, showCrossLinks])

  const clientToCanvas = useCallback((clientX: number, clientY: number): CanvasPoint => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return { x: 40, y: 40 }
    return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom }
  }, [zoom])

  const scrollToLaneOrNode = useCallback((scenarioId: string, nodeId?: string) => {
    const viewport = viewportRef.current
    const lane = layout.laneById.get(scenarioId)
    if (!viewport || !lane) return
    const nodePos = nodeId && !lane.collapsed ? lane.globalPositions[nodeId] : undefined
    const targetX = nodePos ? Math.max(0, (nodePos.x - 120) * zoom) : Math.max(0, (lane.x - 20) * zoom)
    const targetY = nodePos ? Math.max(0, (nodePos.y - 120) * zoom) : Math.max(0, (lane.y - 16) * zoom)
    viewport.scrollTo({ left: targetX, top: targetY, behavior: 'smooth' })
  }, [layout.laneById, zoom])

  useEffect(() => {
    if (!focusRequest) return
    setCollapsedIds((current) => {
      if (!current.has(focusRequest.scenarioId)) return current
      const next = new Set(current)
      next.delete(focusRequest.scenarioId)
      return next
    })
    const timer = window.setTimeout(() => scrollToLaneOrNode(focusRequest.scenarioId, focusRequest.nodeId), 30)
    return () => window.clearTimeout(timer)
  }, [focusRequest, scrollToLaneOrNode])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom((current) => Math.max(0.35, Math.min(1.6, Number((current - Math.sign(event.deltaY) * 0.08).toFixed(2)))))
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [])

  const hitTestAnyNode = (point: CanvasPoint, excludeStart = true): { scenarioId: string; node: WorldScenarioGraphNode } | undefined => {
    for (let index = layout.lanes.length - 1; index >= 0; index -= 1) {
      const lane = layout.lanes[index]
      if (lane.collapsed) continue
      for (const node of lane.scenario.graph.nodes) {
        if (excludeStart && node.kind === 'start') continue
        const position = lane.globalPositions[node.id]
        const size = geometryByKey.get(`${lane.scenario.id}::${node.id}`)
        if (!position || !size) continue
        if (
          point.x >= position.x - 14
          && point.x <= position.x + size.width + 6
          && point.y >= position.y - 6
          && point.y <= position.y + size.height + 6
        ) {
          return { scenarioId: lane.scenario.id, node }
        }
      }
    }
    return undefined
  }

  /** Pointer drag helper: calls `move` while dragging and `end(moved)` once. */
  const track = (
    event: ReactPointerEvent,
    move: (moveEvent: PointerEvent, moved: boolean) => void,
    end: (upEvent: PointerEvent, moved: boolean) => void,
  ) => {
    const startX = event.clientX
    const startY = event.clientY
    let moved = false
    const onMove = (moveEvent: PointerEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4) return
      moved = true
      move(moveEvent, moved)
    }
    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      end(upEvent, moved)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const startLaneDrag = (lane: ComputedSwimlane) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input, select')) return
    event.stopPropagation()
    setSelectedEdge(null)
    setCreateMenu(null)
    const origin = { x: lane.x, y: lane.y }
    let latest = origin
    track(event, (moveEvent) => {
      latest = {
        x: Math.max(8, snap(origin.x + (moveEvent.clientX - event.clientX) / zoom)),
        y: Math.max(8, snap(origin.y + (moveEvent.clientY - event.clientY) / zoom)),
      }
      setDraftLanePositions({ [lane.scenario.id]: latest })
    }, (_up, moved) => {
      setDraftLanePositions(null)
      if (moved) {
        onSelectScenario(lane.scenario.id)
        onMoveScenarioLane(lane.scenario.id, latest)
      } else {
        onSelectScenario(lane.scenario.id)
      }
    })
  }

  const startNodeDrag = (lane: ComputedSwimlane, nodeId: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input, .scenario-graph-port')) return
    event.stopPropagation()
    setSelectedEdge(null)
    setCreateMenu(null)
    onSelectNode(lane.scenario.id, nodeId)
    const origin = lane.localPositions[nodeId] ?? { x: 40, y: 40 }
    let latest = origin
    track(event, (moveEvent) => {
      latest = {
        x: Math.max(8, snap(origin.x + (moveEvent.clientX - event.clientX) / zoom)),
        y: Math.max(8, snap(origin.y + (moveEvent.clientY - event.clientY) / zoom)),
      }
      setDraftNodePositions({ scenarioId: lane.scenario.id, positions: { [nodeId]: latest } })
    }, (_up, moved) => {
      setDraftNodePositions(null)
      if (moved) onChangeScenarioGraph(lane.scenario.id, moveGraphNodes(lane.scenario.graph, { [nodeId]: latest }))
      else onOpenNode(lane.scenario.id, nodeId)
    })
  }

  const startConnect = (lane: ComputedSwimlane, from: GraphPortRef) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    setSelectedEdge(null)
    setCreateMenu(null)
    const start = portPoint(lane, from.nodeId, from.port)
    if (!start) return
    let hover: { scenarioId: string; nodeId: string } | undefined
    let crossRefused = false
    let current = start
    setConnecting({ scenarioId: lane.scenario.id, from, start, current })
    track(event, (moveEvent) => {
      current = clientToCanvas(moveEvent.clientX, moveEvent.clientY)
      const hit = hitTestAnyNode(current)
      hover = hit ? { scenarioId: hit.scenarioId, nodeId: hit.node.id } : undefined
      crossRefused = Boolean(hit && hit.scenarioId !== lane.scenario.id)
      setConnecting({ scenarioId: lane.scenario.id, from, start, current, hover, crossRefused })
    }, (_up, moved) => {
      setConnecting(null)
      if (!moved) return
      if (hover) {
        if (hover.scenarioId === lane.scenario.id && canConnectGraph(lane.scenario.graph, from, hover.nodeId)) {
          onChangeScenarioGraph(lane.scenario.id, connectGraph(lane.scenario.graph, from, hover.nodeId))
        }
      } else if (Math.hypot(current.x - start.x, current.y - start.y) > 36) {
        setCreateMenu({
          scenarioId: lane.scenario.id,
          localAt: toLaneLocalPoint(lane, current),
          globalAt: current,
          from,
        })
      }
    })
  }

  const createNodeInLane = (scenarioId: string, kind: GraphNodeKind, localAt: CanvasPoint, from?: GraphPortRef) => {
    const target = scenarios.find((item) => item.id === scenarioId)
    if (!target) {
      setCreateMenu(null)
      onAddScenario()
      return
    }
    const defaults = defaultsFor(target)
    const probe = createGraphNode(kind, target.graph, defaults)
    const position = { x: Math.max(8, snap(localAt.x)), y: Math.max(8, snap(localAt.y - graphNodeGeometry(probe).inputY)) }
    const node = createGraphNode(kind, target.graph, defaults, position)
    setCreateMenu(null)
    setCollapsedIds((current) => {
      if (!current.has(scenarioId)) return current
      const next = new Set(current)
      next.delete(scenarioId)
      return next
    })
    onChangeScenarioGraph(scenarioId, addGraphNode(target.graph, node, from), node.id)
  }

  const addFromPalette = (kind: GraphNodeKind) => {
    if (!activeScenario) {
      onAddScenario()
      return
    }
    if (kind === 'start' && activeScenarioHasStart) return
    const lane = layout.laneById.get(activeScenario.id)
    const from = kind === 'start' ? undefined : suggestGraphPort(activeScenario.graph, selectedNodeId)
    const anchor = from && lane ? lane.localPositions[from.nodeId] : undefined
    let localAt: CanvasPoint
    if (anchor && from) {
      const size = geometryByKey.get(`${activeScenario.id}::${from.nodeId}`)!
      const siblings = activeScenario.graph.edges.filter((edge) => edge.from.nodeId === from.nodeId).length
      localAt = { x: anchor.x + size.width + 70, y: anchor.y + size.inputY + siblings * 90 }
    } else {
      localAt = { x: 40, y: 40 }
    }
    createNodeInLane(activeScenario.id, kind, localAt, from)
  }

  const startPaletteDrag = (kind: GraphNodeKind) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    track(event, (moveEvent) => setPaletteGhost({ kind, clientX: moveEvent.clientX, clientY: moveEvent.clientY }), (upEvent, moved) => {
      setPaletteGhost(null)
      if (!moved) {
        addFromPalette(kind)
        return
      }
      const rect = viewportRef.current?.getBoundingClientRect()
      if (!rect || upEvent.clientX < rect.left || upEvent.clientX > rect.right || upEvent.clientY < rect.top || upEvent.clientY > rect.bottom) return
      const canvasPoint = clientToCanvas(upEvent.clientX, upEvent.clientY)
      const targetLane = findSwimlaneAtPoint(layout.lanes, canvasPoint) ?? (activeScenario ? layout.laneById.get(activeScenario.id) : undefined)
      if (!targetLane) {
        onAddScenario()
        return
      }
      if (kind === 'start' && targetLane.scenario.graph.nodes.some((node) => node.kind === 'start')) return
      createNodeInLane(targetLane.scenario.id, kind, toLaneLocalPoint(targetLane, canvasPoint))
    })
  }

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (
      event.button !== 0
      || (event.target as HTMLElement).closest(
        '.scenario-graph-node, .scenario-flow-group, .scenario-swimlane-header, .scenario-graph-edge-pill, .scenario-graph-create-menu, .scenario-floating-controls, .scenario-selection-pill, button, input, select',
      )
    ) {
      return
    }
    setSelectedEdge(null)
    setCreateMenu(null)
    const viewport = viewportRef.current
    if (!viewport) return
    const left = viewport.scrollLeft
    const top = viewport.scrollTop
    const clickedLane = findSwimlaneAtPoint(layout.lanes, clientToCanvas(event.clientX, event.clientY))
    track(event, (moveEvent) => {
      setIsPanning(true)
      viewport.scrollLeft = left - (moveEvent.clientX - event.clientX)
      viewport.scrollTop = top - (moveEvent.clientY - event.clientY)
    }, (_up, moved) => {
      setIsPanning(false)
      if (!moved) {
        if (clickedLane) onSelectScenario(clickedLane.scenario.id)
        else onSelectNode('', '')
      }
    })
  }

  const nodesInGroup = (lane: ComputedSwimlane, group: WorldScenarioGroup) => lane.scenario.graph.nodes.filter((node) => {
    const position = lane.localPositions[node.id]
    const size = geometryByKey.get(`${lane.scenario.id}::${node.id}`)
    if (!position || !size) return false
    const cx = position.x + size.width / 2
    const cy = position.y + size.inputY
    return cx >= group.x && cx <= group.x + group.width && cy >= group.y && cy <= group.y + group.height
  }).map((node) => node.id)

  const startGroupDrag = (lane: ComputedSwimlane, group: WorldScenarioGroup) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input')) return
    event.stopPropagation()
    const members = nodesInGroup(lane, group)
    const baseGroups = lane.groups
    let dx = 0
    let dy = 0
    track(event, (moveEvent) => {
      dx = Math.max(snap((moveEvent.clientX - event.clientX) / zoom), 8 - group.x)
      dy = Math.max(snap((moveEvent.clientY - event.clientY) / zoom), 8 - group.y)
      setDraftGroups({
        scenarioId: lane.scenario.id,
        groups: baseGroups.map((item) => item.id === group.id ? { ...item, x: group.x + dx, y: group.y + dy } : item),
      })
      if (members.length) {
        setDraftNodePositions({
          scenarioId: lane.scenario.id,
          positions: Object.fromEntries(members.map((id) => [id, { x: lane.localPositions[id].x + dx, y: lane.localPositions[id].y + dy }])),
        })
      }
    }, (_up, moved) => {
      setDraftGroups(null)
      setDraftNodePositions(null)
      if (!moved) return
      onUpdateScenarioGroups(
        lane.scenario.id,
        baseGroups.map((item) => item.id === group.id ? { ...item, x: group.x + dx, y: group.y + dy } : item),
      )
      if (members.length) {
        onChangeScenarioGraph(
          lane.scenario.id,
          moveGraphNodes(
            lane.scenario.graph,
            Object.fromEntries(members.map((id) => [id, { x: lane.localPositions[id].x + dx, y: lane.localPositions[id].y + dy }])),
          ),
        )
      }
    })
  }

  const startGroupResize = (lane: ComputedSwimlane, group: WorldScenarioGroup) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    const baseGroups = lane.groups
    let next = baseGroups
    track(event, (moveEvent) => {
      next = baseGroups.map((item) => item.id === group.id ? {
        ...item,
        width: Math.max(240, snap(group.width + (moveEvent.clientX - event.clientX) / zoom)),
        height: Math.max(140, snap(group.height + (moveEvent.clientY - event.clientY) / zoom)),
      } : item)
      setDraftGroups({ scenarioId: lane.scenario.id, groups: next })
    }, (_up, moved) => {
      setDraftGroups(null)
      if (moved) onUpdateScenarioGroups(lane.scenario.id, next)
    })
  }

  const addGroupToLane = (scenarioId: string) => {
    const lane = layout.laneById.get(scenarioId)
    if (!lane) return
    const anchor = (selectedScenarioId === scenarioId && lane.localPositions[selectedNodeId]) || { x: 40, y: 40 }
    onUpdateScenarioGroups(scenarioId, [...lane.groups, {
      id: `group-${Date.now()}`,
      title: zh ? `章节 ${lane.groups.length + 1}` : `Chapter ${lane.groups.length + 1}`,
      color: GROUP_COLORS[lane.groups.length % GROUP_COLORS.length],
      x: Math.max(8, snap(anchor.x - 20)),
      y: Math.max(8, snap(anchor.y - 36)),
      width: 520,
      height: 220,
    }])
  }

  const toggleLaneCollapsed = (scenarioId: string) => {
    setCollapsedIds((current) => {
      const next = new Set(current)
      if (next.has(scenarioId)) next.delete(scenarioId)
      else next.add(scenarioId)
      return next
    })
  }

  const expandedLaneCount = scenarios.filter((item) => !collapsedIds.has(item.id)).length
  const toggleSoloOrExpandAll = () => {
    if (scenarios.length <= 1) return
    if (expandedLaneCount > 1 && activeScenario) {
      setCollapsedIds(new Set(scenarios.filter((item) => item.id !== activeScenario.id).map((item) => item.id)))
    } else {
      setCollapsedIds(new Set())
    }
  }

  const deleteSelection = () => {
    if (selectedEdge) {
      const target = scenarios.find((item) => item.id === selectedEdge.scenarioId)
      if (target) onChangeScenarioGraph(target.id, disconnectGraphEdge(target.graph, selectedEdge.edgeId))
      setSelectedEdge(null)
    } else if (activeScenario && selectedNodeId && activeScenario.graph.nodes.some((node) => node.id === selectedNodeId)) {
      onChangeScenarioGraph(activeScenario.id, deleteGraphNodes(activeScenario.graph, [selectedNodeId]), '')
    }
  }

  const duplicateSelection = () => {
    if (!activeScenario || !selectedNodeId) return
    const result = duplicateGraphNode(activeScenario.graph, selectedNodeId)
    if (result.nodeId) onChangeScenarioGraph(activeScenario.id, result.graph, result.nodeId)
  }

  const fitCanvas = () => {
    const viewport = viewportRef.current
    if (!viewport) return
    const fitW = (viewport.clientWidth - 28) / layout.bounds.width
    const fitH = (viewport.clientHeight - 28) / layout.bounds.height
    setZoom(Math.max(0.35, Math.min(1, Number(Math.min(fitW, fitH).toFixed(2)))))
    viewport.scrollTo({ left: 0, top: 0, behavior: 'smooth' })
  }

  const totalNodes = scenarios.reduce((sum, item) => sum + item.graph.nodes.length, 0)
  const totalErrors = scenarios.reduce((sum, item) => sum + (issuesByScenarioId[item.id] ?? []).filter((issue) => issue.severity === 'error').length, 0)
  const totalWarnings = scenarios.reduce((sum, item) => sum + (issuesByScenarioId[item.id] ?? []).filter((issue) => issue.severity === 'warning').length, 0)
  const hasAnyCustomLane = scenarios.some((item) => Boolean(item.lanePosition))

  const selectedEdgeView = selectedEdge
    ? renderedEdges.find((item) => item.scenarioId === selectedEdge.scenarioId && item.edge.id === selectedEdge.edgeId)
    : undefined
  const selectedNodeObj = activeScenario && selectedNodeId
    ? activeScenario.graph.nodes.find((node) => node.id === selectedNodeId)
    : undefined

  // Group outline items by campaignId if any storyline defines one.
  const outlineSections = useMemo(() => {
    const labels = scenarioCampaignLabels(scenarios, zh)
    if (!labels.size) return [{ key: 'all', title: '', lanes: layout.lanes }]
    const groups = new Map<string, ComputedSwimlane[]>()
    for (const lane of layout.lanes) {
      const key = lane.scenario.campaignId || ''
      groups.set(key, [...(groups.get(key) ?? []), lane])
    }
    return [...groups.entries()].map(([key, lanes]) => ({
      key,
      title: labels.get(key) ?? (zh ? '独立剧情线' : 'Standalone'),
      lanes,
    }))
  }, [layout.lanes, scenarios, zh])

  return (
    <section
      className={`scenario-flow-map scenario-flow-editor scenario-graph-editor scenario-unified-studio${playMode ? ' tracing' : ''}${sidebarOpen ? '' : ' sidebar-collapsed'}`}
      aria-label={zh ? '剧情节点图' : 'Storyline node graph'}
    >
      <header className="scenario-flow-studio-header scenario-unified-header">
        <div className="scenario-flow-topbar">
          <div className="scenario-flow-heading scenario-graph-heading">
            <button
              type="button"
              className="scenario-rail-toggle"
              title={sidebarOpen ? (zh ? '收起左侧大纲与组件栏' : 'Collapse sidebar') : (zh ? '展开左侧大纲与组件栏' : 'Expand sidebar')}
              onClick={() => setSidebarOpen((open) => !open)}
            >
              {sidebarOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
            </button>
            {!playMode && history && <ScenarioHistoryButtons history={history} zh={zh} />}
            <strong><GitBranch size={15} />{zh ? '剧情总图' : 'Story Graph'}</strong>
            <span className="scenario-flow-count-badge">{zh ? `${scenarios.length} 条线 · ${totalNodes} 节点` : `${scenarios.length} lines · ${totalNodes} nodes`}</span>
            {(totalErrors > 0 || totalWarnings > 0) && (
              <span className={`scenario-flow-count-badge ${totalErrors ? 'error' : 'warning'}`}>
                {totalErrors ? (zh ? `${totalErrors} 个错误` : `${totalErrors} errors`) : ''}
                {totalErrors && totalWarnings ? ' · ' : ''}
                {totalWarnings ? (zh ? `${totalWarnings} 个提醒` : `${totalWarnings} warnings`) : ''}
              </span>
            )}
          </div>

          <div className="scenario-flow-primary-actions">
            {scenarios.length > 1 && (
              <button
                type="button"
                className="scenario-xlink-toggle"
                role="switch"
                aria-label={zh ? '跨线依赖显示' : 'Cross-line links'}
                aria-checked={showCrossLinks}
                onClick={() => setShowCrossLinks(current => !current)}
              >
                <Link2 size={12} aria-hidden="true" />
                {zh ? '跨线' : 'Links'}{allCrossLinks.length > 0 ? ` (${allCrossLinks.length})` : ''}
                <span className="scenario-xlink-state" aria-hidden="true">
                  {showCrossLinks ? (zh ? '开' : 'On') : (zh ? '关' : 'Off')}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={scenarios.length === 0}
              title={hasAnyCustomLane
                ? (zh ? '整理所有节点并将自由拖拽的泳道重新纵向对齐' : 'Auto-layout every storyline and stack all swimlanes vertically')
                : (zh ? '自动整理所有剧情线布局' : 'Auto-layout all storylines')}
              onClick={onResetAllLanesLayout}
            >
              <LayoutGrid size={13} />{zh ? '全部整理' : 'Tidy all'}
            </button>
            <button type="button" onClick={onAddScenario}><Plus size={13} />{zh ? '新建剧情线' : 'New line'}</button>
            <button type="button" className="scenario-flow-cta" disabled={!canContinueStory} onClick={onContinueStory}><Play size={13} />{zh ? '进入剧情对话' : 'Dialogue'}</button>
            {activeScenario && (
              <button type="button" className={`scenario-inspector-toggle${inspectorOpen ? ' active' : ''}`} onClick={onToggleInspector}>
                {inspectorOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}{zh ? '属性' : 'Inspector'}
              </button>
            )}
          </div>
        </div>
        {traces && activeScenario && (
          <div className="scenario-trace-bar">
            <TraceJump zh={zh} currentIds={traces.get(activeScenario.id)?.currentIds ?? []} selectedId={selectedNodeId}
              locate={(id) => locateCurrent(activeScenario.id, id)} />
            <TraceLegend zh={zh} />
          </div>
        )}
      </header>

      <div className="scenario-graph-body scenario-unified-body">
        {sidebarOpen && (
          <aside className="scenario-unified-rail" aria-label={zh ? '剧情线大纲与节点面板' : 'Storyline outline and node palette'}>
            <section className="scenario-outline-section">
              <header>
                <span>{zh ? `剧情线 (${scenarios.length})` : `Storylines (${scenarios.length})`}</span>
                {scenarios.length > 1 && (
                  <button type="button" className="scenario-outline-solo" onClick={toggleSoloOrExpandAll}>
                    {expandedLaneCount > 1 ? (zh ? '仅看当前' : 'Solo') : (zh ? '全部展开' : 'Expand all')}
                  </button>
                )}
              </header>
              <div className="scenario-outline-list">
                {scenarios.length === 0 && (
                  <p className="scenario-outline-empty">{zh ? '还没有剧情线' : 'No storylines yet'}</p>
                )}
                {outlineSections.map((section) => (
                  <div key={section.key} className="scenario-outline-group">
                    {section.title && <small className="scenario-outline-group-title" title={section.title}>{section.title}</small>}
                    {section.lanes.map((lane) => {
                      const item = lane.scenario
                      const issues = issuesByScenarioId[item.id] ?? []
                      const errors = issues.filter((issue) => issue.severity === 'error').length
                      const runningTokens = item.graphState?.tokens.length ?? 0
                      const selected = item.id === activeScenario?.id
                      return (
                        <div
                          key={item.id}
                          className={`scenario-outline-item accent-${lane.accent}${selected ? ' selected' : ''}${item.enabled === false ? ' paused' : ''}${lane.collapsed ? ' collapsed' : ''}`}
                        >
                          <button
                            type="button"
                            className="scenario-outline-chevron"
                            title={lane.collapsed ? (zh ? '展开泳道' : 'Expand swimlane') : (zh ? '折叠泳道' : 'Collapse swimlane')}
                            onClick={() => toggleLaneCollapsed(item.id)}
                          >
                            {lane.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                          </button>
                          <button
                            type="button"
                            className="scenario-outline-main"
                            onClick={() => {
                              setCollapsedIds((current) => {
                                if (!current.has(item.id)) return current
                                const next = new Set(current)
                                next.delete(item.id)
                                return next
                              })
                              onSelectScenario(item.id)
                              window.setTimeout(() => scrollToLaneOrNode(item.id), 20)
                            }}
                          >
                            <i className="scenario-outline-dot" aria-hidden="true" />
                            <span className="scenario-outline-name" title={item.title}>{item.title}</span>
                            {runningTokens > 0 && <b className="scenario-outline-token-dot" title={zh ? '正在等待/执行' : 'Active token'} />}
                            {errors > 0 && <b className="scenario-outline-error-dot" title={zh ? `${errors} 个错误` : `${errors} errors`}>{errors}</b>}
                            <em className="scenario-outline-count">{item.graph.nodes.length}</em>
                          </button>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </section>

            <section className="scenario-palette-section" aria-label={zh ? '节点面板' : 'Node palette'}>
              <header>
                <span>{zh ? '添加节点' : 'Add node'}</span>
                <small>{zh ? '点击接入 · 拖入任意泳道' : 'Click or drag to any lane'}</small>
              </header>
              <div className="scenario-palette-grid">
                {graphNodeKinds.map((kind) => (
                  <button
                    type="button"
                    key={kind}
                    className={`scenario-graph-palette-item kind-${kind}`}
                    disabled={kind === 'start' && allScenariosHaveStart}
                    title={kind === 'start' && activeScenarioHasStart
                      ? (allScenariosHaveStart
                        ? (zh ? '所有剧情线都已有开始节点' : 'Every storyline already has a Start node')
                        : (zh ? '当前剧情线已有开始节点（可拖到其他缺开始节点的泳道）' : 'Active storyline already has a Start node (drag onto another lane without one)'))
                      : (zh ? '点击接在选中节点后，或拖到画布任意泳道' : 'Click to attach, or drag onto any swimlane')}
                    onPointerDown={startPaletteDrag(kind)}
                  >
                    <i aria-hidden="true" />{graphNodeKindLabel(kind, zh)}
                  </button>
                ))}
              </div>
            </section>
          </aside>
        )}

        <div className="scenario-unified-stage">
          <div
            ref={viewportRef}
            className={`scenario-flow-viewport scenario-graph-viewport${isPanning ? ' is-panning' : ''}${isOverview ? ' is-overview' : ''}`}
            tabIndex={0}
            onPointerDown={startPan}
            onDoubleClick={(event) => {
              if ((event.target as HTMLElement).closest('.scenario-graph-node, .scenario-flow-group, .scenario-swimlane-header, .scenario-graph-create-menu, button, input')) return
              if (scenarios.length === 0) {
                onAddScenario()
                return
              }
              const globalAt = clientToCanvas(event.clientX, event.clientY)
              const targetLane = findSwimlaneAtPoint(layout.lanes, globalAt) ?? (activeScenario ? layout.laneById.get(activeScenario.id) : undefined)
              if (!targetLane || targetLane.collapsed) return
              setCreateMenu({ scenarioId: targetLane.scenario.id, localAt: toLaneLocalPoint(targetLane, globalAt), globalAt })
            }}
            onKeyDown={(event) => {
              if ((event.target as HTMLElement).closest('input, textarea, select')) return
              if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelection() }
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelection() }
              if (event.key === 'Escape') { setCreateMenu(null); setSelectedEdge(null); setConfirmDeleteId(null); setConfirmRestartId(null) }
            }}
          >
            <div ref={canvasRef} className="scenario-flow-canvas scenario-graph-canvas" style={{ width: layout.bounds.width, height: layout.bounds.height, zoom }}>
                {layout.lanes.map((lane) => {
                  const item = lane.scenario
                  const selected = item.id === activeScenario?.id
                  const status = storylineStatusInfo(item, zh)
                  const laneIssues = issuesByScenarioId[item.id] ?? []
                  const laneErrors = laneIssues.filter((issue) => issue.severity === 'error').length
                  const laneWarnings = laneIssues.length - laneErrors
                  const isEditingThisTitle = editingTitle?.scenarioId === item.id
                  const confirmingRestart = confirmRestartId === item.id
                  const confirmingDelete = confirmDeleteId === item.id
                  const locationText = storylineLocationSummary(item, zh)

                  return (
                    <section
                      key={item.id}
                      className={`scenario-swimlane accent-${lane.accent}${selected ? ' selected' : ''}${item.enabled === false ? ' paused' : ''}${lane.collapsed ? ' collapsed' : ''}${lane.hasCustomPosition ? ' custom-pos' : ''}`}
                      style={{ left: lane.x, top: lane.y, width: lane.width, height: lane.height }}
                      aria-label={item.title}
                    >
                      <header className="scenario-swimlane-header" onPointerDown={startLaneDrag(lane)}>
                        <div className="scenario-swimlane-header-sticky">
                          <span className="scenario-swimlane-grip" title={zh ? '拖动标题栏可自由移动泳道位置' : 'Drag header to reposition swimlane freely'}>
                            <GripVertical size={13} />
                          </span>
                          <button
                            type="button"
                            className="scenario-swimlane-collapse"
                            title={lane.collapsed ? (zh ? '展开泳道' : 'Expand swimlane') : (zh ? '折叠泳道' : 'Collapse swimlane')}
                            onClick={() => toggleLaneCollapsed(item.id)}
                          >
                            {lane.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                          </button>

                          {isEditingThisTitle ? (
                            <input
                              className="scenario-flow-inline-input"
                              autoFocus
                              value={editingTitle.value}
                              onChange={(event) => setEditingTitle({ scenarioId: item.id, value: event.target.value })}
                              onBlur={() => {
                                if (editingTitle.value.trim()) onRenameScenario(item.id, editingTitle.value.trim())
                                setEditingTitle(null)
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  if (editingTitle.value.trim()) onRenameScenario(item.id, editingTitle.value.trim())
                                  setEditingTitle(null)
                                }
                                if (event.key === 'Escape') setEditingTitle(null)
                              }}
                            />
                          ) : (
                            <strong
                              className="scenario-swimlane-title"
                              title={zh ? '双击改名 · 拖动移动泳道' : 'Double-click to rename · drag to move'}
                              onDoubleClick={(event) => {
                                event.stopPropagation()
                                setEditingTitle({ scenarioId: item.id, value: item.title })
                              }}
                            >
                              {item.title}
                            </strong>
                          )}

                          <span className={`scenario-flow-count-badge status-${status.tone}`}>{status.label}</span>
                          <span className="scenario-swimlane-meta">{zh ? `${item.graph.nodes.length} 节点` : `${item.graph.nodes.length}`}</span>
                          {traces && <TraceJump compact zh={zh} currentIds={traces.get(item.id)?.currentIds ?? []}
                            selectedId={selected ? selectedNodeId : ''} locate={(id) => locateCurrent(item.id, id)} />}
                          {laneIssues.length > 0 && (
                            <span className={`scenario-flow-count-badge ${laneErrors ? 'error' : 'warning'}`}>
                              {laneErrors ? (zh ? `${laneErrors} 错` : `${laneErrors}E`) : ''}
                              {laneErrors && laneWarnings ? '·' : ''}
                              {laneWarnings ? (zh ? `${laneWarnings} 警` : `${laneWarnings}W`) : ''}
                            </span>
                          )}
                          {item.outcomeId && (
                            <span className="scenario-flow-lane-outcome">
                              {item.outcomeLocked ? '🔒 ' : ''}{item.outcomeId}
                            </span>
                          )}
                          {lane.collapsed && !traces && <small className="scenario-swimlane-where">{locationText}</small>}

                          <div className="scenario-swimlane-actions" onPointerDown={(event) => event.stopPropagation()}>
                            {lane.hasCustomPosition && (
                              <button
                                type="button"
                                className="scenario-swimlane-snap"
                                title={zh ? '恢复默认纵向堆叠位置' : 'Snap back into vertical stack'}
                                onClick={() => onMoveScenarioLane(item.id, undefined)}
                              >
                                <Layers size={12} />{zh ? '归位' : 'Stack'}
                              </button>
                            )}
                            {!lane.collapsed && (
                              <>
                                <button
                                  type="button"
                                  disabled={item.graph.nodes.length === 0}
                                  title={zh ? '自动整理本条剧情线节点' : 'Auto-layout this storyline'}
                                  onClick={() => onChangeScenarioGraph(item.id, moveGraphNodes(item.graph, layoutScenarioGraph(item.graph, crossAnchorsForLine(allCrossLinks, item.id))))}
                                >
                                  <LayoutGrid size={12} />
                                </button>
                                <button
                                  type="button"
                                  title={zh ? '在此泳道添加章节分组框' : 'Add chapter group'}
                                  onClick={() => addGroupToLane(item.id)}
                                >
                                  <FolderPlus size={12} />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title={item.enabled === false ? (zh ? '启用剧情线' : 'Enable storyline') : (zh ? '暂停剧情线' : 'Pause storyline')}
                              onClick={() => onToggleScenarioEnabled(item.id)}
                            >
                              {item.enabled === false ? <Play size={12} /> : <Pause size={12} />}
                            </button>
                            <button
                              type="button"
                              className={confirmingRestart ? 'confirming' : ''}
                              title={confirmingRestart ? (zh ? '再次点击确认重开（进度清零）' : 'Click again to reset progress') : (zh ? '从头重开' : 'Restart')}
                              onClick={() => {
                                if (!confirmingRestart && item.graphState && !item.graphState.ended) {
                                  setConfirmRestartId(item.id)
                                  setConfirmDeleteId(null)
                                  return
                                }
                                setConfirmRestartId(null)
                                onRestartScenario(item.id)
                              }}
                            >
                              <RotateCcw size={12} />{confirmingRestart ? (zh ? '确认' : 'OK') : null}
                            </button>
                            <button
                              type="button"
                              title={zh ? '复制剧情线' : 'Duplicate storyline'}
                              onClick={() => onDuplicateScenario(item.id)}
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              title={zh ? '剧情线设置（名称、区域、战役组、校验）' : 'Storyline settings'}
                              onClick={() => onSelectScenario(item.id, true)}
                            >
                              <Settings2 size={12} />
                            </button>
                            <button
                              type="button"
                              className={`danger${confirmingDelete ? ' confirming' : ''}`}
                              title={confirmingDelete ? (zh ? '再次点击确认删除' : 'Click again to delete') : (zh ? '删除剧情线' : 'Delete storyline')}
                              onClick={() => {
                                if (!confirmingDelete) {
                                  setConfirmDeleteId(item.id)
                                  setConfirmRestartId(null)
                                  return
                                }
                                setConfirmDeleteId(null)
                                onDeleteScenario(item.id)
                              }}
                            >
                              <Trash2 size={12} />{confirmingDelete ? (zh ? '确认删' : 'Sure?') : null}
                            </button>
                          </div>
                        </div>
                      </header>

                      {!lane.collapsed && item.graph.nodes.length === 0 && (
                        <div className="scenario-swimlane-empty">
                          {zh ? '从左侧拖入「开始」节点，或双击此处添加节点' : 'Drag a Start node here, or double-click to add a node'}
                        </div>
                      )}
                    </section>
                  )
                })}

                {layout.lanes.map((lane) => lane.collapsed ? null : lane.groups.map((group) => {
                  const isEditingThisGroup = editingGroup?.scenarioId === lane.scenario.id && editingGroup.groupId === group.id
                  return (
                    <div
                      key={`${lane.scenario.id}:${group.id}`}
                      className={`scenario-flow-group color-${group.color}`}
                      style={{
                        left: lane.bodyOriginX + group.x,
                        top: lane.bodyOriginY + group.y,
                        width: group.width,
                        height: group.height,
                      }}
                    >
                      <div className="scenario-flow-group-header" onPointerDown={startGroupDrag(lane, group)}>
                        {isEditingThisGroup ? (
                          <input
                            className="scenario-flow-inline-input"
                            autoFocus
                            value={editingGroup.value}
                            onChange={(event) => setEditingGroup({ scenarioId: lane.scenario.id, groupId: group.id, value: event.target.value })}
                            onBlur={() => {
                              if (editingGroup.value.trim()) {
                                onUpdateScenarioGroups(
                                  lane.scenario.id,
                                  lane.groups.map((item) => item.id === group.id ? { ...item, title: editingGroup.value.trim() } : item),
                                )
                              }
                              setEditingGroup(null)
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
                              if (event.key === 'Escape') setEditingGroup(null)
                            }}
                          />
                        ) : (
                          <strong
                            onDoubleClick={(event) => {
                              event.stopPropagation()
                              setEditingGroup({ scenarioId: lane.scenario.id, groupId: group.id, value: group.title })
                            }}
                          >
                            {group.title}
                          </strong>
                        )}
                        <div className="scenario-flow-group-tools">
                          <button
                            type="button"
                            className={`scenario-flow-color-dot color-${group.color}`}
                            title={zh ? '切换颜色' : 'Cycle color'}
                            onClick={() => onUpdateScenarioGroups(
                              lane.scenario.id,
                              lane.groups.map((item) => item.id === group.id ? { ...item, color: GROUP_COLORS[(GROUP_COLORS.indexOf(item.color) + 1) % GROUP_COLORS.length] } : item),
                            )}
                          />
                          <button
                            type="button"
                            title={zh ? '删除分组框' : 'Delete group'}
                            onClick={() => onUpdateScenarioGroups(lane.scenario.id, lane.groups.filter((item) => item.id !== group.id))}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                      <div className="scenario-flow-group-resize" aria-hidden="true" onPointerDown={startGroupResize(lane, group)} />
                    </div>
                  )
                }))}

                <svg width={layout.bounds.width} height={layout.bounds.height} aria-hidden="true">
                  <defs>
                    <marker id="scenario-graph-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" /></marker>
                    <marker id="scenario-xlink-arrow-clue" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#d97706" /></marker>
                    <marker id="scenario-xlink-arrow-stage" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#0284c7" /></marker>
                    <marker id="scenario-xlink-arrow-outcome" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#9333ea" /></marker>
                    <marker id="scenario-xlink-arrow-control" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="#dc2626" /></marker>
                  </defs>

                  {renderedEdges.map(({ scenarioId, edge, d, className }) => {
                    const isSelected = selectedEdge?.scenarioId === scenarioId && selectedEdge.edgeId === edge.id
                    return (
                      <g key={`${scenarioId}:${edge.id}`} data-trace-target={traces?.get(scenarioId)?.byId.get(edge.to)} className={`scenario-graph-edge ${className}${isSelected ? ' selected' : ''}`}>
                        <path
                          className="hit"
                          d={d}
                          onPointerDown={(event) => {
                            event.stopPropagation()
                            onSelectScenario(scenarioId)
                            setSelectedEdge(isSelected ? null : { scenarioId, edgeId: edge.id })
                            setCreateMenu(null)
                          }}
                        />
                        <path className="line" d={d} markerEnd="url(#scenario-graph-arrow)" />
                      </g>
                    )
                  })}

                  {renderedCrossLinks.map(({ link, d }) => (
                    <g key={link.id} className={`scenario-xlink kind-${link.kind}`}>
                      <path className="line" d={d} markerEnd={`url(#scenario-xlink-arrow-${link.kind})`} />
                    </g>
                  ))}

                  {connecting && (
                    <path
                      className={`scenario-graph-connecting${connecting.crossRefused ? ' refused' : ''}`}
                      d={edgePath(connecting.start, connecting.current, Math.max(connecting.start.y, connecting.current.y) + 40).d}
                    />
                  )}
                </svg>

                {!isOverview && renderedCrossLinks.map(({ link, mid }) => (
                  <span
                    key={`${link.id}-pill`}
                    className={`scenario-xlink-pill kind-${link.kind}`}
                    style={{ left: mid.x, top: mid.y }}
                  >
                    {link.label}
                  </span>
                ))}

                {connecting?.crossRefused && (
                  <div className="scenario-xlink-refuse-toast" style={{ left: connecting.current.x + 14, top: connecting.current.y - 18 }}>
                    {zh ? '不能直接跨剧情线连线；请使用线索或节点进度条件联动' : 'Cannot wire across storylines directly — link via clues or stage-status conditions'}
                  </div>
                )}

                {selectedEdgeView && (
                  <div className="scenario-graph-edge-pill" style={{ left: selectedEdgeView.mid.x, top: selectedEdgeView.mid.y }}>
                    <span>{selectedEdgeView.fromLabel} → {selectedEdgeView.toLabel}</span>
                    <button
                      type="button"
                      title={zh ? '断开此连线' : 'Disconnect'}
                      onClick={() => {
                        const target = scenarios.find((item) => item.id === selectedEdgeView.scenarioId)
                        if (target) onChangeScenarioGraph(target.id, disconnectGraphEdge(target.graph, selectedEdgeView.edge.id))
                        setSelectedEdge(null)
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}

                {layout.lanes.map((lane) => {
                  if (lane.collapsed) return null
                  const item = lane.scenario
                  const runCounts = item.graphState?.nodeRunCounts ?? {}
                  return item.graph.nodes.map((node) => {
                    const key = `${item.id}::${node.id}`
                    const isDropTarget = connecting?.hover?.scenarioId === item.id && connecting.hover.nodeId === node.id
                    const canDrop = connecting
                      ? connecting.scenarioId === item.id && canConnectGraph(item.graph, connecting.from, node.id)
                      : false
                    return (
                      <GraphNodeCard
                        key={key}
                        scenarioId={item.id}
                        node={node}
                        position={lane.globalPositions[node.id]}
                        texts={graphNodeRowTexts(node, textContext)}
                        zh={zh}
                        overview={isOverview}
                        selected={item.id === activeScenario?.id && node.id === selectedNodeId}
                        dropTarget={isDropTarget}
                        canDrop={canDrop}
                        issues={issuesByNodeKey.get(key) ?? []}
                        tokens={tokensByNodeKey.get(key) ?? []}
                        runCount={runCounts[node.id] ?? 0}
                        traceState={traces?.get(item.id)?.byId.get(node.id)}
                        crossLinkCount={crossLinkCountByNodeKey.get(key) ?? 0}
                        elapsedSeconds={elapsedSeconds}
                        connectedPorts={new Set(item.graph.edges.filter((edge) => edge.from.nodeId === node.id).map((edge) => edge.from.port))}
                        onPointerDown={startNodeDrag(lane, node.id)}
                        onStartConnect={(port) => startConnect(lane, { nodeId: node.id, port })}
                      />
                    )
                  })
                })}

                {createMenu && (() => {
                  const target = scenarios.find((item) => item.id === createMenu.scenarioId)
                  const laneHasStart = Boolean(target?.graph.nodes.some((node) => node.kind === 'start'))
                  return (
                    <div className="scenario-graph-create-menu" style={{ left: createMenu.globalAt.x, top: createMenu.globalAt.y }} onPointerDown={(event) => event.stopPropagation()}>
                      <strong>{createMenu.from ? (zh ? '接什么节点？' : 'Connect to…') : (zh ? `新建节点 · ${target?.title ?? ''}` : `New node · ${target?.title ?? ''}`)}</strong>
                      {graphNodeKinds.filter((kind) => kind !== 'start' || (!createMenu.from && !laneHasStart)).map((kind) => (
                        <button type="button" key={kind} className={`kind-${kind}`} onClick={() => createNodeInLane(createMenu.scenarioId, kind, createMenu.localAt, createMenu.from)}>
                          <i aria-hidden="true" />{graphNodeKindLabel(kind, zh)}
                        </button>
                      ))}
                      <button type="button" className="cancel" onClick={() => setCreateMenu(null)}>{zh ? '取消' : 'Cancel'}</button>
                    </div>
                  )
                })()}
            </div>
          </div>

          {scenarios.length > 0 && (
            <div className="scenario-floating-controls" role="group" aria-label={zh ? '画布视图控制' : 'Canvas view controls'}>
              <button type="button" title={zh ? '缩小' : 'Zoom out'} disabled={zoom <= 0.35} onClick={() => setZoom((value) => Math.max(0.35, Number((value - 0.1).toFixed(2))))}><Minus size={13} /></button>
              <button type="button" className="scenario-flow-zoom" title={zh ? '重置为 100%' : 'Reset to 100%'} onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
              <button type="button" title={zh ? '放大' : 'Zoom in'} disabled={zoom >= 1.6} onClick={() => setZoom((value) => Math.min(1.6, Number((value + 0.1).toFixed(2))))}><Plus size={13} /></button>
              <span className="scenario-flow-divider" aria-hidden="true" />
              <button type="button" title={zh ? '适配整个画布' : 'Fit all swimlanes'} onClick={fitCanvas}><Maximize2 size={13} />{zh ? '适配' : 'Fit'}</button>
              {activeScenario && (
                <button type="button" title={zh ? '定位到当前选中的泳道' : 'Focus active swimlane'} onClick={() => scrollToLaneOrNode(activeScenario.id, selectedNodeId || undefined)}>
                  <Crosshair size={13} />{zh ? '定位' : 'Focus'}
                </button>
              )}
              {isOverview && <span className="scenario-overview-chip">{zh ? '概览态' : 'Overview'}</span>}
            </div>
          )}

          {(selectedNodeObj || selectedEdgeView) && (
            <div className="scenario-selection-pill" role="group" aria-label={zh ? '当前选中操作' : 'Selection actions'}>
              <span className="scenario-selection-name">
                {selectedNodeObj
                  ? (selectedNodeObj.title || graphNodeKindLabel(selectedNodeObj.kind, zh))
                  : `${selectedEdgeView?.fromLabel} → ${selectedEdgeView?.toLabel}`}
              </span>
              {selectedNodeObj && activeScenario && onPlaytestNode && (
                <button type="button" onClick={() => onPlaytestNode(activeScenario, selectedNodeObj.id)}><Play size={12} />{zh ? '从此试演' : 'Playtest'}</button>
              )}
              {selectedNodeObj && (
                <button type="button" onClick={duplicateSelection}><Copy size={12} />{zh ? '复制' : 'Duplicate'}</button>
              )}
              <button type="button" className="danger" onClick={deleteSelection}>
                <Trash2 size={12} />{selectedEdgeView ? (zh ? '断开连线' : 'Disconnect') : (zh ? '删除' : 'Delete')}
              </button>
            </div>
          )}
        </div>
      </div>

      {paletteGhost && (
        <div className={`scenario-graph-palette-ghost kind-${paletteGhost.kind}`} style={{ left: paletteGhost.clientX + 8, top: paletteGhost.clientY + 8 }}>
          {graphNodeKindLabel(paletteGhost.kind, zh)}
        </div>
      )}
    </section>
  )
}

const GraphNodeCard = ({
  scenarioId,
  node,
  position,
  texts,
  zh,
  overview,
  selected,
  dropTarget,
  canDrop,
  issues,
  tokens,
  runCount,
  traceState,
  crossLinkCount,
  elapsedSeconds,
  connectedPorts,
  onPointerDown,
  onStartConnect,
}: {
  scenarioId: string
  node: WorldScenarioGraphNode
  position: CanvasPoint
  texts: string[]
  zh: boolean
  overview: boolean
  selected: boolean
  dropTarget: boolean
  canDrop: boolean
  issues: WorldScenarioValidationIssue[]
  tokens: NonNullable<WorldScenarioRuntime['graphState']>['tokens']
  runCount: number
  traceState?: ScenarioTraceStatus
  crossLinkCount: number
  elapsedSeconds?: number
  connectedPorts: Set<string>
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  onStartConnect: (port: string) => (event: ReactPointerEvent<HTMLButtonElement>) => void
}) => {
  const size = graphNodeGeometry(node)
  const showToken = tokens.length > 0 && (!traceState || traceState === 'active' || traceState === 'waiting')
  const hasError = issues.some((issue) => issue.severity === 'error')
  const classes = [
    'scenario-graph-node',
    `kind-${node.kind}`,
    overview ? 'overview' : '',
    selected ? 'selected' : '',
    showToken ? 'has-token' : '',
    dropTarget ? (canDrop ? 'drop-target' : 'drop-refused') : '',
    issues.length ? (hasError ? 'has-errors' : 'has-warnings') : '',
  ].filter(Boolean).join(' ')
  return (
    <div
      className={classes}
      id={`scenario-graph-node-${scenarioId}-${node.id}`}
      data-scenario-id={scenarioId}
      data-node-id={node.id}
      data-trace-state={traceState}
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
      onPointerDown={onPointerDown}
    >
      {node.kind !== 'start' && <span className={`scenario-graph-input${dropTarget && canDrop ? ' active' : ''}`} style={{ top: size.inputY }} />}
      <header>
        <b>{graphNodeKindLabel(node.kind, zh)}</b>
        <strong title={node.title ?? node.id}>{node.title ?? ''}</strong>
        {traceState && <TraceMark status={traceState} zh={zh} />}
        {crossLinkCount > 0 && (
          <em className="xlink" title={zh ? `${crossLinkCount} 条跨剧情线依赖` : `${crossLinkCount} cross-storyline link(s)`}>↗{crossLinkCount}</em>
        )}
        {runCount > 0 && <em title={zh ? '通过次数' : 'Times passed'}>×{runCount}</em>}
        {issues.length > 0 && <em className={hasError ? 'error' : 'warning'} title={issues.map((issue) => issue.code).join(', ')}>!{issues.length}</em>}
      </header>
      {showToken && (
        <span className="scenario-graph-token" title={tokens.map((token) => graphTokenStatusText(token, zh, elapsedSeconds)).join('\n')}>
          {graphTokenStatusText(tokens[0], zh, elapsedSeconds)}{tokens.length > 1 ? ` ×${tokens.length}` : ''}
        </span>
      )}
      {overview ? (
        <div className="scenario-graph-overview-body" title={texts.join(' · ')}>
          <strong>{node.title || texts[0] || graphNodeKindLabel(node.kind, zh)}</strong>
        </div>
      ) : (
        size.rows.map((row, index) => (
          <div
            key={row.port ?? `row-${index}`}
            className={`scenario-graph-row${row.port ? ' has-port' : ''}${row.port && altPorts.has(row.port) ? ' alt' : ''}`}
            style={{ top: row.y - graphNodeRowHeight / 2, height: graphNodeRowHeight }}
            title={texts[index]}
          >
            <span>{texts[index]}</span>
            {row.port && (
              <button
                type="button"
                className={`scenario-graph-port${altPorts.has(row.port) ? ' alt' : ''}${connectedPorts.has(row.port) ? ' connected' : ''}`}
                aria-label={zh ? `从「${texts[index]}」拖出连线` : `Drag a connection from "${texts[index]}"`}
                title={zh ? '拖到节点上连接，拖到空白处新建' : 'Drag onto a node to connect, onto empty space to create'}
                onPointerDown={onStartConnect(row.port)}
              />
            )}
          </div>
        ))
      )}
    </div>
  )
}
