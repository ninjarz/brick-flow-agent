import { useWorldFactionOptions } from './WorldFactionContext'
import { graphHistoryKey, useScenarioSplit, type GraphHistory } from './ScenarioStudioControls'
import { PanelRightClose, Settings2, SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { WorldEntity, WorldScenarioRuntime } from '../types/world'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import { scenarioAuthoredActions, validateWorldScenario, type WorldScenarioValidationIssue } from '../lib/worldScenarioValidation'
import { WorldScenarioGraphEditor } from './WorldScenarioGraphEditor'
import { WorldScenarioGraphInspector } from './WorldScenarioGraphInspector'
import {
  authoredScenarioGraph,
  deleteGraphNodes,
  duplicateGraphNode,
  layoutScenarioGraph,
  moveGraphNodes,
  replaceGraphNode,
} from '../lib/worldScenarioGraphAuthoring'
import { SWIMLANE_ACCENTS, crossAnchorsForLine, extractCrossScenarioLinks } from '../lib/worldScenarioCanvasLayout'
import { scenarioCampaignLabels } from '../lib/worldScenarioAuthoringOptions'
import type { GraphTextContext } from '../lib/worldScenarioGraphText'
import { ScenarioAreasEditor, type ScenarioAuthoringContext } from './WorldScenarioAuthoringControls'

type Props = {
  history?: GraphHistory
  playMode?: boolean
  passengerIds?: string[]
  scenarios: WorldScenarioRuntime[]
  entities: WorldEntity[]
  structures: BrickStructure[]
  bricks: PlacedBrick[]
  hiddenTargets: Array<{ kind: 'entity' | 'brick' | 'structure'; id: string }>
  llmConfigured: boolean
  locale: 'zh-CN' | 'en-US'
  canContinueStory: boolean
  onContinueStory: () => void
  onUpdateScenario: (scenario: WorldScenarioRuntime) => void
  onAddScenario: () => void
  onToggleScenarioEnabled: (scenarioId: string) => void
  onRestartScenario: (scenarioId: string) => void
  onDuplicateScenario: (scenarioId: string) => void
  onDeleteScenario: (scenarioId: string) => void
  onSetTargetVisibility: (target: { kind: 'entity' | 'brick' | 'structure'; id: string }, visible: boolean) => void
  /** Playtest a node graph storyline from one of its nodes. */
  onPlaytestStage?: (scenario: WorldScenarioRuntime, nodeId: string) => void
  /** World clock, for "waited N seconds" on graph nodes. */
  elapsedSeconds?: number
}

/**
 * Unified story studio: every storyline lives as a draggable, collapsible swimlane
 * inside one shared node-graph canvas, with cross-storyline dependency visualization.
 */
export const WorldScenarioEditor = ({
  history,
  playMode,
  passengerIds,
  scenarios,
  entities,
  structures,
  bricks,
  hiddenTargets,
  locale,
  canContinueStory,
  onContinueStory,
  onUpdateScenario,
  onAddScenario,
  onToggleScenarioEnabled,
  onRestartScenario,
  onDuplicateScenario,
  onDeleteScenario,
  onSetTargetVisibility,
  onPlaytestStage,
  elapsedSeconds,
}: Props) => {
  const zh = locale === 'zh-CN'
  const [inspectorTab, setInspectorTab] = useState<'node' | 'flow'>('node')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [selectedScenarioId, setSelectedScenarioId] = useState(() => (scenarios.find((item) => authoredScenarioGraph(item)) ?? scenarios[0])?.id ?? '')
  const [selectedNodeId, setSelectedNodeId] = useState('')
  const [focusRequest, setFocusRequest] = useState<{ scenarioId: string; nodeId?: string; seq: number } | undefined>()
  const pendingNewScenarioIds = useRef<Set<string> | null>(null)
  const scenarioIndex = scenarios.findIndex((item) => item.id === selectedScenarioId)
  const scenario = scenarioIndex >= 0 ? scenarios[scenarioIndex] : scenarios[0]
  const campaignLabel = inspectorOpen && scenario?.campaignId && scenarioCampaignLabels(scenarios, zh).get(scenario.campaignId)
  const activeAccent = SWIMLANE_ACCENTS[(scenarioIndex >= 0 ? scenarioIndex : 0) % SWIMLANE_ACCENTS.length]
  const graph = authoredScenarioGraph(scenario)
  const selectedNode = graph?.nodes.find((node) => node.id === selectedNodeId)

  useEffect(() => {
    if (scenarios.length === 0) {
      if (selectedScenarioId) setSelectedScenarioId('')
      return
    }
    if (!scenarios.some((item) => item.id === selectedScenarioId)) {
      setSelectedScenarioId(scenarios[0].id)
      setSelectedNodeId('')
    }
  }, [scenarios, selectedScenarioId])

  // Focus a newly created or duplicated storyline right after it appears.
  useEffect(() => {
    const before = pendingNewScenarioIds.current
    if (!before) return
    const created = scenarios.find((item) => !before.has(item.id))
    if (!created) return
    pendingNewScenarioIds.current = null
    setSelectedScenarioId(created.id)
    setSelectedNodeId('')
    setFocusRequest((current) => ({ scenarioId: created.id, seq: (current?.seq ?? 0) + 1 }))
  }, [scenarios])

  const addScenario = () => {
    pendingNewScenarioIds.current = new Set(scenarios.map((item) => item.id))
    onAddScenario()
  }
  const duplicateScenario = (scenarioId: string) => {
    pendingNewScenarioIds.current = new Set(scenarios.map((item) => item.id))
    onDuplicateScenario(scenarioId)
  }
  const patchScenarioById = (scenarioId: string, patch: Partial<WorldScenarioRuntime>) => {
    const target = scenarios.find((item) => item.id === scenarioId)
    if (!target) return
    onUpdateScenario({ ...target, ...patch, authoringVersion: Math.max(4, target.authoringVersion ?? 0) })
  }
  const patchScenario = (patch: Partial<WorldScenarioRuntime>) => {
    if (!scenario) return
    patchScenarioById(scenario.id, patch)
  }
  const resetAllLanesLayout = () => {
    const links = extractCrossScenarioLinks(scenarios, false)
    for (const item of scenarios) {
      const laidOut = moveGraphNodes(item.graph, layoutScenarioGraph(item.graph, crossAnchorsForLine(links, item.id)))
      onUpdateScenario({
        ...item,
        graph: laidOut,
        lanePosition: undefined,
        authoringVersion: Math.max(4, item.authoringVersion ?? 0),
      })
    }
  }

  const authoringContext: ScenarioAuthoringContext = useMemo(() => ({
    passengerIds,
    entities,
    structures,
    bricks,
    areas: scenarios.flatMap((item) => item.areas ?? []),
    scenarios,
    zh,
  }), [bricks, entities, passengerIds, scenarios, structures, zh])
  const hiddenTargetKeys = new Set(hiddenTargets.map((target) => `${target.kind}:${target.id}`))

  const issuesByScenarioId = useMemo(() => {
    const entityIds = entities.map((entity) => entity.id)
    const structureIds = structures.map((structure) => structure.id)
    const brickIds = bricks.map((brick) => brick.id)
    const essentialEntityIds = entities.filter((entity) => entity.essential).map((entity) => entity.id)
    const areaIds = scenarios.flatMap((item) => (item.areas ?? []).map((area) => area.id))
    const releasedEssentialIds = scenarios.flatMap((item) => scenarioAuthoredActions(item)
      .flatMap((action) => action.type === 'set-essential' && !action.essential ? [action.entityId] : []))
    const map: Record<string, WorldScenarioValidationIssue[]> = {}
    for (const item of scenarios) {
      map[item.id] = validateWorldScenario(item, { entityIds, structureIds, brickIds, essentialEntityIds, releasedEssentialIds, areaIds })
    }
    return map
  }, [bricks, entities, scenarios, structures])

  const factions = useWorldFactionOptions(zh ? 'zh-CN' : 'en-US')
  const graphTextContext: GraphTextContext = useMemo(() => ({
    zh,
    names: new Map<string, string>([
      ...factions.map(f => [f.id, f.name] as [string, string]),
      ...scenarios.map((item) => [item.id, item.title] as [string, string]),
      ...scenarios.flatMap((item) => (item.areas ?? []).map((area) => [area.id, area.name] as [string, string])),
      ...structures.map((structure) => [structure.id, structure.name] as [string, string]),
      ...scenarios.flatMap((item) => item.graph.nodes.flatMap((node) => node.title ? [[node.id, node.title] as [string, string]] : [])),
      ...entities.map((entity) => [entity.id, entity.name] as [string, string]),
    ]),
  }), [entities, factions, scenarios, structures, zh])

  const validationIssues = scenario ? (issuesByScenarioId[scenario.id] ?? []) : []
  const validationErrorCount = validationIssues.filter((issue) => issue.severity === 'error').length

  const studioRef = useRef<HTMLDivElement>(null)
  const split = useScenarioSplit(studioRef)
  return (
    <div ref={studioRef} tabIndex={-1} onKeyDown={e => graphHistoryKey(e, playMode ? undefined : history)}
      style={scenario && inspectorOpen && split.width !== null ? {gridTemplateColumns: `minmax(400px, 1fr) 12px ${split.width}px`} : undefined}
      className={`scenario-editor scenario-editor-studio${inspectorOpen && scenario ? (split.width === null ? ' scenario-split-compact' : '') : ' inspector-collapsed'}`}>
      <div className="scenario-studio-canvas">
        <WorldScenarioGraphEditor
          history={history}
          playMode={playMode}
          scenarios={scenarios}
          selectedScenarioId={scenario?.id ?? ''}
          selectedNodeId={selectedNodeId}
          issuesByScenarioId={issuesByScenarioId}
          textContext={graphTextContext}
          entities={entities}
          locale={locale}
          elapsedSeconds={elapsedSeconds}
          inspectorOpen={inspectorOpen}
          canContinueStory={canContinueStory}
          focusRequest={focusRequest}
          onToggleInspector={() => setInspectorOpen((open) => !open)}
          onContinueStory={onContinueStory}
          onSelectNode={(scenarioId, nodeId) => {
            if (scenarioId) setSelectedScenarioId(scenarioId)
            setSelectedNodeId(nodeId)
            if (nodeId) setInspectorTab('node')
          }}
          onOpenNode={(scenarioId, nodeId) => {
            setSelectedScenarioId(scenarioId)
            setSelectedNodeId(nodeId)
            setInspectorTab('node')
            setInspectorOpen(true)
          }}
          onSelectScenario={(scenarioId, openSettings) => {
            setSelectedScenarioId(scenarioId)
            setSelectedNodeId('')
            if (openSettings) {
              setInspectorTab('flow')
              setInspectorOpen(true)
            }
          }}
          onChangeScenarioGraph={(scenarioId, nextGraph, selectNodeId) => {
            patchScenarioById(scenarioId, { graph: nextGraph })
            setSelectedScenarioId(scenarioId)
            if (selectNodeId === undefined) return
            setSelectedNodeId(selectNodeId)
            if (selectNodeId) {
              setInspectorTab('node')
              setInspectorOpen(true)
            }
          }}
          onUpdateScenarioGroups={(scenarioId, groups) => patchScenarioById(scenarioId, { groups: groups.length ? groups : undefined })}
          onMoveScenarioLane={(scenarioId, lanePosition) => patchScenarioById(scenarioId, { lanePosition })}
          onResetAllLanesLayout={resetAllLanesLayout}
          onAddScenario={addScenario}
          onRenameScenario={(scenarioId, title) => patchScenarioById(scenarioId, { title })}
          onToggleScenarioEnabled={onToggleScenarioEnabled}
          onRestartScenario={onRestartScenario}
          onDuplicateScenario={duplicateScenario}
          onDeleteScenario={onDeleteScenario}
          onPlaytestNode={onPlaytestStage}
        />
      </div>
      {scenario && inspectorOpen && split.render(zh)}
      {scenario && inspectorOpen && (
      <aside className="scenario-studio-inspector" aria-label={zh ? '节点与剧情线检查器' : 'Node and storyline inspector'}>
        <header className="scenario-inspector-header">
          <div className="scenario-inspector-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={inspectorTab === 'node'} className={inspectorTab === 'node' ? 'active' : ''} onClick={() => setInspectorTab('node')}>
              <SlidersHorizontal size={13} />
              {zh ? '节点属性' : 'Node'}
            </button>
            <button type="button" role="tab" aria-selected={inspectorTab === 'flow'} className={inspectorTab === 'flow' ? 'active' : ''} onClick={() => setInspectorTab('flow')}>
              <Settings2 size={13} />
              {zh ? '剧情线设置' : 'Storyline'}
              {validationIssues.length > 0 && <b className={validationErrorCount > 0 ? 'error' : 'warning'}>{validationIssues.length}</b>}
            </button>
          </div>
          <button type="button" className="icon-button scenario-inspector-toggle" title={zh ? '收起右侧属性栏' : 'Collapse inspector'} aria-label={zh ? '收起右侧属性栏' : 'Collapse inspector'} onClick={() => setInspectorOpen(false)}>
            <PanelRightClose size={16} />
          </button>
        </header>
        <div className={`scenario-inspector-lane-bar accent-${activeAccent}`}>
          <i aria-hidden="true" />
          <strong title={scenario.title}>{scenario.title}</strong>
          {campaignLabel && <span title={campaignLabel}>{campaignLabel}</span>}
        </div>
        <div className="scenario-inspector-body">
            {inspectorTab === 'flow' ? (
              <>
                <div className="scenario-editor-grid">
                  <label>{zh ? '剧情线名称' : 'Storyline title'}<input value={scenario.title} onChange={(event) => patchScenario({ title: event.target.value })} /></label>
                  <label>{zh ? '流程简介' : 'Description'}<input value={scenario.description} onChange={(event) => patchScenario({ description: event.target.value })} /></label>
                  <label>{zh ? '演出优先级' : 'Playback priority'}<input type="number" min="-100" max="100" value={scenario.priority ?? 0} onChange={(event) => patchScenario({ priority: Math.max(-100, Math.min(100, Math.floor(Number(event.target.value) || 0))) })} /></label>
                  <label>{zh ? '互斥组（可选）' : 'Mutex group (optional)'}<input value={scenario.mutexGroup ?? ''} placeholder={zh ? '同组流程不会重复消费同一事件' : 'Same group shares event claims'} onChange={(event) => patchScenario({ mutexGroup: event.target.value || undefined })} /></label>
                  <label>{zh ? '战役组（可选）' : 'Campaign (optional)'}<input value={scenario.campaignId ?? ''} placeholder={zh ? '终止战役的结局会停掉同组剧情线' : 'Halting endings stop storylines of the same campaign'} onChange={(event) => patchScenario({ campaignId: event.target.value.trim() || undefined })} /></label>
                </div>
                <ScenarioAreasEditor areas={scenario.areas ?? []} structures={structures} zh={zh} onChange={(areas) => patchScenario({ areas: areas.length ? areas : undefined })} />
                <section className={`scenario-validation-summary${validationErrorCount > 0 ? ' has-errors' : ''}`} aria-live="polite">
                  <header>
                    <strong>{validationIssues.length === 0
                      ? (zh ? '剧情结构检查通过' : 'Scenario structure is valid')
                      : (zh ? `发现 ${validationIssues.length} 个创作问题` : `${validationIssues.length} authoring issue(s)`)}</strong>
                    {validationIssues.length > 0 && <small>{zh ? `${validationErrorCount} 个错误 · ${validationIssues.length - validationErrorCount} 个提醒` : `${validationErrorCount} error(s) · ${validationIssues.length - validationErrorCount} warning(s)`}</small>}
                  </header>
                  {validationIssues.length > 0 && (
                    <ol>
                      {validationIssues.map((issue, issueIndex) => (
                        <li className={issue.severity} key={`${issue.code}-${issue.stageIndex ?? 'scenario'}-${issue.branchIndex ?? ''}-${issue.referenceId ?? ''}-${issueIndex}`}>
                          {issue.nodeId
                            ? <a
                                href={`#scenario-graph-node-${scenario.id}-${issue.nodeId}`}
                                onClick={(event) => {
                                  event.preventDefault()
                                  setSelectedNodeId(issue.nodeId!)
                                  setInspectorTab('node')
                                  setFocusRequest((current) => ({ scenarioId: scenario.id, nodeId: issue.nodeId, seq: (current?.seq ?? 0) + 1 }))
                                }}
                              >
                                {formatValidationIssue(issue, scenario, zh)}
                              </a>
                            : <span>{formatValidationIssue(issue, scenario, zh)}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
                <div className="scenario-editor-section scenario-revealables">
                  <header><strong>{zh ? '场景对象显隐' : 'Scene object visibility'}</strong><small>{zh ? '所有剧情线共享此设置。隐藏对象在游玩时不显示、不碰撞、也不会执行 AI；可用场景上方的“显影”按钮查看和编辑幽灵。' : 'Shared across all storylines. Hidden objects do not render, collide, or run AI during play. Use Reveal above the scene to edit their ghosts.'}</small></header>
                  <div>
                    {entities.map((entity) => {
                      const hidden = hiddenTargetKeys.has(`entity:${entity.id}`)
                      return <button type="button" className={hidden ? 'hidden' : ''} key={entity.id} onClick={() => onSetTargetVisibility({ kind: 'entity', id: entity.id }, hidden)}>{entity.name}<small>{hidden ? (zh ? '隐藏' : 'Hidden') : (zh ? '显示' : 'Visible')}</small></button>
                    })}
                    {structures.map((structure) => {
                      const hidden = hiddenTargetKeys.has(`structure:${structure.id}`)
                      return <button type="button" className={hidden ? 'hidden' : ''} key={structure.id} onClick={() => onSetTargetVisibility({ kind: 'structure', id: structure.id }, hidden)}>{structure.name}<small>{hidden ? (zh ? '隐藏建筑' : 'Hidden structure') : (zh ? '显示建筑' : 'Visible structure')} · #{structure.id.slice(-5)}</small></button>
                    })}
                  </div>
                </div>
              </>
            ) : graph && selectedNode ? (
                <WorldScenarioGraphInspector
                  key={`${scenario.id}:${selectedNode.id}`}
                  scenario={scenario}
                  node={selectedNode}
                  context={authoringContext}
                  issues={validationIssues.filter((issue) => issue.nodeId === selectedNode.id).map((issue) => ({ severity: issue.severity, text: formatValidationIssue(issue, scenario, zh) }))}
                  tokens={(scenario.graphState?.tokens ?? []).filter((token) => token.nodeId === selectedNode.id)}
                  runCount={scenario.graphState?.nodeRunCounts[selectedNode.id] ?? 0}
                  elapsedSeconds={elapsedSeconds}
                  onChange={(node) => patchScenario({ graph: replaceGraphNode(graph, node) })}
                  onDelete={() => {
                    patchScenario({ graph: deleteGraphNodes(graph, [selectedNode.id]) })
                    setSelectedNodeId('')
                  }}
                  onDuplicate={() => {
                    const result = duplicateGraphNode(graph, selectedNode.id)
                    if (!result.nodeId) return
                    patchScenario({ graph: result.graph })
                    setSelectedNodeId(result.nodeId)
                  }}
                  onPlaytest={onPlaytestStage ? () => onPlaytestStage(scenario, selectedNode.id) : undefined}
                />
              ) : (
                <p className="scenario-graph-hint scenario-graph-empty-inspector">{zh
                  ? '点击任意泳道中的节点即可编辑。左侧可直接拖入节点到目标泳道，也可拖动泳道标题栏自由调整泳道位置。'
                  : 'Click any node in any swimlane to edit it. Drag nodes from the left rail into any lane, or drag a lane header to reposition it freely.'}</p>
              )}
        </div>
      </aside>
      )}
    </div>
  )
}

const formatValidationIssue = (
  issue: WorldScenarioValidationIssue,
  scenario: WorldScenarioRuntime,
  zh: boolean,
) => {
  const node = issue.nodeId ? scenario.graph.nodes.find((candidate) => candidate.id === issue.nodeId) : undefined
  const stageTitle = issue.nodeId ? node?.title || issue.nodeId : ''
  const location = stageTitle ? `${stageTitle}：` : ''
  const reference = issue.referenceId ? `“${issue.referenceId}”` : ''
  const messages: Record<WorldScenarioValidationIssue['code'], string> = zh ? {
    'duplicate-stage-id': `阶段 ID ${reference} 重复`,
    'duplicate-branch-id': `分支 ID ${reference} 重复`,
    'missing-stage': `找不到下一阶段 ${reference}`,
    'unreachable-stage': '无法从第一阶段到达',
    'cyclic-stage-flow': '剧情跳转形成循环；要重复执行，请把被跳回的节点设为可重复',
    'missing-entity': `引用的单位 ${reference} 不存在`,
    'missing-structure': `引用的建筑 ${reference} 不存在`,
    'missing-brick': `引用的积木 ${reference} 不存在`,
    'invalid-dialogue': '台词为空或显示时间不足 0.5 秒',
    'invalid-ai-config': 'AI 节点缺少有效指令，或对白数量超出 1–6 句',
    'missing-ai-fallback': `AI 抉择节点缺少有效的保底分支 ${reference}`,
    'empty-flow': '流程至少需要一个节点',
    'duplicate-dialogue-id': `台词 ID ${reference} 重复`,
    'invalid-action-delay': '行为等待时间必须在 0–120 秒之间',
    'missing-branch-target': `分支 ${reference} 既没有下一节点，也没有标记为结束剧情线`,
    'missing-area': `引用的剧情区域 ${reference} 不存在`,
    'missing-definition': `引用的角色原型 ${reference} 不存在`,
    'missing-clue-source': `线索 ${reference} 没有任何节点授予`,
    'defeated-essential-target': `${reference} 是重要角色，不会被击败；先用「开关保护」关闭保护，或改用「倒地」触发`,
    'invalid-trigger': '触发缺少必要参数（血量阈值需要目标和 0–1 的阈值，计时需要秒数）',
    'unbounded-repeatable': '可重复节点没有次数上限也没有冷却，可能每帧重复触发',
    'command-after-hide': `同一列动作里先隐藏了 ${reference}，之后对它的命令会被拒绝`,
    'graph-start-count': `剧情线需要恰好一个开始节点（现在有 ${reference} 个）`,
    'duplicate-node-id': `节点 ID ${reference} 重复`,
    'duplicate-case-id': `情况 / 选项 ID ${reference} 重复`,
    'graph-missing-node': `连线指向不存在的节点 ${reference}`,
    'graph-missing-port': `连线从不存在的出口 ${reference} 出发`,
    'graph-unreachable-node': '从开始节点走不到这里',
    'graph-instant-cycle': '这个环上没有等待、对话或延迟节点，会在一瞬间无限循环',
    'graph-single-input-join': '汇合节点只有一个入口，起不到汇合作用',
    'graph-empty-wait': '等待节点至少需要一个情况',
    'graph-check-without-else': '判断节点的「否则」没有连线，所有情况都不成立时这条路会停下',
    'graph-outcome-continues': '结局节点后面还有连线，但没有开启「继续」，后面的节点不会执行',
  } : {
    'duplicate-stage-id': `Duplicate stage ID ${reference}`,
    'duplicate-branch-id': `Duplicate branch ID ${reference}`,
    'missing-stage': `Next stage ${reference} does not exist`,
    'unreachable-stage': 'Cannot be reached from the first stage',
    'cyclic-stage-flow': 'Stage flow contains a cycle; mark the re-entered stage as repeatable to allow it',
    'missing-entity': `Referenced entity ${reference} does not exist`,
    'missing-structure': `Referenced structure ${reference} does not exist`,
    'missing-brick': `Referenced brick ${reference} does not exist`,
    'invalid-dialogue': 'Dialogue is empty or shorter than 0.5 seconds',
    'invalid-ai-config': 'AI node needs a valid instruction and a 1–6 line limit',
    'missing-ai-fallback': `AI choice node needs a valid fallback branch ${reference}`,
    'empty-flow': 'A flow needs at least one node',
    'duplicate-dialogue-id': `Duplicate dialogue ID ${reference}`,
    'invalid-action-delay': 'Action delay must be between 0 and 120 seconds',
    'missing-branch-target': `Branch ${reference} has no next stage and is not marked as ending the storyline`,
    'missing-area': `Referenced scenario area ${reference} does not exist`,
    'missing-definition': `Referenced character definition ${reference} does not exist`,
    'missing-clue-source': `No stage grants clue ${reference}`,
    'defeated-essential-target': `${reference} is essential and cannot be defeated; turn protection off first or use a downed trigger`,
    'invalid-trigger': 'Trigger is missing parameters (health thresholds need a target and a 0–1 ratio, timers need seconds)',
    'unbounded-repeatable': 'Repeatable stage has neither a run limit nor a cooldown and may fire every frame',
    'command-after-hide': `${reference} is hidden earlier in the same action list, so commands to it are rejected`,
    'graph-start-count': `A storyline needs exactly one start node (found ${reference})`,
    'duplicate-node-id': `Duplicate node ID ${reference}`,
    'duplicate-case-id': `Duplicate case / choice ID ${reference}`,
    'graph-missing-node': `A connection points to a missing node ${reference}`,
    'graph-missing-port': `A connection leaves from a missing port ${reference}`,
    'graph-unreachable-node': 'Cannot be reached from the start node',
    'graph-instant-cycle': 'This loop has no wait, dialogue or delay node and would repeat forever in one instant',
    'graph-single-input-join': 'Join node has only one input and joins nothing',
    'graph-empty-wait': 'A wait node needs at least one case',
    'graph-check-without-else': 'The check node’s “otherwise” port is not connected; the path stops when no case holds',
    'graph-outcome-continues': 'The outcome node has outgoing connections but “continue” is off, so they never run',
  }
  return `${location}${messages[issue.code]}`
}
