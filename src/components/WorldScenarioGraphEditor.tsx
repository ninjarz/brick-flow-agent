import { BookOpen, Copy, FolderPlus, GitBranch, LayoutGrid, Maximize2, Minus, PanelRightClose, PanelRightOpen, Pause, Play, Plus, RotateCcw, Rows3, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { WorldScenarioGraph, WorldScenarioGraphNode, WorldScenarioGroup, WorldScenarioGroupColor, WorldScenarioRuntime } from '../types/world'
import type { WorldScenarioValidationIssue } from '../lib/worldScenarioValidation'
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
  resolveGraphPositions,
  suggestGraphPort,
  type GraphNodeKind,
  type GraphPortRef,
} from '../lib/worldScenarioGraphAuthoring'
import { graphNodeRowTexts, graphTokenStatusText, type GraphTextContext } from '../lib/worldScenarioGraphText'

type Props = {
  scenario?: WorldScenarioRuntime
  graph: WorldScenarioGraph
  scenarios: WorldScenarioRuntime[]
  issues: WorldScenarioValidationIssue[]
  textContext: GraphTextContext
  entityIds: string[]
  locale: 'zh-CN' | 'en-US'
  elapsedSeconds?: number
  selectedNodeId: string
  inspectorOpen: boolean
  canContinueStory: boolean
  onToggleInspector: () => void
  onContinueStory: () => void
  onSelectNode: (nodeId: string) => void
  /** A click (not a drag) on a node: open it in the inspector. */
  onOpenNode: (nodeId: string) => void
  onChangeGraph: (graph: WorldScenarioGraph, selectNodeId?: string) => void
  onUpdateGroups: (groups: WorldScenarioGroup[]) => void
  onSelectScenario: (scenarioId: string) => void
  onShowAllLines: () => void
  onAddScenario: () => void
  onRename: (title: string) => void
  onToggleEnabled: () => void
  onRestart: () => void
  onPlaytestNode?: (nodeId: string) => void
}

const GRID = 10
const snap = (value: number) => Math.round(value / GRID) * GRID
const GROUP_COLORS: readonly WorldScenarioGroupColor[] = ['amber', 'blue', 'green', 'purple']

type Point = { x: number; y: number }

/** Bezier from an output port to an input; edges that go back are drawn as an arc below both nodes. */
const edgePath = (from: Point, to: Point, bottom: number) => {
  if (to.x > from.x + 24) {
    const control = Math.max(40, (to.x - from.x) * 0.45)
    return { d: `M ${from.x} ${from.y} C ${from.x + control} ${from.y}, ${to.x - control} ${to.y}, ${to.x} ${to.y}`, mid: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } }
  }
  const midX = (from.x + to.x) / 2
  return {
    d: `M ${from.x} ${from.y} C ${from.x + 70} ${from.y}, ${from.x + 70} ${bottom}, ${midX} ${bottom} C ${to.x - 70} ${bottom}, ${to.x - 70} ${to.y}, ${to.x} ${to.y}`,
    mid: { x: midX, y: bottom },
  }
}

const altPorts = new Set(['timeout', 'else'])

export const WorldScenarioGraphEditor = ({
  scenario, graph, scenarios, issues, textContext, entityIds, locale, elapsedSeconds, selectedNodeId, inspectorOpen, canContinueStory,
  onToggleInspector, onContinueStory, onSelectNode, onOpenNode, onChangeGraph, onUpdateGroups, onSelectScenario, onShowAllLines,
  onAddScenario, onRename, onToggleEnabled, onRestart, onPlaytestNode,
}: Props) => {
  const zh = locale === 'zh-CN'
  const [zoom, setZoom] = useState(0.9)
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [draftPositions, setDraftPositions] = useState<Record<string, Point> | null>(null)
  const [draftGroups, setDraftGroups] = useState<WorldScenarioGroup[] | null>(null)
  const [connecting, setConnecting] = useState<{ from: GraphPortRef; start: Point; current: Point; hoverId?: string } | null>(null)
  const [createMenu, setCreateMenu] = useState<{ at: Point; from?: GraphPortRef } | null>(null)
  const [paletteGhost, setPaletteGhost] = useState<{ kind: GraphNodeKind; clientX: number; clientY: number } | null>(null)
  const [editingTitle, setEditingTitle] = useState<string | null>(null)
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)
  const [editingGroupTitle, setEditingGroupTitle] = useState('')
  const [confirmRestart, setConfirmRestart] = useState(false)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  const defaults = useMemo(() => ({ zh, entityIds }), [entityIds, zh])
  const storedPositions = useMemo(() => resolveGraphPositions(graph), [graph])
  const positions = useMemo(() => ({ ...storedPositions, ...(draftPositions ?? {}) }), [draftPositions, storedPositions])
  const groups = useMemo(() => draftGroups ?? scenario?.groups ?? [], [draftGroups, scenario?.groups])
  const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph])
  const geometry = useMemo(() => new Map(graph.nodes.map((node) => [node.id, graphNodeGeometry(node)])), [graph])
  const hasStart = graph.nodes.some((node) => node.kind === 'start')

  const issuesByNode = useMemo(() => {
    const map = new Map<string, WorldScenarioValidationIssue[]>()
    for (const issue of issues) if (issue.nodeId) map.set(issue.nodeId, [...(map.get(issue.nodeId) ?? []), issue])
    return map
  }, [issues])
  const tokensByNode = useMemo(() => {
    const map = new Map<string, NonNullable<WorldScenarioRuntime['graphState']>['tokens']>()
    for (const token of scenario?.graphState?.tokens ?? []) map.set(token.nodeId, [...(map.get(token.nodeId) ?? []), token])
    return map
  }, [scenario?.graphState])
  const runCounts = scenario?.graphState?.nodeRunCounts ?? {}

  const bounds = useMemo(() => {
    let width = 960
    let height = 520
    for (const node of graph.nodes) {
      const position = positions[node.id]
      const size = geometry.get(node.id)!
      width = Math.max(width, position.x + size.width + 240)
      height = Math.max(height, position.y + size.height + 200)
    }
    for (const group of groups) {
      width = Math.max(width, group.x + group.width + 80)
      height = Math.max(height, group.y + group.height + 80)
    }
    if (connecting) {
      width = Math.max(width, connecting.current.x + 160)
      height = Math.max(height, connecting.current.y + 160)
    }
    return { width: Math.ceil(width), height: Math.ceil(height) }
  }, [connecting, geometry, graph.nodes, groups, positions])

  const portPoint = useCallback((nodeId: string, port: string): Point | undefined => {
    const node = nodeById.get(nodeId)
    const position = positions[nodeId]
    if (!node || !position) return undefined
    const size = geometry.get(nodeId)!
    const row = size.rows.find((candidate) => candidate.port === port)
    return { x: position.x + size.width, y: position.y + (row?.y ?? size.height / 2) }
  }, [geometry, nodeById, positions])

  const inputPoint = useCallback((nodeId: string): Point | undefined => {
    const position = positions[nodeId]
    return position ? { x: position.x, y: position.y + geometry.get(nodeId)!.inputY } : undefined
  }, [geometry, positions])

  const edges = useMemo(() => graph.edges.flatMap((edge, index) => {
    const from = portPoint(edge.from.nodeId, edge.from.port)
    const to = inputPoint(edge.to)
    if (!from || !to) return []
    const sourceBottom = positions[edge.from.nodeId].y + geometry.get(edge.from.nodeId)!.height
    const targetBottom = positions[edge.to].y + geometry.get(edge.to)!.height
    const path = edgePath(from, to, Math.max(sourceBottom, targetBottom) + 28 + (index % 4) * 8)
    const source = nodeById.get(edge.from.nodeId)!
    return [{ edge, ...path, className: `from-${source.kind}${altPorts.has(edge.from.port) ? ' alt' : ''}${to.x <= from.x + 24 ? ' back' : ''}` }]
  }), [geometry, graph.edges, inputPoint, nodeById, portPoint, positions])

  const clientToCanvas = useCallback((clientX: number, clientY: number): Point => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return { x: 40, y: 40 }
    return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom }
  }, [zoom])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom((current) => Math.max(0.4, Math.min(1.6, Number((current - Math.sign(event.deltaY) * 0.08).toFixed(2)))))
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [])

  const hitTestNode = (point: Point, excludeStart = true) => graph.nodes.find((node) => {
    if (excludeStart && node.kind === 'start') return false
    const position = positions[node.id]
    const size = geometry.get(node.id)!
    return point.x >= position.x - 14 && point.x <= position.x + size.width + 6 && point.y >= position.y - 6 && point.y <= position.y + size.height + 6
  })

  /** Pointer drag helper: calls `move` while dragging and `end(moved)` once. */
  const track = (event: ReactPointerEvent, move: (moveEvent: PointerEvent, moved: boolean) => void, end: (upEvent: PointerEvent, moved: boolean) => void) => {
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

  const startNodeDrag = (nodeId: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input, .scenario-graph-port')) return
    event.stopPropagation()
    setSelectedEdgeId(null)
    setCreateMenu(null)
    onSelectNode(nodeId)
    const origin = storedPositions[nodeId]
    let latest = origin
    track(event, (moveEvent) => {
      latest = {
        x: Math.max(8, snap(origin.x + (moveEvent.clientX - event.clientX) / zoom)),
        y: Math.max(8, snap(origin.y + (moveEvent.clientY - event.clientY) / zoom)),
      }
      setDraftPositions({ [nodeId]: latest })
    }, (_up, moved) => {
      setDraftPositions(null)
      if (moved) onChangeGraph(moveGraphNodes(graph, { [nodeId]: latest }))
      else onOpenNode(nodeId)
    })
  }

  const startConnect = (from: GraphPortRef) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    setSelectedEdgeId(null)
    setCreateMenu(null)
    const start = portPoint(from.nodeId, from.port)
    if (!start) return
    let hoverId: string | undefined
    let current = start
    setConnecting({ from, start, current })
    track(event, (moveEvent) => {
      current = clientToCanvas(moveEvent.clientX, moveEvent.clientY)
      hoverId = hitTestNode(current)?.id
      setConnecting({ from, start, current, hoverId })
    }, (_up, moved) => {
      setConnecting(null)
      if (!moved) return
      if (hoverId) {
        if (canConnectGraph(graph, from, hoverId)) onChangeGraph(connectGraph(graph, from, hoverId))
      } else if (Math.hypot(current.x - start.x, current.y - start.y) > 36) {
        // Dropped on empty canvas: ask which node to create there.
        setCreateMenu({ at: current, from })
      }
    })
  }

  const createNodeAt = (kind: GraphNodeKind, at: Point, from?: GraphPortRef) => {
    if (!scenario) {
      setCreateMenu(null)
      onAddScenario()
      return
    }
    const probe = createGraphNode(kind, graph, defaults)
    const position = { x: Math.max(8, snap(at.x)), y: Math.max(8, snap(at.y - graphNodeGeometry(probe).inputY)) }
    const node = createGraphNode(kind, graph, defaults, position)
    setCreateMenu(null)
    onChangeGraph(addGraphNode(graph, node, from), node.id)
  }

  /** Palette click: hang the new node off the selected node's first free port. */
  const addFromPalette = (kind: GraphNodeKind) => {
    const from = kind === 'start' ? undefined : suggestGraphPort(graph, selectedNodeId)
    const anchor = from ? positions[from.nodeId] : undefined
    let at: Point
    if (anchor && from) {
      const size = geometry.get(from.nodeId)!
      const siblings = graph.edges.filter((edge) => edge.from.nodeId === from.nodeId).length
      at = { x: anchor.x + size.width + 70, y: anchor.y + size.inputY + siblings * 90 }
    } else {
      const viewport = viewportRef.current
      at = viewport
        ? { x: (viewport.scrollLeft + viewport.clientWidth / 2) / zoom - 100, y: (viewport.scrollTop + viewport.clientHeight / 2) / zoom }
        : { x: 80, y: 80 }
    }
    createNodeAt(kind, at, from)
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
      createNodeAt(kind, clientToCanvas(upEvent.clientX, upEvent.clientY))
    })
  }

  const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.scenario-graph-node, .scenario-flow-group, .scenario-graph-edge-pill, .scenario-graph-create-menu, button, input')) return
    setSelectedEdgeId(null)
    setCreateMenu(null)
    const viewport = viewportRef.current
    if (!viewport) return
    const left = viewport.scrollLeft
    const top = viewport.scrollTop
    track(event, (moveEvent) => {
      viewport.scrollLeft = left - (moveEvent.clientX - event.clientX)
      viewport.scrollTop = top - (moveEvent.clientY - event.clientY)
    }, (_up, moved) => {
      if (!moved) onSelectNode('')
    })
  }

  const nodesInGroup = (group: WorldScenarioGroup) => graph.nodes.filter((node) => {
    const position = positions[node.id]
    const size = geometry.get(node.id)!
    const cx = position.x + size.width / 2
    const cy = position.y + size.inputY
    return cx >= group.x && cx <= group.x + group.width && cy >= group.y && cy <= group.y + group.height
  }).map((node) => node.id)

  const startGroupDrag = (group: WorldScenarioGroup) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, input')) return
    event.stopPropagation()
    const members = nodesInGroup(group)
    let dx = 0
    let dy = 0
    track(event, (moveEvent) => {
      dx = snap((moveEvent.clientX - event.clientX) / zoom)
      dy = snap((moveEvent.clientY - event.clientY) / zoom)
      dx = Math.max(dx, 8 - group.x)
      dy = Math.max(dy, 8 - group.y)
      setDraftGroups(groups.map((item) => item.id === group.id ? { ...item, x: group.x + dx, y: group.y + dy } : item))
      setDraftPositions(Object.fromEntries(members.map((id) => [id, { x: storedPositions[id].x + dx, y: storedPositions[id].y + dy }])))
    }, (_up, moved) => {
      setDraftGroups(null)
      setDraftPositions(null)
      if (!moved) return
      onUpdateGroups(groups.map((item) => item.id === group.id ? { ...item, x: group.x + dx, y: group.y + dy } : item))
      if (members.length) onChangeGraph(moveGraphNodes(graph, Object.fromEntries(members.map((id) => [id, { x: storedPositions[id].x + dx, y: storedPositions[id].y + dy }]))))
    })
  }

  const startGroupResize = (group: WorldScenarioGroup) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    let next = groups
    track(event, (moveEvent) => {
      next = groups.map((item) => item.id === group.id ? {
        ...item,
        width: Math.max(240, snap(group.width + (moveEvent.clientX - event.clientX) / zoom)),
        height: Math.max(140, snap(group.height + (moveEvent.clientY - event.clientY) / zoom)),
      } : item)
      setDraftGroups(next)
    }, (_up, moved) => {
      setDraftGroups(null)
      if (moved) onUpdateGroups(next)
    })
  }

  const addGroup = () => {
    const anchor = positions[selectedNodeId] ?? { x: 40, y: 40 }
    onUpdateGroups([...groups, {
      id: `group-${Date.now()}`,
      title: zh ? `章节 ${groups.length + 1}` : `Chapter ${groups.length + 1}`,
      color: GROUP_COLORS[groups.length % GROUP_COLORS.length],
      x: Math.max(8, snap(anchor.x - 20)),
      y: Math.max(8, snap(anchor.y - 36)),
      width: 520,
      height: 220,
    }])
  }

  const deleteSelection = () => {
    if (selectedEdgeId) {
      onChangeGraph(disconnectGraphEdge(graph, selectedEdgeId))
      setSelectedEdgeId(null)
    } else if (selectedNodeId && nodeById.has(selectedNodeId)) {
      onChangeGraph(deleteGraphNodes(graph, [selectedNodeId]), '')
    }
  }

  const duplicateSelection = () => {
    if (!selectedNodeId) return
    const result = duplicateGraphNode(graph, selectedNodeId)
    if (result.nodeId) onChangeGraph(result.graph, result.nodeId)
  }

  const status = !scenario
    ? ''
    : scenario.haltedAtSeconds !== undefined
      ? (zh ? '已终止' : 'Halted')
      : scenario.enabled === false
        ? (scenario.graphState ? (zh ? '已暂停' : 'Paused') : (zh ? '未启用' : 'Draft'))
        : scenario.graphState?.ended ? (zh ? '已完成' : 'Completed') : (zh ? '进行中' : 'Running')
  const errorCount = issues.filter((issue) => issue.severity === 'error').length
  const warningCount = issues.length - errorCount
  const selectedEdge = selectedEdgeId ? edges.find((item) => item.edge.id === selectedEdgeId) : undefined

  return (
    <section className="scenario-flow-map scenario-flow-editor scenario-graph-editor" aria-label={zh ? '剧情节点图' : 'Storyline node graph'}>
      <header className="scenario-flow-studio-header">
        <div className="scenario-flow-topbar">
          <div className="scenario-flow-heading scenario-graph-heading">
            {scenario ? (
              <>
                <button type="button" className="scenario-graph-back" title={zh ? '查看所有剧情线' : 'All storylines'} onClick={onShowAllLines}><Rows3 size={14} />{zh ? '全部剧情线' : 'All lines'}</button>
                <select aria-label={zh ? '切换剧情线' : 'Switch storyline'} value={scenario.id} onChange={(event) => onSelectScenario(event.target.value)}>
                  {scenarios.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
                {editingTitle !== null ? (
                  <input className="scenario-flow-inline-input" autoFocus value={editingTitle}
                    onChange={(event) => setEditingTitle(event.target.value)}
                    onBlur={() => { if (editingTitle.trim()) onRename(editingTitle.trim()); setEditingTitle(null) }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { if (editingTitle.trim()) onRename(editingTitle.trim()); setEditingTitle(null) }
                      if (event.key === 'Escape') setEditingTitle(null)
                    }} />
                ) : (
                  <strong title={zh ? '双击改名' : 'Double-click to rename'} onDoubleClick={() => setEditingTitle(scenario.title)}><GitBranch size={15} />{scenario.title}</strong>
                )}
                <span className={`scenario-flow-count-badge status-${scenario.graphState?.ended ? 'done' : scenario.enabled === false ? 'paused' : 'running'}`}>{status}</span>
                <span className="scenario-flow-count-badge">{zh ? `${graph.nodes.length} 个节点` : `${graph.nodes.length} nodes`}</span>
                {issues.length > 0 && (
                  <span className={`scenario-flow-count-badge ${errorCount ? 'error' : 'warning'}`}>
                    {errorCount ? (zh ? `${errorCount} 个错误` : `${errorCount} errors`) : ''}{errorCount && warningCount ? ' · ' : ''}{warningCount ? (zh ? `${warningCount} 个提醒` : `${warningCount} warnings`) : ''}
                  </span>
                )}
                {scenario.outcomeId && <span className="scenario-flow-lane-outcome">{scenario.outcomeLocked ? '🔒 ' : ''}{zh ? '结局' : 'Outcome'} · {scenario.outcomeId}</span>}
              </>
            ) : (
              <>
                <strong><GitBranch size={15} />{zh ? '剧情流程图' : 'Storyline Graph'}</strong>
                <span className="scenario-flow-count-badge">{zh ? '0 个节点' : '0 nodes'}</span>
              </>
            )}
          </div>
          <div className="scenario-flow-primary-actions">
            <button type="button" onClick={onAddScenario}><Plus size={13} />{zh ? '新建剧情线' : 'New line'}</button>
            {scenario && (
              <>
                <button type="button" onClick={onToggleEnabled}>
                  {scenario.enabled === false ? <Play size={13} /> : <Pause size={13} />}
                  {scenario.enabled === false ? (zh ? '启用' : 'Enable') : (zh ? '暂停' : 'Pause')}
                </button>
                <button type="button" title={confirmRestart ? (zh ? '再次点击确认：进度清零' : 'Click again to reset progress') : (zh ? '从头开始' : 'Restart')}
                  onClick={() => {
                    if (!confirmRestart && scenario.graphState && !scenario.graphState.ended) { setConfirmRestart(true); return }
                    setConfirmRestart(false)
                    onRestart()
                  }}>
                  <RotateCcw size={13} />{confirmRestart ? (zh ? '确认重开' : 'Confirm') : (zh ? '重开' : 'Restart')}
                </button>
              </>
            )}
            <button type="button" className="scenario-flow-cta" disabled={!canContinueStory} onClick={onContinueStory}><Play size={13} />{zh ? '进入剧情对话' : 'Dialogue'}</button>
            {scenario && (
              <button type="button" className={`scenario-inspector-toggle${inspectorOpen ? ' active' : ''}`} onClick={onToggleInspector}>
                {inspectorOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}{zh ? '属性' : 'Inspector'}
              </button>
            )}
          </div>
        </div>
        <div className="scenario-flow-subbar">
          <div className="scenario-flow-tool-group" role="group" aria-label={zh ? '画布视图' : 'Canvas view'}>
            <button type="button" title={zh ? '缩小' : 'Zoom out'} disabled={zoom <= 0.4} onClick={() => setZoom((value) => Math.max(0.4, Number((value - 0.1).toFixed(2))))}><Minus size={13} /></button>
            <button type="button" className="scenario-flow-zoom" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button type="button" title={zh ? '放大' : 'Zoom in'} disabled={zoom >= 1.6} onClick={() => setZoom((value) => Math.min(1.6, Number((value + 0.1).toFixed(2))))}><Plus size={13} /></button>
            <button type="button" onClick={() => {
              const width = viewportRef.current?.clientWidth ?? 800
              setZoom(Math.max(0.4, Math.min(1, Number(((width - 24) / bounds.width).toFixed(2)))))
            }}><Maximize2 size={13} />{zh ? '适配' : 'Fit'}</button>
            <span className="scenario-flow-divider" aria-hidden="true" />
            <button type="button" disabled={!scenario || graph.nodes.length === 0} title={zh ? '从左到右分层整理；连回去的线画成弧线' : 'Layered layout, left to right'} onClick={() => onChangeGraph(moveGraphNodes(graph, layoutScenarioGraph(graph)))}><LayoutGrid size={13} />{zh ? '自动整理' : 'Auto layout'}</button>
            <button type="button" disabled={!scenario} onClick={addGroup}><FolderPlus size={13} />{zh ? '分组' : 'Group'}</button>
          </div>
          <div className="scenario-flow-tool-group" role="group" aria-label={zh ? '选中节点操作' : 'Selected node'}>
            {onPlaytestNode && <button type="button" disabled={!nodeById.has(selectedNodeId)} onClick={() => onPlaytestNode(selectedNodeId)}><Play size={13} />{zh ? '从此试演' : 'Playtest'}</button>}
            <button type="button" disabled={!nodeById.has(selectedNodeId)} onClick={duplicateSelection}><Copy size={13} />{zh ? '复制' : 'Duplicate'}</button>
            <button type="button" className="danger" disabled={!nodeById.has(selectedNodeId) && !selectedEdgeId} onClick={deleteSelection}><Trash2 size={13} />{selectedEdgeId ? (zh ? '断开连线' : 'Disconnect') : (zh ? '删除' : 'Delete')}</button>
          </div>
        </div>
      </header>

      <div className="scenario-graph-body">
        <nav className="scenario-graph-palette" aria-label={zh ? '节点面板' : 'Node palette'}>
          <small>{zh ? '点击：接在选中节点后；拖到画布：放在那里' : 'Click: add after the selected node · drag onto the canvas'}</small>
          {graphNodeKinds.map((kind) => (
            <button type="button" key={kind} className={`scenario-graph-palette-item kind-${kind}`} disabled={kind === 'start' && hasStart} onPointerDown={startPaletteDrag(kind)}>
              <i aria-hidden="true" />{graphNodeKindLabel(kind, zh)}
            </button>
          ))}
        </nav>

        <div
          ref={viewportRef}
          className="scenario-flow-viewport scenario-graph-viewport"
          tabIndex={0}
          onPointerDown={startPan}
          onDoubleClick={(event) => {
            if ((event.target as HTMLElement).closest('.scenario-graph-node, .scenario-flow-group, .scenario-graph-create-menu')) return
            setCreateMenu({ at: clientToCanvas(event.clientX, event.clientY) })
          }}
          onKeyDown={(event) => {
            if ((event.target as HTMLElement).closest('input, textarea, select')) return
            if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelection() }
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelection() }
            if (event.key === 'Escape') { setCreateMenu(null); setSelectedEdgeId(null) }
          }}
        >
          {scenario && graph.nodes.length === 0 ? (
            <div className="scenario-flow-empty">
              <BookOpen size={28} />
              <strong>{zh ? '这条剧情线还没有节点' : 'This storyline has no nodes'}</strong>
              <p>{zh ? '从左侧面板先放一个「开始」节点。' : 'Start with a Start node from the palette.'}</p>
            </div>
          ) : null}
          <div ref={canvasRef} className="scenario-flow-canvas scenario-graph-canvas" style={{ width: bounds.width, height: bounds.height, zoom }}>
            {groups.map((group) => (
              <div key={group.id} className={`scenario-flow-group color-${group.color}`} style={{ left: group.x, top: group.y, width: group.width, height: group.height }}>
                <div className="scenario-flow-group-header" onPointerDown={startGroupDrag(group)}>
                  {editingGroupId === group.id ? (
                    <input className="scenario-flow-inline-input" autoFocus value={editingGroupTitle}
                      onChange={(event) => setEditingGroupTitle(event.target.value)}
                      onBlur={() => { if (editingGroupTitle.trim()) onUpdateGroups(groups.map((item) => item.id === group.id ? { ...item, title: editingGroupTitle.trim() } : item)); setEditingGroupId(null) }}
                      onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); if (event.key === 'Escape') setEditingGroupId(null) }} />
                  ) : (
                    <strong onDoubleClick={(event) => { event.stopPropagation(); setEditingGroupId(group.id); setEditingGroupTitle(group.title) }}>{group.title}</strong>
                  )}
                  <div className="scenario-flow-group-tools">
                    <button type="button" className={`scenario-flow-color-dot color-${group.color}`} title={zh ? '切换颜色' : 'Cycle color'}
                      onClick={() => onUpdateGroups(groups.map((item) => item.id === group.id ? { ...item, color: GROUP_COLORS[(GROUP_COLORS.indexOf(item.color) + 1) % GROUP_COLORS.length] } : item))} />
                    <button type="button" title={zh ? '删除分组框' : 'Delete group'} onClick={() => onUpdateGroups(groups.filter((item) => item.id !== group.id))}><X size={12} /></button>
                  </div>
                </div>
                <div className="scenario-flow-group-resize" aria-hidden="true" onPointerDown={startGroupResize(group)} />
              </div>
            ))}

            <svg width={bounds.width} height={bounds.height} aria-hidden="true">
              <defs>
                <marker id="scenario-graph-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" /></marker>
              </defs>
              {edges.map(({ edge, d, className }) => (
                <g key={edge.id} className={`scenario-graph-edge ${className}${edge.id === selectedEdgeId ? ' selected' : ''}`}>
                  <path className="hit" d={d} onPointerDown={(event) => {
                    event.stopPropagation()
                    setSelectedEdgeId(edge.id === selectedEdgeId ? null : edge.id)
                    setCreateMenu(null)
                  }} />
                  <path className="line" d={d} markerEnd="url(#scenario-graph-arrow)" />
                </g>
              ))}
              {connecting && (
                <path className="scenario-graph-connecting" d={edgePath(connecting.start, connecting.current, Math.max(connecting.start.y, connecting.current.y) + 40).d} />
              )}
            </svg>

            {selectedEdge && (
              <div className="scenario-graph-edge-pill" style={{ left: selectedEdge.mid.x, top: selectedEdge.mid.y }}>
                <span>{nodeById.get(selectedEdge.edge.from.nodeId)?.title || selectedEdge.edge.from.nodeId} → {nodeById.get(selectedEdge.edge.to)?.title || selectedEdge.edge.to}</span>
                <button type="button" title={zh ? '断开此连线' : 'Disconnect'} onClick={() => { onChangeGraph(disconnectGraphEdge(graph, selectedEdge.edge.id)); setSelectedEdgeId(null) }}><X size={11} /></button>
              </div>
            )}

            {graph.nodes.map((node) => <GraphNodeCard
              key={node.id}
              node={node}
              position={positions[node.id]}
              texts={graphNodeRowTexts(node, textContext)}
              zh={zh}
              selected={node.id === selectedNodeId}
              dropTarget={connecting?.hoverId === node.id}
              canDrop={connecting ? canConnectGraph(graph, connecting.from, node.id) : false}
              issues={issuesByNode.get(node.id) ?? []}
              tokens={tokensByNode.get(node.id) ?? []}
              runCount={runCounts[node.id] ?? 0}
              elapsedSeconds={elapsedSeconds}
              connectedPorts={new Set(graph.edges.filter((edge) => edge.from.nodeId === node.id).map((edge) => edge.from.port))}
              onPointerDown={startNodeDrag(node.id)}
              onStartConnect={(port) => startConnect({ nodeId: node.id, port })}
            />)}

            {createMenu && (
              <div className="scenario-graph-create-menu" style={{ left: createMenu.at.x, top: createMenu.at.y }} onPointerDown={(event) => event.stopPropagation()}>
                <strong>{createMenu.from ? (zh ? '接什么节点？' : 'Connect to…') : (zh ? '新建节点' : 'New node')}</strong>
                {graphNodeKinds.filter((kind) => kind !== 'start' || (!createMenu.from && !hasStart)).map((kind) => (
                  <button type="button" key={kind} className={`kind-${kind}`} onClick={() => createNodeAt(kind, createMenu.at, createMenu.from)}>
                    <i aria-hidden="true" />{graphNodeKindLabel(kind, zh)}
                  </button>
                ))}
                <button type="button" className="cancel" onClick={() => setCreateMenu(null)}>{zh ? '取消' : 'Cancel'}</button>
              </div>
            )}
          </div>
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
  node, position, texts, zh, selected, dropTarget, canDrop, issues, tokens, runCount, elapsedSeconds, connectedPorts, onPointerDown, onStartConnect,
}: {
  node: WorldScenarioGraphNode
  position: Point
  texts: string[]
  zh: boolean
  selected: boolean
  dropTarget: boolean
  canDrop: boolean
  issues: WorldScenarioValidationIssue[]
  tokens: NonNullable<WorldScenarioRuntime['graphState']>['tokens']
  runCount: number
  elapsedSeconds?: number
  connectedPorts: Set<string>
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  onStartConnect: (port: string) => (event: ReactPointerEvent<HTMLButtonElement>) => void
}) => {
  const size = graphNodeGeometry(node)
  const hasError = issues.some((issue) => issue.severity === 'error')
  const classes = [
    'scenario-graph-node',
    `kind-${node.kind}`,
    selected ? 'selected' : '',
    tokens.length ? 'has-token' : '',
    dropTarget ? (canDrop ? 'drop-target' : 'drop-refused') : '',
    issues.length ? (hasError ? 'has-errors' : 'has-warnings') : '',
  ].filter(Boolean).join(' ')
  return (
    <div
      className={classes}
      id={`scenario-graph-node-${node.id}`}
      data-node-id={node.id}
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
      onPointerDown={onPointerDown}
    >
      {node.kind !== 'start' && <span className={`scenario-graph-input${dropTarget && canDrop ? ' active' : ''}`} style={{ top: size.inputY }} />}
      <header>
        <b>{graphNodeKindLabel(node.kind, zh)}</b>
        <strong title={node.title ?? node.id}>{node.title ?? ''}</strong>
        {runCount > 0 && <em title={zh ? '通过次数' : 'Times passed'}>×{runCount}</em>}
        {issues.length > 0 && <em className={hasError ? 'error' : 'warning'} title={issues.map((issue) => issue.code).join(', ')}>!{issues.length}</em>}
      </header>
      {tokens.length > 0 && (
        <span className="scenario-graph-token" title={tokens.map((token) => graphTokenStatusText(token, zh, elapsedSeconds)).join('\n')}>
          {graphTokenStatusText(tokens[0], zh, elapsedSeconds)}{tokens.length > 1 ? ` ×${tokens.length}` : ''}
        </span>
      )}
      {size.rows.map((row, index) => (
        <div key={row.port ?? `row-${index}`} className={`scenario-graph-row${row.port ? ' has-port' : ''}${row.port && altPorts.has(row.port) ? ' alt' : ''}`}
          style={{ top: row.y - graphNodeRowHeight / 2, height: graphNodeRowHeight }} title={texts[index]}>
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
      ))}
    </div>
  )
}
