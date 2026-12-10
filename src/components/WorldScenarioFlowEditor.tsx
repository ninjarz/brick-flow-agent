import { BookOpen, Bot, CheckCircle2, Circle, Copy, FolderPlus, GitBranch, LayoutGrid, LockKeyhole, Maximize2, Minus, PanelRightClose, PanelRightOpen, Pause, Play, Plus, RotateCcw, Trash2, Unlink, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { WorldScenarioGroup, WorldScenarioGroupColor, WorldScenarioRuntime } from '../types/world'
import type { WorldScenarioValidationIssue } from '../lib/worldScenarioValidation'
import { getWorldScenarioDefaultNextStageId } from '../lib/worldScenarioAuthoring'
import { getWorldScenarioRuntimeStatus } from '../lib/worldScenarioScheduler'

type Props = {
  scenarios: WorldScenarioRuntime[]
  selectedScenarioId: string
  selectedStageId: string
  issuesByScenarioId: Record<string, WorldScenarioValidationIssue[]>
  locale: 'zh-CN' | 'en-US'
  inspectorOpen: boolean
  canContinueStory: boolean
  onToggleInspector: () => void
  onContinueStory: () => void
  onSelectScenario: (scenarioId: string) => void
  onSelectStage: (scenarioId: string, stageId: string) => void
  onAddScenario: () => void
  onRenameScenario: (scenarioId: string, title: string) => void
  onToggleScenarioEnabled: (scenarioId: string) => void
  onRestartScenario: (scenarioId: string) => void
  onDuplicateScenario: (scenarioId: string) => void
  onDeleteScenario: (scenarioId: string) => void
  onAddStage: (scenarioId: string, position?: { x: number; y: number }) => void
  onDuplicateStage: (scenarioId: string, stageId: string) => void
  onDeleteStage: (scenarioId: string, stageId: string) => void
  onPlaytestStage?: (scenarioId: string, stageId: string) => void
  onUpdateStagePositions: (scenarioId: string, positions: Record<string, { x: number; y: number }>) => void
  onRenameStage: (scenarioId: string, stageId: string, title: string) => void
  onConnectTransition: (scenarioId: string, sourceStageId: string, targetStageId: string | null, branchId?: string) => void
  onCreateConnectedStage: (scenarioId: string, sourceStageId: string, position: { x: number; y: number }, branchId?: string) => void
  onAddBranch: (scenarioId: string, stageId: string) => void
  onUpdateGroups: (scenarioId: string, groups: WorldScenarioGroup[]) => void
}

const NODE_WIDTH = 212
const NODE_BASE_HEIGHT = 114
const NODE_GAP_X = 84
const NODE_GAP_Y = 44
const LANE_PADDING_X = 28
const LANE_PADDING_TOP = 20
const LANE_PADDING_BOTTOM = 36
const LANE_HEADER_HEIGHT = 48
const LANE_OUTER_X = 24
const LANE_GAP_Y = 22
const CANVAS_TOP_PAD = 20
const GRID_SNAP = 10

const GROUP_COLORS: readonly WorldScenarioGroupColor[] = ['amber', 'blue', 'green', 'purple']

const snapToGrid = (value: number) => Math.round(value / GRID_SNAP) * GRID_SNAP

const getNodeHeight = (branchCount: number) => Math.max(NODE_BASE_HEIGHT, 96 + Math.max(0, branchCount) * 20)

const triggerLabel = (type: string, zh: boolean) => ({
  interaction: zh ? '交谈完成' : 'Conversation',
  'command-complete': zh ? '命令完成' : 'Command done',
  'command-issued': zh ? '命令下达' : 'Command issued',
  defeated: zh ? '单位被击败' : 'Defeated',
}[type] ?? type)

const computeScenarioAutoLayout = (scenario: WorldScenarioRuntime): Record<string, { x: number; y: number }> => {
  const stageIndexById = new Map(scenario.stages.map((stage, index) => [stage.id, index]))
  const depthById = new Map<string, number>()
  if (scenario.stages[0]) {
    depthById.set(scenario.stages[0].id, 0)
    const queue: string[] = [scenario.stages[0].id]
    while (queue.length > 0) {
      const currentId = queue.shift()!
      const currentIndex = stageIndexById.get(currentId)
      if (currentIndex === undefined) continue
      const currentStage = scenario.stages[currentIndex]
      const currentDepth = depthById.get(currentId) ?? 0
      const targets = [
        getWorldScenarioDefaultNextStageId(scenario, currentIndex),
        ...(currentStage.branches ?? []).map((branch) => branch.nextStageId),
      ].filter((id): id is string => Boolean(id && stageIndexById.has(id)))
      for (const targetId of targets) {
        if (!depthById.has(targetId)) {
          depthById.set(targetId, currentDepth + 1)
          queue.push(targetId)
        }
      }
    }
  }
  const columns = new Map<number, string[]>()
  scenario.stages.forEach((stage, index) => {
    const col = depthById.get(stage.id) ?? index
    const bucket = columns.get(col) ?? []
    bucket.push(stage.id)
    columns.set(col, bucket)
  })
  const positions: Record<string, { x: number; y: number }> = {}
  for (const [col, ids] of columns.entries()) {
    let cursorY = LANE_PADDING_TOP
    for (const id of ids) {
      const stage = scenario.stages[stageIndexById.get(id)!]
      positions[id] = {
        x: snapToGrid(LANE_PADDING_X + col * (NODE_WIDTH + NODE_GAP_X)),
        y: snapToGrid(cursorY),
      }
      cursorY += getNodeHeight(stage.branches?.length ?? 0) + NODE_GAP_Y
    }
  }
  return positions
}

const getPortOffsetY = (branchCount: number, branchIndex: number) => {
  const height = getNodeHeight(branchCount)
  if (branchIndex < 0) return Math.min(44, Math.round(height * 0.38))
  const startY = Math.max(66, Math.round(height * 0.56))
  return Math.min(height - 14, startY + branchIndex * 20)
}

type LaneLayout = {
  scenario: WorldScenarioRuntime
  laneIndex: number
  color: WorldScenarioGroupColor
  top: number
  width: number
  height: number
  bodyTop: number
  localPositions: Record<string, { x: number; y: number }>
  groups: WorldScenarioGroup[]
  edges: Array<{
    id: string
    sourceStageId: string
    targetId?: string
    label: string
    kind: 'default' | 'branch'
    branchId?: string
    branchIndex: number
  }>
}

export const WorldScenarioFlowEditor = ({
  scenarios,
  selectedScenarioId,
  selectedStageId,
  issuesByScenarioId,
  locale,
  inspectorOpen,
  canContinueStory,
  onToggleInspector,
  onContinueStory,
  onSelectScenario,
  onSelectStage,
  onAddScenario,
  onRenameScenario,
  onToggleScenarioEnabled,
  onRestartScenario,
  onDuplicateScenario,
  onDeleteScenario,
  onAddStage,
  onDuplicateStage,
  onDeleteStage,
  onPlaytestStage,
  onUpdateStagePositions,
  onRenameStage,
  onConnectTransition,
  onCreateConnectedStage,
  onAddBranch,
  onUpdateGroups,
}: Props) => {
  const zh = locale === 'zh-CN'
  const [zoom, setZoom] = useState(0.9)
  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string | null>(null)
  const [editingStageKey, setEditingStageKey] = useState<string | null>(null)
  const [editingTitleDraft, setEditingTitleDraft] = useState('')
  const [editingScenarioId, setEditingScenarioId] = useState<string | null>(null)
  const [editingScenarioTitle, setEditingScenarioTitle] = useState('')
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null)
  const [editingGroupTitle, setEditingGroupTitle] = useState('')
  const [confirmDeleteScenarioId, setConfirmDeleteScenarioId] = useState('')
  const [draftPositions, setDraftPositions] = useState<{ scenarioId: string; positions: Record<string, { x: number; y: number }> } | null>(null)
  const [draftGroups, setDraftGroups] = useState<{ scenarioId: string; groups: WorldScenarioGroup[] } | null>(null)
  const [connecting, setConnecting] = useState<{
    scenarioId: string
    sourceStageId: string
    branchId?: string
    startX: number
    startY: number
    currentX: number
    currentY: number
    hoveredTargetId?: string
  } | null>(null)

  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  const lanes = useMemo<LaneLayout[]>(() => {
    let cursorY = CANVAS_TOP_PAD
    const computed: LaneLayout[] = []
    let maxLaneWidth = 820

    const prelim = scenarios.map((scenario, laneIndex) => {
      const autoPos = computeScenarioAutoLayout(scenario)
      const localPositions: Record<string, { x: number; y: number }> = {}
      for (const stage of scenario.stages) {
        const draftPos = draftPositions?.scenarioId === scenario.id ? draftPositions.positions[stage.id] : undefined
        localPositions[stage.id] = draftPos ?? stage.position ?? autoPos[stage.id] ?? { x: LANE_PADDING_X, y: LANE_PADDING_TOP }
      }
      const groups = draftGroups?.scenarioId === scenario.id ? draftGroups.groups : (scenario.groups ?? [])
      const edges = scenario.stages.flatMap((stage, stageIndex) => {
        const list: LaneLayout['edges'] = []
        const defaultNextId = getWorldScenarioDefaultNextStageId(scenario, stageIndex)
        if (defaultNextId) {
          list.push({
            id: `${stage.id}:default:${defaultNextId}`,
            sourceStageId: stage.id,
            targetId: defaultNextId,
            label: zh ? '主线' : 'Next',
            kind: 'default',
            branchIndex: -1,
          })
        }
        ;(stage.branches ?? []).forEach((branch, branchIndex) => {
          list.push({
            id: `${stage.id}:branch:${branch.id}`,
            sourceStageId: stage.id,
            targetId: branch.nextStageId,
            label: branch.title || (zh ? `分支 ${branchIndex + 1}` : `Branch ${branchIndex + 1}`),
            kind: 'branch',
            branchId: branch.id,
            branchIndex,
          })
        })
        return list
      })

      let contentMaxX = 760
      let contentMaxY = 176
      for (const stage of scenario.stages) {
        const pos = localPositions[stage.id]
        const branchCount = stage.branches?.length ?? 0
        const h = getNodeHeight(branchCount)
        const terminalCount = (stage.branches ?? []).filter((branch) => !branch.nextStageId).length
        contentMaxX = Math.max(contentMaxX, pos.x + NODE_WIDTH + 60)
        contentMaxY = Math.max(contentMaxY, pos.y + h + LANE_PADDING_BOTTOM + terminalCount * 34)
      }
      for (const group of groups) {
        contentMaxX = Math.max(contentMaxX, group.x + group.width + 36)
        contentMaxY = Math.max(contentMaxY, group.y + group.height + 28)
      }
      maxLaneWidth = Math.max(maxLaneWidth, contentMaxX)
      return { scenario, laneIndex, localPositions, groups, edges, contentHeight: Math.ceil(contentMaxY) }
    })

    for (const item of prelim) {
      const height = LANE_HEADER_HEIGHT + item.contentHeight
      computed.push({
        scenario: item.scenario,
        laneIndex: item.laneIndex,
        color: GROUP_COLORS[item.laneIndex % GROUP_COLORS.length],
        top: cursorY,
        width: Math.ceil(maxLaneWidth),
        height,
        bodyTop: cursorY + LANE_HEADER_HEIGHT,
        localPositions: item.localPositions,
        groups: item.groups,
        edges: item.edges,
      })
      cursorY += height + LANE_GAP_Y
    }
    return computed
  }, [draftGroups, draftPositions, scenarios, zh])

  const laneById = useMemo(() => new Map(lanes.map((lane) => [lane.scenario.id, lane])), [lanes])

  const canvasBounds = useMemo(() => {
    let width = 880
    let height = 380
    for (const lane of lanes) {
      width = Math.max(width, LANE_OUTER_X * 2 + lane.width)
      height = Math.max(height, lane.top + lane.height + 36)
    }
    if (connecting) {
      width = Math.max(width, connecting.currentX + 120)
      height = Math.max(height, connecting.currentY + 120)
    }
    return { width: Math.ceil(width), height: Math.ceil(height) }
  }, [connecting, lanes])

  const clientToCanvas = useCallback((clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return { x: LANE_OUTER_X, y: CANVAS_TOP_PAD }
    return {
      x: (clientX - rect.left) / zoom,
      y: (clientY - rect.top) / zoom,
    }
  }, [zoom])

  // Ctrl/Cmd + Wheel zoom
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom((current) => Math.max(0.45, Math.min(1.5, Number((current - Math.sign(event.deltaY) * 0.08).toFixed(2)))))
    }
    viewport.addEventListener('wheel', handleWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', handleWheel)
  }, [])

  const startNodeDrag = (scenarioId: string, stageId: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('button, input, .scenario-flow-port')) return
    event.stopPropagation()
    onSelectStage(scenarioId, stageId)
    setSelectedEdgeKey(null)
    const lane = laneById.get(scenarioId)
    if (!lane) return
    const startClientX = event.clientX
    const startClientY = event.clientY
    const origin = lane.localPositions[stageId]
    let moved = false
    let latestPos = origin

    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startClientX) / zoom
      const dy = (moveEvent.clientY - startClientY) / zoom
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      latestPos = {
        x: Math.max(16, snapToGrid(origin.x + dx)),
        y: Math.max(12, snapToGrid(origin.y + dy)),
      }
      setDraftPositions({ scenarioId, positions: { ...lane.localPositions, [stageId]: latestPos } })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDraftPositions(null)
      if (moved) {
        onUpdateStagePositions(scenarioId, { [stageId]: latestPos })
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const startPortConnect = (scenarioId: string, sourceStageId: string, branchId: string | undefined, portX: number, portY: number) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    setSelectedEdgeKey(null)
    const lane = laneById.get(scenarioId)
    if (!lane) return
    let latestHoveredId: string | undefined
    let latestPoint = { x: portX, y: portY }
    setConnecting({
      scenarioId,
      sourceStageId,
      branchId,
      startX: portX,
      startY: portY,
      currentX: portX,
      currentY: portY,
    })

    const hitTestNode = (x: number, y: number): string | undefined => {
      for (const stage of lane.scenario.stages) {
        if (stage.id === sourceStageId) continue
        const pos = lane.localPositions[stage.id]
        const gx = LANE_OUTER_X + pos.x
        const gy = lane.bodyTop + pos.y
        const h = getNodeHeight(stage.branches?.length ?? 0)
        if (x >= gx - 14 && x <= gx + NODE_WIDTH + 6 && y >= gy - 6 && y <= gy + h + 6) {
          return stage.id
        }
      }
      return undefined
    }

    const onMove = (moveEvent: PointerEvent) => {
      const point = clientToCanvas(moveEvent.clientX, moveEvent.clientY)
      latestPoint = point
      latestHoveredId = hitTestNode(point.x, point.y)
      setConnecting({
        scenarioId,
        sourceStageId,
        branchId,
        startX: portX,
        startY: portY,
        currentX: point.x,
        currentY: point.y,
        hoveredTargetId: latestHoveredId,
      })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setConnecting(null)
      if (latestHoveredId) {
        onConnectTransition(scenarioId, sourceStageId, latestHoveredId, branchId)
      } else if (Math.hypot(latestPoint.x - portX, latestPoint.y - portY) > 36) {
        onCreateConnectedStage(
          scenarioId,
          sourceStageId,
          {
            x: Math.max(16, snapToGrid(latestPoint.x - LANE_OUTER_X - NODE_WIDTH / 2)),
            y: Math.max(12, snapToGrid(latestPoint.y - lane.bodyTop - 44)),
          },
          branchId,
        )
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const startCanvasPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('.scenario-flow-node, .scenario-flow-group, .scenario-flow-edge-pill, .scenario-flow-terminal, .scenario-flow-lane-header, button, input')) return
    setSelectedEdgeKey(null)
    const viewport = viewportRef.current
    if (!viewport) return
    const startX = event.clientX
    const startY = event.clientY
    const startLeft = viewport.scrollLeft
    const startTop = viewport.scrollTop
    const onMove = (moveEvent: PointerEvent) => {
      viewport.scrollLeft = startLeft - (moveEvent.clientX - startX)
      viewport.scrollTop = startTop - (moveEvent.clientY - startY)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const startGroupDrag = (scenarioId: string, group: WorldScenarioGroup) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('button, input')) return
    event.stopPropagation()
    const lane = laneById.get(scenarioId)
    if (!lane) return
    const startClientX = event.clientX
    const startClientY = event.clientY
    const containedStageIds = lane.scenario.stages
      .filter((stage) => {
        const pos = lane.localPositions[stage.id]
        const cx = pos.x + NODE_WIDTH / 2
        const cy = pos.y + 40
        return cx >= group.x && cx <= group.x + group.width && cy >= group.y && cy <= group.y + group.height
      })
      .map((stage) => stage.id)

    let latestGroups = lane.groups
    let latestPositions: Record<string, { x: number; y: number }> | null = null
    let moved = false

    const onMove = (moveEvent: PointerEvent) => {
      const dx = snapToGrid((moveEvent.clientX - startClientX) / zoom)
      const dy = snapToGrid((moveEvent.clientY - startClientY) / zoom)
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return
      moved = true
      const nextX = Math.max(10, group.x + dx)
      const nextY = Math.max(8, group.y + dy)
      const actualDx = nextX - group.x
      const actualDy = nextY - group.y
      latestGroups = lane.groups.map((item) => item.id === group.id ? { ...item, x: nextX, y: nextY } : item)
      setDraftGroups({ scenarioId, groups: latestGroups })
      if (containedStageIds.length > 0) {
        const nextPos = { ...lane.localPositions }
        for (const id of containedStageIds) {
          nextPos[id] = {
            x: Math.max(16, lane.localPositions[id].x + actualDx),
            y: Math.max(12, lane.localPositions[id].y + actualDy),
          }
        }
        latestPositions = nextPos
        setDraftPositions({ scenarioId, positions: nextPos })
      }
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDraftGroups(null)
      setDraftPositions(null)
      if (moved) {
        onUpdateGroups(scenarioId, latestGroups)
        if (latestPositions) {
          const changed: Record<string, { x: number; y: number }> = {}
          for (const id of containedStageIds) changed[id] = latestPositions[id]
          onUpdateStagePositions(scenarioId, changed)
        }
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const startGroupResize = (scenarioId: string, group: WorldScenarioGroup) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    const lane = laneById.get(scenarioId)
    if (!lane) return
    const startClientX = event.clientX
    const startClientY = event.clientY
    let latestGroups = lane.groups
    let moved = false
    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startClientX) / zoom
      const dy = (moveEvent.clientY - startClientY) / zoom
      moved = true
      latestGroups = lane.groups.map((item) => item.id === group.id
        ? {
            ...item,
            width: Math.max(240, snapToGrid(group.width + dx)),
            height: Math.max(140, snapToGrid(group.height + dy)),
          }
        : item)
      setDraftGroups({ scenarioId, groups: latestGroups })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDraftGroups(null)
      if (moved) onUpdateGroups(scenarioId, latestGroups)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const addGroupFrame = () => {
    const lane = laneById.get(selectedScenarioId) ?? lanes[0]
    if (!lane) return
    const color = GROUP_COLORS[lane.groups.length % GROUP_COLORS.length]
    const anchor = lane.localPositions[selectedStageId] ?? { x: LANE_PADDING_X, y: LANE_PADDING_TOP }
    const nextGroup: WorldScenarioGroup = {
      id: `group-${Date.now()}`,
      title: zh ? `章节 ${lane.groups.length + 1}` : `Chapter ${lane.groups.length + 1}`,
      color,
      x: Math.max(10, snapToGrid(anchor.x - 16)),
      y: Math.max(8, snapToGrid(anchor.y - 30)),
      width: 480,
      height: 190,
    }
    onUpdateGroups(lane.scenario.id, [...lane.groups, nextGroup])
  }

  const autoLayoutAll = () => {
    for (const scenario of scenarios) {
      onUpdateStagePositions(scenario.id, computeScenarioAutoLayout(scenario))
    }
  }

  const commitStageRename = (scenarioId: string, stageId: string) => {
    const trimmed = editingTitleDraft.trim()
    if (trimmed) onRenameStage(scenarioId, stageId, trimmed)
    setEditingStageKey(null)
  }

  const commitScenarioRename = (scenarioId: string) => {
    const trimmed = editingScenarioTitle.trim()
    if (trimmed) onRenameScenario(scenarioId, trimmed)
    setEditingScenarioId(null)
  }

  const commitGroupRename = (scenarioId: string, groupId: string) => {
    const lane = laneById.get(scenarioId)
    const trimmed = editingGroupTitle.trim()
    if (lane && trimmed) {
      onUpdateGroups(scenarioId, lane.groups.map((item) => item.id === groupId ? { ...item, title: trimmed } : item))
    }
    setEditingGroupKey(null)
  }

  const selectedLane = laneById.get(selectedScenarioId)

  return (
    <section className="scenario-flow-map scenario-flow-editor" aria-label={zh ? '剧情流程图' : 'Scenario flowchart'}>
      <header className="scenario-flow-studio-header">
        <div className="scenario-flow-topbar">
          <div className="scenario-flow-heading">
            <strong><GitBranch size={15} />{zh ? '剧情流程图' : 'Story Flowchart'}</strong>
            <span className="scenario-flow-count-badge">{zh ? `${scenarios.length} 条线` : `${scenarios.length} lines`}</span>
            <small>{zh ? '拖拽排版 · 右侧圆点拖线或新建 · 双击改名' : 'Drag to arrange · wire from right ports · double-click to rename'}</small>
          </div>
          <div className="scenario-flow-primary-actions">
            <button type="button" onClick={onAddScenario}><Plus size={13} />{zh ? '新建剧情线' : 'New line'}</button>
            <button type="button" className="scenario-flow-cta" disabled={!canContinueStory} onClick={onContinueStory}>
              <Play size={13} />{zh ? '进入剧情对话' : 'Dialogue'}
            </button>
            <button
              type="button"
              className={`scenario-inspector-toggle${inspectorOpen ? ' active' : ''}`}
              title={inspectorOpen ? (zh ? '收起右侧属性面板' : 'Hide inspector') : (zh ? '展开右侧属性面板' : 'Show inspector')}
              onClick={onToggleInspector}
            >
              {inspectorOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
              {zh ? '属性' : 'Inspector'}
            </button>
          </div>
        </div>
        <div className="scenario-flow-subbar">
          <div className="scenario-flow-tool-group" role="group" aria-label={zh ? '画布视图' : 'Canvas view'}>
            <button type="button" title={zh ? '缩小' : 'Zoom out'} disabled={zoom <= 0.45} onClick={() => setZoom((value) => Math.max(0.45, Number((value - 0.1).toFixed(2))))}><Minus size={13} /></button>
            <button type="button" className="scenario-flow-zoom" title={zh ? '恢复 100%' : 'Reset zoom'} onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button type="button" title={zh ? '放大' : 'Zoom in'} disabled={zoom >= 1.5} onClick={() => setZoom((value) => Math.min(1.5, Number((value + 0.1).toFixed(2))))}><Plus size={13} /></button>
            <button type="button" title={zh ? '适配窗口' : 'Fit to viewport'} onClick={() => {
              const vw = viewportRef.current?.clientWidth ?? 680
              setZoom(Math.max(0.45, Math.min(1, Number(((vw - 24) / canvasBounds.width).toFixed(2)))))
            }}><Maximize2 size={13} />{zh ? '适配' : 'Fit'}</button>
            <span className="scenario-flow-divider" aria-hidden="true" />
            <button type="button" title={zh ? '自动整理所有剧情线排版' : 'Auto-layout all story lines'} onClick={autoLayoutAll}><LayoutGrid size={13} />{zh ? '自动整理' : 'Auto layout'}</button>
            <button type="button" title={zh ? '在当前剧情线添加章节分组框' : 'Add chapter group'} disabled={scenarios.length === 0} onClick={addGroupFrame}><FolderPlus size={13} />{zh ? '分组' : 'Group'}</button>
          </div>
          <div className="scenario-flow-tool-group" role="group" aria-label={zh ? '选中节点操作' : 'Selected node actions'}>
            <button type="button" title={zh ? '给当前选中节点添加分支出口' : 'Add branch port'} disabled={!selectedScenarioId || !selectedStageId} onClick={() => selectedScenarioId && selectedStageId && onAddBranch(selectedScenarioId, selectedStageId)}><GitBranch size={13} />{zh ? '+ 分支' : '+ Branch'}</button>
            {onPlaytestStage && (
              <button type="button" disabled={!selectedScenarioId || !selectedStageId} onClick={() => onPlaytestStage(selectedScenarioId, selectedStageId)}>
                <Play size={13} />{zh ? '从此试演' : 'Playtest'}
              </button>
            )}
            <button type="button" disabled={!selectedScenarioId || !selectedStageId} onClick={() => onDuplicateStage(selectedScenarioId, selectedStageId)}><Copy size={13} />{zh ? '复制' : 'Duplicate'}</button>
            <button type="button" className="danger" disabled={!selectedLane || selectedLane.scenario.stages.length <= 1} onClick={() => onDeleteStage(selectedScenarioId, selectedStageId)}><Trash2 size={13} />{zh ? '删除' : 'Delete'}</button>
          </div>
        </div>
      </header>

      <div
        ref={viewportRef}
        className="scenario-flow-viewport"
        onPointerDown={startCanvasPan}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest('.scenario-flow-node, .scenario-flow-group, .scenario-flow-edge-pill, .scenario-flow-terminal, .scenario-flow-lane-header')) return
          const point = clientToCanvas(event.clientX, event.clientY)
          const targetLane = lanes.find((lane) => point.y >= lane.bodyTop && point.y <= lane.top + lane.height) ?? selectedLane ?? lanes[0]
          if (!targetLane) {
            onAddScenario()
            return
          }
          onAddStage(targetLane.scenario.id, {
            x: Math.max(16, snapToGrid(point.x - LANE_OUTER_X - NODE_WIDTH / 2)),
            y: Math.max(12, snapToGrid(point.y - targetLane.bodyTop - 44)),
          })
        }}
      >
        {scenarios.length === 0 ? (
          <div className="scenario-flow-empty">
            <BookOpen size={28} />
            <strong>{zh ? '当前还没有剧情线' : 'No story lines yet'}</strong>
            <p>{zh ? '点击新建一条剧情线，在画布上拖拽节点、连接分支来编排世界事件。' : 'Create a story line to visually author stages, triggers, and branches on the canvas.'}</p>
            <button type="button" className="primary" onClick={onAddScenario}>
              <Plus size={14} />{zh ? '新建剧情线' : 'New story line'}
            </button>
          </div>
        ) : (
          <div
            ref={canvasRef}
            className="scenario-flow-canvas"
            style={{ width: canvasBounds.width, height: canvasBounds.height, zoom }}
          >
            {/* Story Line Swimlanes */}
            {lanes.map((lane) => {
              const { scenario } = lane
              const completedCount = scenario.stages.filter((stage) => stage.status === 'completed').length
              const hasActiveNode = scenario.stages.some((stage) => stage.status === 'active')
              const runtimeStatus = getWorldScenarioRuntimeStatus(scenario, false)
              const performanceActive = Boolean(scenario.activeDialogue || scenario.activeTimeline || scenario.pendingAi)
              const statusLabel = runtimeStatus === 'paused'
                ? (completedCount === 0 ? (zh ? '未启用' : 'Draft') : (zh ? '已暂停' : 'Paused'))
                : runtimeStatus === 'completed'
                  ? (zh ? '已完成' : 'Completed')
                  : (zh ? '进行中' : 'Active')
              const isSelectedLane = scenario.id === selectedScenarioId
              return (
                <div
                  key={`lane:${scenario.id}`}
                  className={`scenario-flow-lane color-${lane.color}${isSelectedLane ? ' selected' : ''}${scenario.enabled === false ? ' paused' : ''}`}
                  style={{ left: LANE_OUTER_X, top: lane.top, width: lane.width, height: lane.height }}
                >
                  <div
                    className="scenario-flow-lane-header"
                    onClick={() => onSelectScenario(scenario.id)}
                  >
                    <div className="scenario-flow-lane-title">
                      <span className={`scenario-flow-lane-index color-${lane.color}`}>{lane.laneIndex + 1}</span>
                      {editingScenarioId === scenario.id ? (
                        <input
                          className="scenario-flow-inline-input"
                          value={editingScenarioTitle}
                          autoFocus
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => setEditingScenarioTitle(event.target.value)}
                          onBlur={() => commitScenarioRename(scenario.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') commitScenarioRename(scenario.id)
                            if (event.key === 'Escape') setEditingScenarioId(null)
                          }}
                        />
                      ) : (
                        <strong
                          title={zh ? '双击重命名剧情线' : 'Double-click to rename story line'}
                          onDoubleClick={(event) => {
                            event.stopPropagation()
                            setEditingScenarioId(scenario.id)
                            setEditingScenarioTitle(scenario.title)
                          }}
                        >
                          {scenario.title}
                        </strong>
                      )}
                      {scenario.description && <small>{scenario.description}</small>}
                    </div>
                    <div className="scenario-flow-lane-tools" onClick={(event) => event.stopPropagation()}>
                      <span className={`tavern-flow-status${scenario.enabled === false ? ' paused' : hasActiveNode ? ' active' : ' completed'}`}>
                        {statusLabel}
                      </span>
                      <span className="scenario-flow-lane-progress">
                        {completedCount}/{scenario.stages.length}
                      </span>
                      {scenario.outcomeId && (
                        <span className="scenario-flow-lane-outcome">
                          {zh ? '结局' : 'Outcome'} · {scenario.stages.flatMap((stage) => stage.branches ?? []).find((branch) => branch.id === scenario.outcomeId)?.title ?? scenario.outcomeId}
                        </span>
                      )}
                      <button
                        type="button"
                        title={zh ? '在此剧情线添加新节点' : 'Add node to this line'}
                        onClick={() => onAddStage(scenario.id)}
                      >
                        <Plus size={12} />{zh ? '节点' : 'Node'}
                      </button>
                      <button
                        type="button"
                        disabled={performanceActive || !hasActiveNode}
                        onClick={() => onToggleScenarioEnabled(scenario.id)}
                      >
                        {scenario.enabled === false ? <Play size={12} /> : <Pause size={12} />}
                        {scenario.enabled === false ? (zh ? '启用' : 'Enable') : (zh ? '暂停' : 'Pause')}
                      </button>
                      {!hasActiveNode && (
                        <button
                          type="button"
                          onClick={() => onRestartScenario(scenario.id)}
                        >
                          <RotateCcw size={12} />{zh ? '重开' : 'Restart'}
                        </button>
                      )}
                      <button
                        type="button"
                        title={zh ? '复制剧情线' : 'Duplicate line'}
                        onClick={() => onDuplicateScenario(scenario.id)}
                      >
                        <Copy size={12} />
                      </button>
                      <button
                        type="button"
                        className="danger"
                        title={confirmDeleteScenarioId === scenario.id ? (zh ? '再次点击确认删除' : 'Click again to delete') : (zh ? '删除剧情线' : 'Delete line')}
                        onClick={() => {
                          if (confirmDeleteScenarioId !== scenario.id) {
                            setConfirmDeleteScenarioId(scenario.id)
                            return
                          }
                          setConfirmDeleteScenarioId('')
                          onDeleteScenario(scenario.id)
                        }}
                      >
                        <Trash2 size={12} />
                        {confirmDeleteScenarioId === scenario.id && <span>{zh ? '确认' : 'OK'}</span>}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}

            {/* Custom Chapter Sub-Groups inside Lanes */}
            {lanes.flatMap((lane) => lane.groups.map((group) => {
              const gKey = `${lane.scenario.id}:${group.id}`
              return (
                <div
                  key={gKey}
                  className={`scenario-flow-group color-${group.color}`}
                  style={{
                    left: LANE_OUTER_X + group.x,
                    top: lane.bodyTop + group.y,
                    width: group.width,
                    height: group.height,
                  }}
                >
                  <div className="scenario-flow-group-header" onPointerDown={startGroupDrag(lane.scenario.id, group)}>
                    {editingGroupKey === gKey ? (
                      <input
                        className="scenario-flow-inline-input"
                        value={editingGroupTitle}
                        autoFocus
                        onChange={(event) => setEditingGroupTitle(event.target.value)}
                        onBlur={() => commitGroupRename(lane.scenario.id, group.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') commitGroupRename(lane.scenario.id, group.id)
                          if (event.key === 'Escape') setEditingGroupKey(null)
                        }}
                      />
                    ) : (
                      <strong
                        title={zh ? '双击重命名，拖拽移动整组' : 'Double-click to rename, drag to move'}
                        onDoubleClick={(event) => {
                          event.stopPropagation()
                          setEditingGroupKey(gKey)
                          setEditingGroupTitle(group.title)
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
                        onClick={() => {
                          const nextColor = GROUP_COLORS[(GROUP_COLORS.indexOf(group.color) + 1) % GROUP_COLORS.length]
                          onUpdateGroups(lane.scenario.id, lane.groups.map((item) => item.id === group.id ? { ...item, color: nextColor } : item))
                        }}
                      />
                      <button
                        type="button"
                        title={zh ? '删除分组框' : 'Delete group'}
                        onClick={() => onUpdateGroups(lane.scenario.id, lane.groups.filter((item) => item.id !== group.id))}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                  <div
                    className="scenario-flow-group-resize"
                    aria-hidden="true"
                    onPointerDown={startGroupResize(lane.scenario.id, group)}
                  />
                </div>
              )
            }))}

            {/* Unified SVG Wires across all lanes */}
            <svg width={canvasBounds.width} height={canvasBounds.height} aria-hidden="true">
              <defs>
                <marker id="scenario-flow-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" />
                </marker>
                <marker id="scenario-flow-branch-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,0 L8,4 L0,8 Z" />
                </marker>
              </defs>
              {lanes.flatMap((lane) => {
                const stageById = new Map(lane.scenario.stages.map((stage) => [stage.id, stage]))
                return lane.edges.flatMap((edge) => {
                  const sourceStage = stageById.get(edge.sourceStageId)
                  const sourceLocal = lane.localPositions[edge.sourceStageId]
                  if (!sourceStage || !sourceLocal) return []
                  const sourceBranchCount = sourceStage.branches?.length ?? 0
                  const sourceH = getNodeHeight(sourceBranchCount)
                  const sourceX = LANE_OUTER_X + sourceLocal.x + NODE_WIDTH
                  const sourceY = lane.bodyTop + sourceLocal.y + getPortOffsetY(sourceBranchCount, edge.branchIndex)
                  const edgeKey = `${lane.scenario.id}:${edge.id}`

                  if (!edge.targetId || !lane.localPositions[edge.targetId]) {
                    if (edge.kind !== 'branch') return []
                    const terminalX = LANE_OUTER_X + sourceLocal.x + 18
                    const terminalY = lane.bodyTop + sourceLocal.y + sourceH + 34 + edge.branchIndex * 28
                    return (
                      <path
                        key={edgeKey}
                        className="branch"
                        d={`M ${sourceX} ${sourceY} C ${sourceX + 28} ${sourceY}, ${sourceX + 28} ${terminalY}, ${terminalX} ${terminalY}`}
                        markerEnd="url(#scenario-flow-branch-arrow)"
                      />
                    )
                  }

                  const targetLocal = lane.localPositions[edge.targetId]
                  const targetX = LANE_OUTER_X + targetLocal.x
                  const targetY = lane.bodyTop + targetLocal.y + 44
                  const bendsBackward = targetX <= sourceX + 10
                  const ctrlX = bendsBackward ? 56 : Math.max(46, Math.abs(targetX - sourceX) * 0.48)
                  const bendY = Math.max(lane.bodyTop + sourceLocal.y + sourceH, lane.bodyTop + targetLocal.y + NODE_BASE_HEIGHT) + 34 + Math.max(0, edge.branchIndex) * 14
                  const d = bendsBackward
                    ? `M ${sourceX} ${sourceY} C ${sourceX + ctrlX} ${bendY}, ${targetX - ctrlX} ${bendY}, ${targetX} ${targetY}`
                    : `M ${sourceX} ${sourceY} C ${sourceX + ctrlX} ${sourceY}, ${targetX - ctrlX} ${targetY}, ${targetX} ${targetY}`

                  return (
                    <path
                      key={edgeKey}
                      className={`${edge.kind}${selectedEdgeKey === edgeKey ? ' selected' : ''}`}
                      d={d}
                      markerEnd={`url(#scenario-flow-${edge.kind === 'branch' ? 'branch-' : ''}arrow)`}
                    />
                  )
                })
              })}
              {connecting && (
                <path
                  className={`connecting${connecting.branchId ? ' branch' : ''}`}
                  d={`M ${connecting.startX} ${connecting.startY} C ${connecting.startX + 60} ${connecting.startY}, ${connecting.currentX - 60} ${connecting.currentY}, ${connecting.currentX} ${connecting.currentY}`}
                  markerEnd={`url(#scenario-flow-${connecting.branchId ? 'branch-' : ''}arrow)`}
                />
              )}
            </svg>

            {/* Interactive Edge Labels & Disconnect */}
            {lanes.flatMap((lane) => {
              const stageById = new Map(lane.scenario.stages.map((stage) => [stage.id, stage]))
              return lane.edges.map((edge) => {
                if (!edge.targetId || !lane.localPositions[edge.targetId]) return null
                const sourceStage = stageById.get(edge.sourceStageId)
                const sourceLocal = lane.localPositions[edge.sourceStageId]
                const targetLocal = lane.localPositions[edge.targetId]
                if (!sourceStage || !sourceLocal || !targetLocal) return null
                const sourceX = LANE_OUTER_X + sourceLocal.x + NODE_WIDTH
                const sourceY = lane.bodyTop + sourceLocal.y + getPortOffsetY(sourceStage.branches?.length ?? 0, edge.branchIndex)
                const targetX = LANE_OUTER_X + targetLocal.x
                const targetY = lane.bodyTop + targetLocal.y + 44
                const bendsBackward = targetX <= sourceX + 10
                const midX = (sourceX + targetX) / 2
                const midY = bendsBackward
                  ? Math.max(lane.bodyTop + sourceLocal.y + getNodeHeight(sourceStage.branches?.length ?? 0), lane.bodyTop + targetLocal.y + NODE_BASE_HEIGHT) + 26 + Math.max(0, edge.branchIndex) * 14
                  : (sourceY + targetY) / 2
                const edgeKey = `${lane.scenario.id}:${edge.id}`
                const isSelected = selectedEdgeKey === edgeKey
                return (
                  <div
                    key={`${edgeKey}:pill`}
                    className={`scenario-flow-edge-pill ${edge.kind}${isSelected ? ' selected' : ''}`}
                    style={{ left: midX, top: midY }}
                    onClick={(event) => {
                      event.stopPropagation()
                      setSelectedEdgeKey(isSelected ? null : edgeKey)
                      onSelectStage(lane.scenario.id, edge.sourceStageId)
                    }}
                  >
                    <span>{edge.label}</span>
                    {isSelected && (
                      <button
                        type="button"
                        title={zh ? '断开此连线' : 'Disconnect wire'}
                        onClick={(event) => {
                          event.stopPropagation()
                          onConnectTransition(lane.scenario.id, edge.sourceStageId, null, edge.branchId)
                          setSelectedEdgeKey(null)
                        }}
                      >
                        <Unlink size={11} />
                      </button>
                    )}
                  </div>
                )
              })
            })}

            {/* Draggable Narrative Stage Nodes across all lanes */}
            {lanes.flatMap((lane) => {
              const issues = issuesByScenarioId[lane.scenario.id] ?? []
              return lane.scenario.stages.map((stage, stageIndex) => {
                const local = lane.localPositions[stage.id]
                const gx = LANE_OUTER_X + local.x
                const gy = lane.bodyTop + local.y
                const branchCount = stage.branches?.length ?? 0
                const height = getNodeHeight(branchCount)
                const stageIssues = issues.filter((issue) => issue.stageIndex === stageIndex)
                const isSelected = lane.scenario.id === selectedScenarioId && stage.id === selectedStageId
                const isDropTarget = connecting?.scenarioId === lane.scenario.id && connecting?.hoveredTargetId === stage.id
                const mainPortY = getPortOffsetY(branchCount, -1)
                const stageKey = `${lane.scenario.id}:${stage.id}`

                return (
                  <div
                    id={`scenario-flow-stage-${lane.laneIndex}-${stageIndex}`}
                    key={stageKey}
                    role="button"
                    tabIndex={0}
                    className={`scenario-flow-node ${stage.status}${stage.ai ? ' ai' : ''}${isSelected ? ' selected' : ''}${isDropTarget ? ' drop-target' : ''}${stageIssues.some((issue) => issue.severity === 'error') ? ' has-errors' : ''}`}
                    style={{ left: gx, top: gy, width: NODE_WIDTH, height }}
                    onPointerDown={startNodeDrag(lane.scenario.id, stage.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onSelectStage(lane.scenario.id, stage.id)
                      }
                    }}
                    aria-pressed={isSelected}
                  >
                    {/* Left Input Port */}
                    <span
                      className={`scenario-flow-port scenario-flow-port-in${isDropTarget ? ' active' : ''}`}
                      style={{ top: 44 }}
                      aria-hidden="true"
                    />

                    {/* Live Status Badge */}
                    <span className={`scenario-flow-status-dot ${stage.status}`} aria-hidden="true">
                      {stage.status === 'completed'
                        ? <CheckCircle2 size={13} />
                        : stage.status === 'active'
                          ? <Circle size={12} />
                          : <LockKeyhole size={11} />}
                    </span>

                    {editingStageKey === stageKey ? (
                      <input
                        className="scenario-flow-inline-input"
                        value={editingTitleDraft}
                        autoFocus
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setEditingTitleDraft(event.target.value)}
                        onBlur={() => commitStageRename(lane.scenario.id, stage.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') commitStageRename(lane.scenario.id, stage.id)
                          if (event.key === 'Escape') setEditingStageKey(null)
                        }}
                      />
                    ) : (
                      <strong
                        title={zh ? '双击直接修改节点标题' : 'Double-click to rename'}
                        onDoubleClick={(event) => {
                          event.stopPropagation()
                          setEditingStageKey(stageKey)
                          setEditingTitleDraft(stage.title)
                        }}
                      >
                        {stage.title}
                      </strong>
                    )}
                    <small>{stage.description}</small>
                    <em>
                      {stage.status === 'active' ? `${zh ? '当前目标' : 'Active'} · ` : ''}
                      {stage.ai ? `${stage.ai.mode === 'choice' ? (zh ? 'AI抉择' : 'AI choice') : (zh ? 'AI对白' : 'AI')} · ` : ''}
                      {triggerLabel(stage.trigger.eventType, zh)}
                      {' · '}{stage.dialogue?.length ?? 0}{zh ? '词' : 'L'}
                      {branchCount > 0 ? ` · ${branchCount}${zh ? '分支' : 'B'}` : ''}
                    </em>
                    {stage.ai && <b className="ai-badge"><Bot size={9} />AI</b>}
                    {stageIssues.length > 0 && <i>{stageIssues.length}</i>}

                    {/* Main Default Output Port */}
                    <button
                      type="button"
                      className="scenario-flow-port scenario-flow-port-out main"
                      style={{ top: mainPortY }}
                      title={zh ? '拖线连接到下一节点，或拖到空白处新建节点' : 'Drag to connect or drop on blank to create'}
                      aria-label={zh ? '主线出口' : 'Default next port'}
                      onPointerDown={startPortConnect(lane.scenario.id, stage.id, undefined, gx + NODE_WIDTH, gy + mainPortY)}
                    />

                    {/* Branch Output Ports */}
                    {(stage.branches ?? []).map((branch, branchIndex) => {
                      const portY = getPortOffsetY(branchCount, branchIndex)
                      return (
                        <button
                          key={branch.id}
                          type="button"
                          className="scenario-flow-port scenario-flow-port-out branch"
                          style={{ top: portY }}
                          title={zh ? `分支「${branch.title}」：拖线连接到目标节点或拖到空白处新建` : `Branch "${branch.title}": drag to connect or drop to create`}
                          aria-label={branch.title}
                          onPointerDown={startPortConnect(lane.scenario.id, stage.id, branch.id, gx + NODE_WIDTH, gy + portY)}
                        />
                      )
                    })}
                  </div>
                )
              })
            })}

            {/* Terminal Branch Badges */}
            {lanes.flatMap((lane) => {
              const stageById = new Map(lane.scenario.stages.map((stage) => [stage.id, stage]))
              return lane.edges
                .filter((edge) => edge.kind === 'branch' && !edge.targetId)
                .map((edge) => {
                  const sourceStage = stageById.get(edge.sourceStageId)
                  const sourceLocal = lane.localPositions[edge.sourceStageId]
                  if (!sourceStage || !sourceLocal) return null
                  const sourceH = getNodeHeight(sourceStage.branches?.length ?? 0)
                  return (
                    <button
                      type="button"
                      className="scenario-flow-terminal"
                      key={`${lane.scenario.id}:${edge.id}:terminal`}
                      style={{
                        left: LANE_OUTER_X + sourceLocal.x + 18,
                        top: lane.bodyTop + sourceLocal.y + sourceH + 22 + edge.branchIndex * 28,
                      }}
                      onClick={(event) => {
                        event.stopPropagation()
                        onSelectStage(lane.scenario.id, edge.sourceStageId)
                      }}
                    >
                      {edge.label} → {zh ? '结束流程' : 'End flow'}
                    </button>
                  )
                })
            })}
          </div>
        )}
      </div>
    </section>
  )
}
