import { BookOpen, Copy, GitBranch, PanelRightClose, PanelRightOpen, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { WorldScenarioRuntime } from '../types/world'
import type { WorldScenarioValidationIssue } from '../lib/worldScenarioValidation'

type Props = {
  scenarios: WorldScenarioRuntime[]
  issuesByScenarioId: Record<string, WorldScenarioValidationIssue[]>
  selectedScenarioId: string
  locale: 'zh-CN' | 'en-US'
  inspectorOpen: boolean
  canContinueStory: boolean
  onToggleInspector: () => void
  onContinueStory: () => void
  /** Selects a storyline and shows its settings. */
  onSelect: (scenarioId: string) => void
  onOpenGraph: (scenarioId: string) => void
  onAddScenario: () => void
  onToggleEnabled: (scenarioId: string) => void
  onRestart: (scenarioId: string) => void
  onDuplicate: (scenarioId: string) => void
  onDelete: (scenarioId: string) => void
}

/**
 * All storylines of the world. Every storyline is authored as a node graph.
 */
export const WorldScenarioStorylineList = ({
  scenarios, issuesByScenarioId, selectedScenarioId, locale, inspectorOpen, canContinueStory,
  onToggleInspector, onContinueStory, onSelect, onOpenGraph, onAddScenario, onToggleEnabled, onRestart, onDuplicate, onDelete,
}: Props) => {
  const zh = locale === 'zh-CN'
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  return (
    <section className="scenario-flow-map scenario-storyline-list" aria-label={zh ? '全部剧情线' : 'All storylines'}>
      <header className="scenario-flow-studio-header">
        <div className="scenario-flow-topbar">
          <div className="scenario-flow-heading">
            <strong><GitBranch size={15} />{zh ? '全部剧情线' : 'All storylines'}</strong>
            <span className="scenario-flow-count-badge">{zh ? `${scenarios.length} 条` : `${scenarios.length}`}</span>
          </div>
          <div className="scenario-flow-primary-actions">
            <button type="button" onClick={onAddScenario}><Plus size={13} />{zh ? '新建剧情线' : 'New storyline'}</button>
            <button type="button" className="scenario-flow-cta" disabled={!canContinueStory} onClick={onContinueStory}><Play size={13} />{zh ? '进入剧情对话' : 'Dialogue'}</button>
            <button type="button" className={`scenario-inspector-toggle${inspectorOpen ? ' active' : ''}`} onClick={onToggleInspector}>
              {inspectorOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}{zh ? '属性' : 'Inspector'}
            </button>
          </div>
        </div>
      </header>

      <div className="scenario-storyline-items">
        {scenarios.length === 0 && (
          <div className="scenario-flow-empty">
            <BookOpen size={28} />
            <strong>{zh ? '当前还没有剧情线' : 'No storylines yet'}</strong>
            <p>{zh ? '新建一条剧情线，用节点图编排触发、对话、动作和结局。' : 'Create a storyline and author its triggers, dialogue, actions and endings as a node graph.'}</p>
            <button type="button" className="primary" onClick={onAddScenario}><Plus size={14} />{zh ? '新建剧情线' : 'New storyline'}</button>
          </div>
        )}
        {scenarios.map((scenario) => {
          const { graph } = scenario
          const issues = issuesByScenarioId[scenario.id] ?? []
          const errors = issues.filter((issue) => issue.severity === 'error').length
          const nodeTitle = (id: string) => graph.nodes.find((node) => node.id === id)?.title || id
          const finished = Boolean(scenario.graphState?.ended)
          const status = scenario.haltedAtSeconds !== undefined
            ? (zh ? '已终止' : 'Halted')
            : scenario.enabled === false ? (zh ? '未启用' : 'Paused')
              : finished ? (zh ? '已完成' : 'Completed') : (zh ? '进行中' : 'Running')
          const where = scenario.graphState?.tokens.length
            ? (zh ? `当前：${[...new Set(scenario.graphState.tokens.map((token) => nodeTitle(token.nodeId)))].join('、')}` : `Now at: ${[...new Set(scenario.graphState.tokens.map((token) => nodeTitle(token.nodeId)))].join(', ')}`)
            : finished ? (zh ? '已走完' : 'Finished') : (zh ? '尚未开始' : 'Not started')
          const confirmingDelete = confirmDeleteId === scenario.id
          return (
            <article
              key={scenario.id}
              className={`scenario-storyline-card${scenario.id === selectedScenarioId ? ' selected' : ''}${scenario.enabled === false ? ' paused' : ''}`}
              onClick={() => onSelect(scenario.id)}
            >
              <header>
                <strong>{scenario.title}</strong>
                <span className="scenario-storyline-kind graph">{zh ? `节点图 · ${graph.nodes.length}` : `Graph · ${graph.nodes.length}`}</span>
                <span className="scenario-flow-count-badge">{status}</span>
                {issues.length > 0 && <span className={`scenario-flow-count-badge ${errors ? 'error' : 'warning'}`}>{errors ? (zh ? `${errors} 个错误` : `${errors} errors`) : (zh ? `${issues.length} 个提醒` : `${issues.length} warnings`)}</span>}
                {scenario.outcomeId && <span className="scenario-flow-lane-outcome">{scenario.outcomeLocked ? '🔒 ' : ''}{zh ? '结局' : 'Outcome'} · {scenario.outcomeId}</span>}
              </header>
              {scenario.description && <p>{scenario.description}</p>}
              {where && <small className="scenario-storyline-where">{where}</small>}
              <footer onClick={(event) => event.stopPropagation()}>
                <button type="button" className="primary" onClick={() => onOpenGraph(scenario.id)}><GitBranch size={13} />{zh ? '打开节点图' : 'Open graph'}</button>
                <button type="button" onClick={() => onToggleEnabled(scenario.id)}>
                  {scenario.enabled === false ? <Play size={13} /> : <Pause size={13} />}{scenario.enabled === false ? (zh ? '启用' : 'Enable') : (zh ? '暂停' : 'Pause')}
                </button>
                <button type="button" onClick={() => onRestart(scenario.id)}><RotateCcw size={13} />{zh ? '重开' : 'Restart'}</button>
                <button type="button" onClick={() => onDuplicate(scenario.id)}><Copy size={13} />{zh ? '复制' : 'Duplicate'}</button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    if (!confirmingDelete) {
                      setConfirmDeleteId(scenario.id)
                      return
                    }
                    setConfirmDeleteId(null)
                    onDelete(scenario.id)
                  }}
                >
                  <Trash2 size={13} />{confirmingDelete ? (zh ? '确认删除' : 'Confirm') : (zh ? '删除' : 'Delete')}
                </button>
              </footer>
            </article>
          )
        })}
      </div>
    </section>
  )
}
