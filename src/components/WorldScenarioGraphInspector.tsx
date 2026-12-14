import { Copy, Play, Plus, Trash2 } from 'lucide-react'
import type {
  WorldScenarioAiConfig,
  WorldScenarioGraphNode,
  WorldScenarioGraphToken,
  WorldScenarioRuntime,
} from '../types/world'
import { graphNodeKindLabel, nextGraphCaseId } from '../lib/worldScenarioGraphAuthoring'
import {
  ScenarioConditionEditor,
  ScenarioDialogueLinesEditor,
  ScenarioSingleActionEditor,
  ScenarioTriggerEditor,
  type ScenarioAuthoringContext,
} from './WorldScenarioAuthoringControls'
import { graphTokenStatusText as tokenText } from '../lib/worldScenarioGraphText'

const num = (value: string, min: number, max: number, fallback = 0) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback
}

type WaitNode = Extract<WorldScenarioGraphNode, { kind: 'wait' }>
type CheckNode = Extract<WorldScenarioGraphNode, { kind: 'check' }>
type DialogueNode = Extract<WorldScenarioGraphNode, { kind: 'dialogue' }>

type Props = {
  scenario: WorldScenarioRuntime
  node: WorldScenarioGraphNode
  context: ScenarioAuthoringContext
  /** Already formatted validation messages for this node. */
  issues: Array<{ severity: 'error' | 'warning'; text: string }>
  tokens: WorldScenarioGraphToken[]
  runCount: number
  elapsedSeconds?: number
  onChange: (node: WorldScenarioGraphNode) => void
  onDelete: () => void
  onDuplicate: () => void
  onPlaytest?: () => void
}

const moveItem = <T,>(items: T[], index: number, delta: number) => {
  const target = index + delta
  if (target < 0 || target >= items.length) return items
  const next = [...items]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

const CaseTools = ({ index, count, zh, onMove, onDelete }: { index: number; count: number; zh: boolean; onMove: (delta: number) => void; onDelete: () => void }) => (
  <span className="scenario-graph-case-tools">
    <button type="button" className="icon-button" title={zh ? '上移（优先检查）' : 'Move up (checked first)'} disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
    <button type="button" className="icon-button" title={zh ? '下移' : 'Move down'} disabled={index === count - 1} onClick={() => onMove(1)}>↓</button>
    <button type="button" className="icon-button" title={zh ? '删除（连线一起删除）' : 'Delete (and its connections)'} onClick={onDelete}><Trash2 size={13} /></button>
  </span>
)

const WaitFields = ({ node, context, scenarioId, onChange }: { node: WaitNode; context: ScenarioAuthoringContext; scenarioId: string; onChange: (node: WaitNode) => void }) => {
  const { zh, entities } = context
  return <>
    <p className="scenario-graph-hint">{zh
      ? '每个情况一个出口。第一个满足的情况从它的出口出去，其余情况作废（互斥）；同时满足时取最新的事件。'
      : 'One port per case. The first case that matches leaves through its port; the others are dropped (mutually exclusive).'}</p>
    {node.cases.map((item, index) => (
      <details className="scenario-graph-case" key={item.id} open>
        <summary>
          <strong>{item.label || (zh ? `情况 ${index + 1}` : `Case ${index + 1}`)}</strong>
          <CaseTools index={index} count={node.cases.length} zh={zh}
            onMove={(delta) => onChange({ ...node, cases: moveItem(node.cases, index, delta) })}
            onDelete={() => onChange({ ...node, cases: node.cases.filter((candidate) => candidate.id !== item.id) })} />
        </summary>
        <div className="scenario-graph-trigger-fields">
          <label>{zh ? '出口名称（可选）' : 'Port name (optional)'}
            <input value={item.label ?? ''} onChange={(event) => onChange({ ...node, cases: node.cases.map((candidate) => candidate.id === item.id ? { ...candidate, label: event.target.value || undefined } : candidate) })} />
          </label>
          <ScenarioTriggerEditor trigger={item.trigger} context={context} currentScenarioId={scenarioId}
            onChange={(trigger) => onChange({ ...node, cases: node.cases.map((candidate) => candidate.id === item.id ? { ...candidate, trigger } : candidate) })} />
        </div>
      </details>
    ))}
    <button type="button" onClick={() => onChange({ ...node, cases: [...node.cases, { id: nextGraphCaseId(node), trigger: { eventType: 'interaction', ...(entities[0] ? { actorId: entities[0].id } : {}) } }] })}>
      <Plus size={13} />{zh ? '添加情况' : 'Add case'}
    </button>
    <details className="scenario-trigger-advanced" open={node.timeoutSeconds !== undefined || Boolean(node.cooldownSeconds)}>
      <summary>{zh ? '超时与冷却' : 'Timeout and cooldown'}</summary>
      <div className="scenario-inspector-detail-fields">
        <label className="scenario-graph-toggle">
          <span><input type="checkbox" checked={node.timeoutSeconds !== undefined} onChange={(event) => onChange({ ...node, timeoutSeconds: event.target.checked ? 30 : undefined })} />{zh ? '超时出口' : 'Timeout port'}</span>
          {node.timeoutSeconds !== undefined && (
            <small><input type="number" min="0" max="3600" value={node.timeoutSeconds} onChange={(event) => onChange({ ...node, timeoutSeconds: num(event.target.value, 0, 3600, 30) })} />{zh ? '秒内没有情况满足就走「超时」' : 's without a match → "timeout"'}</small>
          )}
        </label>
        <label>{zh ? '冷却（再次进入后多少秒内的事件不算）' : 'Cooldown on re-entry (seconds)'}
          <input type="number" min="0" max="3600" value={node.cooldownSeconds ?? 0} onChange={(event) => onChange({ ...node, cooldownSeconds: num(event.target.value, 0, 3600) || undefined })} />
        </label>
      </div>
    </details>
  </>
}

const CheckFields = ({ node, context, scenarioId, onChange }: { node: CheckNode; context: ScenarioAuthoringContext; scenarioId: string; onChange: (node: CheckNode) => void }) => {
  const { zh } = context
  return <>
    <p className="scenario-graph-hint">{zh
      ? '不等事件，立即从上到下检查，走第一个成立的情况；都不成立走「否则」。没有条件的情况总是成立。'
      : 'Checked immediately, top to bottom; the first case that holds wins, otherwise "otherwise". A case without conditions always holds.'}</p>
    {node.cases.map((item, index) => (
      <details className="scenario-graph-case" key={item.id} open>
        <summary>
          <strong>{item.label || (zh ? `情况 ${index + 1}` : `Case ${index + 1}`)}</strong>
          <CaseTools index={index} count={node.cases.length} zh={zh}
            onMove={(delta) => onChange({ ...node, cases: moveItem(node.cases, index, delta) })}
            onDelete={() => onChange({ ...node, cases: node.cases.filter((candidate) => candidate.id !== item.id) })} />
        </summary>
        <label>{zh ? '出口名称（可选）' : 'Port name (optional)'}
          <input value={item.label ?? ''} onChange={(event) => onChange({ ...node, cases: node.cases.map((candidate) => candidate.id === item.id ? { ...candidate, label: event.target.value || undefined } : candidate) })} />
        </label>
        <ScenarioConditionEditor group={item.conditions} context={context} currentScenarioId={scenarioId}
          onChange={(conditions) => onChange({ ...node, cases: node.cases.map((candidate) => candidate.id === item.id ? { ...candidate, conditions: conditions ?? { mode: 'all', conditions: [] } } : candidate) })} />
      </details>
    ))}
    <button type="button" onClick={() => onChange({ ...node, cases: [...node.cases, { id: nextGraphCaseId(node), conditions: { mode: 'all', conditions: [] } }] })}>
      <Plus size={13} />{zh ? '添加情况' : 'Add case'}
    </button>
  </>
}

const DialogueFields = ({ node, context, onChange }: { node: DialogueNode; context: ScenarioAuthoringContext; onChange: (node: DialogueNode) => void }) => {
  const { zh, entities } = context
  const mode = node.ai?.mode ?? 'authored'
  const setMode = (value: string) => {
    if (value === 'authored') {
      const { ai: _ai, choices: _choices, fallbackChoiceId: _fallback, ...rest } = node
      void _ai; void _choices; void _fallback
      onChange(rest)
      return
    }
    const ai: WorldScenarioAiConfig = { instruction: '', ...node.ai, mode: value as WorldScenarioAiConfig['mode'] }
    if (value === 'dialogue') {
      const { choices: _choices, fallbackChoiceId: _fallback, ...rest } = node
      void _choices; void _fallback
      onChange({ ...rest, ai })
      return
    }
    const choices = node.choices?.length ? node.choices : [
      { id: 'c1', label: zh ? '选项一' : 'Option 1' },
      { id: 'c2', label: zh ? '选项二' : 'Option 2' },
    ]
    onChange({ ...node, ai, choices, fallbackChoiceId: node.fallbackChoiceId ?? choices[0].id })
  }
  const patchAi = (patch: Partial<WorldScenarioAiConfig>) => node.ai && onChange({ ...node, ai: { ...node.ai, ...patch } })
  return <>
    <section className="scenario-graph-section">
      <header><strong>{zh ? '台词' : 'Lines'}</strong><small>{zh ? '按顺序演出，最后一句播完后往下走。' : 'Played in order; continues after the last line.'}</small></header>
      <ScenarioDialogueLinesEditor lines={node.lines} context={context} idPrefix={node.id} onChange={(lines) => onChange({ ...node, lines })} />
    </section>
    <section className="scenario-graph-section">
      <header><strong>{zh ? 'AI' : 'AI'}</strong><small>{zh ? 'AI 只写台词，或在列出的选项里选一个出口；没有 AI 时用上面的台词和保底选项。' : 'AI only writes lines or picks one of the listed ports; without AI the lines above and the fallback are used.'}</small></header>
      <label>{zh ? '模式' : 'Mode'}
        <select value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="authored">{zh ? '固定台词' : 'Authored lines'}</option>
          <option value="dialogue">{zh ? 'AI 生成台词' : 'AI writes lines'}</option>
          <option value="choice">{zh ? 'AI 选择出口' : 'AI picks a port'}</option>
        </select>
      </label>
      {node.ai && <>
        <label>{zh ? '给 AI 的指示' : 'Instruction'}
          <textarea rows={3} value={node.ai.instruction} onChange={(event) => patchAi({ instruction: event.target.value })} />
        </label>
        <fieldset className="scenario-graph-speakers">
          <legend>{zh ? '可以说话的角色（不选 = 剧情线演员）' : 'Speakers (none = storyline cast)'}</legend>
          {entities.map((entity) => (
            <label key={entity.id}><input type="checkbox" checked={node.ai?.speakerIds?.includes(entity.id) ?? false} onChange={(event) => {
              const current = node.ai?.speakerIds ?? []
              const speakerIds = event.target.checked ? [...current, entity.id] : current.filter((id) => id !== entity.id)
              patchAi({ speakerIds: speakerIds.length ? speakerIds : undefined })
            }} />{entity.name}</label>
          ))}
        </fieldset>
        <label>{zh ? '最多几句' : 'Max lines'}
          <input type="number" min="1" max="6" value={node.ai.maxDialogueLines ?? 3} onChange={(event) => patchAi({ maxDialogueLines: num(event.target.value, 1, 6, 3) })} />
        </label>
      </>}
      {node.ai?.mode === 'choice' && <>
        {(node.choices ?? []).map((choice, index) => (
          <details className="scenario-graph-case" key={choice.id} open={index < 2}>
            <summary>
              <strong>{choice.label || choice.id}</strong>
              <CaseTools index={index} count={node.choices?.length ?? 0} zh={zh}
                onMove={(delta) => onChange({ ...node, choices: moveItem(node.choices ?? [], index, delta) })}
                onDelete={() => {
                  const choices = (node.choices ?? []).filter((candidate) => candidate.id !== choice.id)
                  onChange({ ...node, choices, fallbackChoiceId: node.fallbackChoiceId === choice.id ? choices[0]?.id : node.fallbackChoiceId })
                }} />
            </summary>
            <label>{zh ? '出口名称' : 'Port name'}
              <input value={choice.label} onChange={(event) => onChange({ ...node, choices: node.choices?.map((candidate) => candidate.id === choice.id ? { ...candidate, label: event.target.value } : candidate) })} />
            </label>
            <label>{zh ? '什么时候选它（给 AI）' : 'When to pick it (for the AI)'}
              <textarea rows={2} value={choice.aiGuidance ?? ''} onChange={(event) => onChange({ ...node, choices: node.choices?.map((candidate) => candidate.id === choice.id ? { ...candidate, aiGuidance: event.target.value || undefined } : candidate) })} />
            </label>
            <ScenarioDialogueLinesEditor lines={choice.lines ?? []} context={context} idPrefix={`${node.id}-${choice.id}`}
              addLabel={zh ? '添加这个选项的固定台词' : 'Add a line for this option'}
              onChange={(lines) => onChange({ ...node, choices: node.choices?.map((candidate) => candidate.id === choice.id ? { ...candidate, lines: lines.length ? lines : undefined } : candidate) })} />
          </details>
        ))}
        <button type="button" onClick={() => {
          const id = nextGraphCaseId(node)
          onChange({ ...node, choices: [...(node.choices ?? []), { id, label: zh ? `选项 ${(node.choices?.length ?? 0) + 1}` : `Option ${(node.choices?.length ?? 0) + 1}` }] })
        }}><Plus size={13} />{zh ? '添加选项' : 'Add option'}</button>
        <label>{zh ? '保底选项（AI 关闭或答非所问时）' : 'Fallback option'}
          <select value={node.fallbackChoiceId ?? ''} onChange={(event) => onChange({ ...node, fallbackChoiceId: event.target.value || undefined })}>
            <option value="">{zh ? '无（走「默认」出口）' : 'None (use "default")'}</option>
            {(node.choices ?? []).map((choice) => <option key={choice.id} value={choice.id}>{choice.label || choice.id}</option>)}
          </select>
        </label>
      </>}
    </section>
  </>
}


export const WorldScenarioGraphInspector = ({
  scenario, node, context, issues, tokens, runCount, elapsedSeconds, onChange, onDelete, onDuplicate, onPlaytest,
}: Props) => {
  const { zh } = context
  return (
    <div className="scenario-graph-inspector">
      <header className="scenario-graph-inspector-title">
        <span className={`scenario-graph-kind kind-${node.kind}`}>{graphNodeKindLabel(node.kind, zh)}</span>
        <input value={node.title ?? ''} aria-label={zh ? '节点标题' : 'Node title'} placeholder={zh ? '节点标题（可选）' : 'Node title (optional)'}
          onChange={(event) => onChange({ ...node, title: event.target.value || undefined })} />
        <details className="scenario-node-reference">
          <summary>{zh ? '节点引用 ID' : 'Node reference ID'}</summary>
          <code>{node.id}</code>
        </details>
      </header>

      {(tokens.length > 0 || runCount > 0) && (
        <p className="scenario-graph-runtime">
          {tokens.map((token) => <span key={token.id} className="token">● {tokenText(token, zh, elapsedSeconds)}</span>)}
          {runCount > 0 && <span>{zh ? `已通过 ${runCount} 次` : `Passed ${runCount}×`}</span>}
        </p>
      )}

      {issues.length > 0 && (
        <ul className="scenario-graph-issues">
          {issues.map((issue, index) => <li key={index} className={issue.severity}>{issue.text}</li>)}
        </ul>
      )}

      <div className="scenario-editor-section scenario-graph-fields">
        {node.kind === 'start' && <p className="scenario-graph-hint">{zh
          ? '剧情线启用时，从这里放出第一个令牌。每条剧情线只能有一个开始节点。'
          : 'Releases the first token when the storyline is enabled. One per storyline.'}</p>}
        {node.kind === 'wait' && (
          <label>{zh ? '目标说明（玩家看到的当前目标）' : 'Objective (shown to the player)'}
            <textarea rows={2} value={node.description ?? ''} onChange={(event) => onChange({ ...node, description: event.target.value || undefined })} />
          </label>
        )}
        {node.kind === 'wait' && <WaitFields node={node} context={context} scenarioId={scenario.id} onChange={onChange} />}
        {node.kind === 'check' && <CheckFields node={node} context={context} scenarioId={scenario.id} onChange={onChange} />}
        {node.kind === 'dialogue' && <DialogueFields node={node} context={context} onChange={onChange} />}
        {node.kind === 'action' && <>
          <p className="scenario-graph-hint">{zh ? '执行一个行为，然后立即往下走。要做多件事，就把动作节点串起来，或从一个出口连到多个节点同时执行。' : 'Runs one action, then continues. Chain action nodes, or connect one port to several nodes to run them at once.'}</p>
          <ScenarioSingleActionEditor action={node.action} context={context} onChange={(action) => onChange({ ...node, action })} />
        </>}
        {node.kind === 'delay' && (
          <label>{zh ? '等待秒数' : 'Seconds'}
            <input type="number" min="0" max="3600" step="0.5" value={node.seconds} onChange={(event) => onChange({ ...node, seconds: num(event.target.value, 0, 3600, 3) })} />
          </label>
        )}
        {node.kind === 'join' && <>
          <p className="scenario-graph-hint">{zh ? '把并行的几条路收回来。' : 'Brings parallel paths back together.'}</p>
          <label>{zh ? '什么时候放行' : 'Continue when'}
            <select value={node.mode} onChange={(event) => onChange({ ...node, mode: event.target.value as 'all' | 'any', ...(event.target.value === 'all' ? { cancelOthers: undefined } : {}) })}>
              <option value="all">{zh ? '所有入口都到达' : 'Every input arrived'}</option>
              <option value="any">{zh ? '任一入口到达' : 'Any input arrives'}</option>
            </select>
          </label>
          {node.mode === 'any' && (
            <label className="scenario-graph-toggle"><span><input type="checkbox" checked={node.cancelOthers ?? false} onChange={(event) => onChange({ ...node, cancelOthers: event.target.checked || undefined })} />{zh ? '放行时取消其余还在路上的路' : 'Cancel the other paths'}</span></label>
          )}
        </>}
        {node.kind === 'outcome' && <>
          <label>{zh ? '结局 ID' : 'Outcome ID'}
            <input value={node.outcomeId} onChange={(event) => onChange({ ...node, outcomeId: event.target.value.trim() || node.outcomeId })} />
          </label>
          <label className="scenario-graph-toggle"><span><input type="checkbox" checked={node.lock !== false} onChange={(event) => onChange({ ...node, lock: event.target.checked })} />{zh ? '锁定（之后不再被改写）' : 'Lock (cannot be overwritten)'}</span></label>
          <label className="scenario-graph-toggle"><span><input type="checkbox" checked={node.haltCampaign ?? false} onChange={(event) => onChange({ ...node, haltCampaign: event.target.checked || undefined })} />{zh ? '终止整个战役组' : 'Halt the whole campaign'}</span></label>
          <label className="scenario-graph-toggle"><span><input type="checkbox" checked={node.endStoryline === false} onChange={(event) => onChange({ ...node, endStoryline: event.target.checked ? false : undefined })} />{zh ? '继续（不结束剧情线，出现「继续」出口）' : 'Continue (keep the storyline running)'}</span></label>
        </>}
      </div>

      <footer className="scenario-graph-inspector-actions">
        {onPlaytest && <button type="button" onClick={onPlaytest}><Play size={13} />{zh ? '从这里试演' : 'Playtest from here'}</button>}
        <button type="button" onClick={onDuplicate}><Copy size={13} />{zh ? '复制' : 'Duplicate'}</button>
        <button type="button" className="danger" onClick={onDelete}><Trash2 size={13} />{zh ? '删除节点' : 'Delete node'}</button>
      </footer>
    </div>
  )
}
