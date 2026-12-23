/**
 * One-line texts drawn on node graph cards (docs/world_scenario_node_graph_design_zh.md 5.1):
 * nodes are readable without opening the inspector.
 */
import type {
  WorldEntityCommand,
  WorldScenarioAction,
  WorldScenarioCondition,
  WorldScenarioConditionGroup,
  WorldScenarioGraphNode,
  WorldScenarioGraphToken,
  WorldScenarioTrigger,
  WorldTargetRef,
} from '../types/world'
import { scenarioTriggerLabel } from './worldScenarioAuthoringOptions'
import { graphNodeGeometry } from './worldScenarioGraphAuthoring'

export type GraphTextContext = {
  zh: boolean
  /** Entity, structure, area and storyline names by id. */
  names: Map<string, string>
}

const nameOf = (context: GraphTextContext, id: string | undefined, fallback?: string) => (
  id ? context.names.get(id) ?? id : fallback ?? (context.zh ? '任何人' : 'anyone')
)

const targetName = (context: GraphTextContext, target: WorldTargetRef) => (
  target.kind === 'waypoint' ? (context.zh ? '坐标点' : 'a point') : nameOf(context, target.id)
)

const commandName = (type: WorldEntityCommand['type'] | undefined, zh: boolean) => type ? ({
  attack: zh ? '攻击' : 'attack', interact: zh ? '交谈' : 'talk', follow: zh ? '跟随' : 'follow', guard: zh ? '守卫' : 'guard',
  move: zh ? '移动' : 'move', patrol: zh ? '巡逻' : 'patrol', revive: zh ? '复活' : 'revive', wander: zh ? '闲逛' : 'wander', stop: zh ? '停止' : 'stop',
}[type] ?? type) : (zh ? '任意命令' : 'any command')

const factionName = (id: string, zh: boolean, names?: Map<string,string>) => names?.get(id) ?? ({ blue: zh ? '蓝方' : 'blue', red: zh ? '红方' : 'red', neutral: zh ? '中立' : 'neutral' }[id] ?? id)

const percent = (value: number) => `${Math.round(value * 100)}%`

export const graphTriggerText = (trigger: WorldScenarioTrigger, context: GraphTextContext): string => {
  const { zh } = context
  const actor = nameOf(context, trigger.actorId)
  const target = nameOf(context, trigger.targetId)
  let text: string
  switch (trigger.eventType) {
    case 'interaction': text = zh ? `${actor} ↔ ${target} 交谈` : `${actor} talks to ${target}`; break
    case 'defeated': text = zh ? `${target} 被击败` : `${target} defeated`; break
    case 'damage': text = zh ? `${target} 受到伤害` : `${target} takes damage`; break
    case 'command-complete': text = zh ? `${actor} 完成「${commandName(trigger.commandType, zh)}」` : `${actor} completes ${commandName(trigger.commandType, zh)}`; break
    case 'command-issued': text = zh ? `${actor} 收到「${commandName(trigger.commandType, zh)}」` : `${actor} ordered to ${commandName(trigger.commandType, zh)}`; break
    case 'area-enter': text = zh ? `${actor} 进入 ${nameOf(context, trigger.targetId, '区域')}` : `${actor} enters ${nameOf(context, trigger.targetId, 'area')}`; break
    case 'area-exit': text = zh ? `${actor} 离开 ${nameOf(context, trigger.targetId, '区域')}` : `${actor} leaves ${nameOf(context, trigger.targetId, 'area')}`; break
    case 'health-threshold': text = zh ? `${target} 血量跌破 ${percent(trigger.threshold ?? 0.35)}` : `${target} below ${percent(trigger.threshold ?? 0.35)} health`; break
    case 'downed': text = zh ? `${target} 倒地` : `${target} downed`; break
    case 'stage-timer':
      if (!trigger.delaySeconds && trigger.readyWhen) return graphConditionsText(trigger.readyWhen, context)
      text = zh ? `到达后 ${trigger.delaySeconds ?? 0} 秒` : `${trigger.delaySeconds ?? 0}s after arrival`; break
    default: text = scenarioTriggerLabel(trigger.eventType, zh)
  }
  if (trigger.conditions?.conditions.length) text += zh ? ' · 有条件' : ' · if'
  if (trigger.readyWhen?.conditions.length) text += zh ? ' · 等待到位' : ' · wait until'
  if (trigger.cancelWhen?.conditions.length) text += zh ? ' · 可取消' : ' · cancelable'
  if (trigger.alternatives?.length) text += zh ? ` · 或 ${trigger.alternatives.length} 种` : ` · or ${trigger.alternatives.length}`
  return text
}

const conditionText = (condition: WorldScenarioCondition, context: GraphTextContext): string => {
  const { zh } = context
  switch (condition.type) {
    case 'affinity': return `${nameOf(context, condition.actorId)}→${nameOf(context, condition.targetId)} ${zh ? '好感' : 'affinity'} ${condition.comparison === 'gte' ? '≥' : '≤'} ${condition.value}`
    case 'health-ratio': return `${nameOf(context, condition.entityId)} ${zh ? '血量' : 'HP'} ${condition.comparison === 'gte' ? '≥' : '≤'} ${percent(condition.value)}`
    case 'faction': return `${nameOf(context, condition.entityId)} ${zh ? '属于' : 'is'} ${factionName(condition.factionId, zh, context.names)}`
    case 'party-member': return zh ? `${nameOf(context, condition.entityId)} 在队` : `${nameOf(context, condition.entityId)} in party`
    case 'clue': return zh ? `${nameOf(context, condition.entityId)} 知道 ${condition.clueId}` : `${nameOf(context, condition.entityId)} knows ${condition.clueId}`
    case 'entity-alive': return `${nameOf(context, condition.entityId)} ${condition.alive ? (zh ? '存活' : 'alive') : (zh ? '已倒下' : 'defeated')}`
    case 'visibility': return `${targetName(context, condition.target)} ${condition.visible ? (zh ? '可见' : 'visible') : (zh ? '隐藏' : 'hidden')}`
    case 'scenario-outcome': return zh ? `${nameOf(context, condition.scenarioId)} 结局 ${condition.outcomeId ?? '任意'}` : `${nameOf(context, condition.scenarioId)} outcome ${condition.outcomeId ?? 'any'}`
    case 'stage-status': {
      const parts = [nameOf(context, condition.stageId)]
      if (condition.status) parts.push(condition.status)
      if (condition.minRuns !== undefined) parts.push(zh ? `≥ ${condition.minRuns} 次` : `≥ ${condition.minRuns}×`)
      return parts.join(' ')
    }
    case 'near-entity': return zh ? `${nameOf(context, condition.entityId)} 距 ${nameOf(context, condition.targetId)} ≤ ${condition.maxDistanceStuds} 格` : `${nameOf(context, condition.entityId)} within ${condition.maxDistanceStuds} studs of ${nameOf(context, condition.targetId)}`
    case 'in-area': return zh ? `${nameOf(context, condition.entityId)} 在 ${nameOf(context, condition.areaId)}` : `${nameOf(context, condition.entityId)} in ${nameOf(context, condition.areaId)}`
    case 'party-at-area': return zh ? `${nameOf(context, condition.leaderId)}的队伍抵达${condition.areaId}` : `${nameOf(context, condition.leaderId)}’s party reached ${condition.areaId}`
    case 'party-size': return zh ? `${nameOf(context, condition.leaderId)} 队伍人数` : `${nameOf(context, condition.leaderId)} party size`
    case 'alive-count': return zh ? `存活 ${condition.entityIds.length} 人中` : `alive of ${condition.entityIds.length}`
    case 'voyage-docked': return zh ? `${nameOf(context, condition.entityId)} 的船已靠岸` : `${nameOf(context, condition.entityId)}’s ship docked`
    case 'entity-downed': return zh ? `${nameOf(context, condition.entityId)} ${condition.downed ? '倒地' : '未倒地'}` : `${nameOf(context, condition.entityId)} ${condition.downed ? 'downed' : 'not downed'}`
    default: return condition.type
  }
}

export const graphConditionsText = (group: WorldScenarioConditionGroup | undefined, context: GraphTextContext) => {
  const conditions = group?.conditions ?? []
  if (conditions.length === 0) return context.zh ? '总是成立' : 'always'
  const joined = conditions.map((condition) => conditionText(condition, context)).join(group?.mode === 'any' ? (context.zh ? ' 或 ' : ' or ') : (context.zh ? ' 且 ' : ' and '))
  return group?.negate ? (context.zh ? `不是（${joined}）` : `not (${joined})`) : joined
}

export const graphActionText = (action: WorldScenarioAction, context: GraphTextContext): string => {
  const { zh } = context
  const e = (id: string) => nameOf(context, id)
  let text: string
  switch (action.type) {
    case 'set-faction': text = `${e(action.entityId)} → ${factionName(action.factionId, zh, context.names)}`; break
    case 'set-faction-relation': text = `${factionName(action.a, zh, context.names)} ↔ ${factionName(action.b, zh, context.names)} · ${zh ? ({allied:'友好',hostile:'敌对',neutral:'中立'}[action.relation]) : action.relation}`; break
    case 'join-party': text = zh ? `${e(action.entityId)} 加入 ${e(action.leaderId)} 的队伍` : `${e(action.entityId)} joins ${e(action.leaderId)}`; break
    case 'leave-party': text = zh ? `${e(action.entityId)} 离队` : `${e(action.entityId)} leaves the party`; break
    case 'issue-command': text = `${e(action.entityId)}：${commandName(action.command.type, zh)}${'target' in action.command ? ` ${targetName(context, action.command.target)}` : ''}`; break
    case 'add-story': text = zh ? `剧情：${action.title}` : `Passage: ${action.title}`; break
    case 'grant-clue': text = zh ? `${e(action.entityId)} 得到线索 ${action.clue.id}` : `${e(action.entityId)} learns ${action.clue.id}`; break
    case 'set-visibility': text = `${action.visible ? (zh ? '显示' : 'Show') : (zh ? '隐藏' : 'Hide')} ${targetName(context, action.target)}`; break
    case 'world-object': text = zh ? `物件 ${action.action}` : `Object ${action.action}`; break
    case 'teleport': text = zh ? `位移 ${e(action.entityId)} → ${targetName(context, action.target)}` : `Relocate ${e(action.entityId)} → ${targetName(context, action.target)}`; break
    case 'adjust-relationship': text = zh ? `${e(action.fromId)} → ${e(action.toId)} 关系变化` : `${e(action.fromId)} → ${e(action.toId)} relationship`; break
    case 'set-outcome': text = zh ? `结局 ${action.outcomeId}` : `Outcome ${action.outcomeId}`; break
    case 'set-definition': text = zh ? `${e(action.entityId)} 变身 ${action.definitionId}` : `${e(action.entityId)} → ${action.definitionId}`; break
    case 'set-health': text = action.mode === 'set-ratio'
      ? `${e(action.entityId)} ${zh ? '血量' : 'HP'} → ${percent(action.value)}`
      : `${e(action.entityId)} ${action.mode === 'heal' ? '+' : '−'}${action.value}`; break
    case 'revoke-clue': text = zh ? `${e(action.entityId)} 失去线索 ${action.clueId}` : `${e(action.entityId)} forgets ${action.clueId}`; break
    case 'set-controller': text = zh ? `${e(action.entityId)} 交给 ${action.controller}` : `${e(action.entityId)} → ${action.controller}`; break
    case 'set-scenario-state': text = `${nameOf(context, action.scenarioId)} → ${action.state}`; break
    case 'start-voyage': text = zh
      ? `${e(action.entityId)} · ${action.landing ? '下船登岸' : '全员登船后启航'}`
      : `${e(action.entityId)} · ${action.landing ? 'Disembark' : 'Sail once all aboard'}`; break
    case 'set-essential': text = zh ? `${e(action.entityId)} ${action.essential ? '开启' : '关闭'}保护` : `${e(action.entityId)} protection ${action.essential ? 'on' : 'off'}`; break
  }
  return action.delaySeconds ? (zh ? `先等 ${action.delaySeconds} 秒 · ${text}` : `after ${action.delaySeconds}s · ${text}`) : text
}

const portLabel = (node: WorldScenarioGraphNode, port: string, context: GraphTextContext): string => {
  const { zh } = context
  switch (node.kind) {
    case 'wait': {
      if (port === 'timeout') return zh ? `超时 ${node.timeoutSeconds ?? 0} 秒` : `Timeout ${node.timeoutSeconds ?? 0}s`
      const item = node.cases.find((candidate) => candidate.id === port)
      if (!item) return port
      const summary = graphTriggerText(item.trigger, context)
      return item.label ? `${item.label} · ${summary}` : summary
    }
    case 'check': {
      if (port === 'else') return zh ? '否则' : 'Otherwise'
      const item = node.cases.find((candidate) => candidate.id === port)
      if (!item) return port
      const summary = graphConditionsText(item.conditions, context)
      return item.label ? `${item.label} · ${summary}` : summary
    }
    case 'dialogue':
      if (port === 'out') return node.choices?.length ? (zh ? '默认' : 'Default') : (zh ? '结束' : 'Done')
      return node.choices?.find((choice) => choice.id === port)?.label ?? port
    case 'outcome': return zh ? '继续' : 'Continue'
    case 'start': return zh ? '剧情线启用时' : 'When enabled'
    case 'action': return graphActionText(node.action, context)
    case 'delay': return zh ? `${node.seconds} 秒` : `${node.seconds}s`
    case 'join': return node.mode === 'all'
      ? (zh ? '全部到达' : 'All arrive')
      : (zh ? `任一到达${node.cancelOthers ? '，取消其余' : ''}` : `First arrives${node.cancelOthers ? ', cancel others' : ''}`)
  }
}

const summaryText = (node: WorldScenarioGraphNode, context: GraphTextContext): string => {
  const { zh } = context
  if (node.kind === 'dialogue') {
    const first = node.lines[0]
    const ai = node.ai ? (node.ai.mode === 'choice' ? (zh ? 'AI 选择 · ' : 'AI choice · ') : (zh ? 'AI 对话 · ' : 'AI dialogue · ')) : ''
    if (!first) return `${ai}${zh ? '（没有台词）' : '(no lines)'}`
    const rest = node.lines.length > 1 ? (zh ? ` · 共 ${node.lines.length} 句` : ` · ${node.lines.length} lines`) : ''
    return `${ai}${nameOf(context, first.speakerId)}：${first.text}${rest}`
  }
  if (node.kind === 'outcome') {
    const tags = [
      node.lock !== false ? (zh ? '锁定' : 'locked') : '',
      node.haltCampaign ? (zh ? '终止战役' : 'halts campaign') : '',
    ].filter(Boolean)
    return tags.length ? `${node.outcomeId} · ${tags.join(' · ')}` : node.outcomeId
  }
  return ''
}

/** Texts of a card's body rows, in the order of `graphNodeGeometry(node).rows`. */
export const graphNodeRowTexts = (node: WorldScenarioGraphNode, context: GraphTextContext): string[] => (
  graphNodeGeometry(node).rows.map((row) => row.port ? portLabel(node, row.port, context) : summaryText(node, context) || (context.zh ? '（没有情况）' : '(no cases)'))
)

/** Short state of a token, for node badges and the inspector. */
export const graphTokenStatusText = (token: WorldScenarioGraphToken, zh: boolean, now: number | undefined) => {
  const waited = now === undefined ? undefined : Math.max(0, Math.round(now - token.activatedAtSeconds))
  switch (token.status) {
    case 'waiting': return token.queuedCaseId ? (zh ? '已触发 · 等待条件' : 'Triggered · waiting for conditions')
      : waited === undefined ? (zh ? '等待中' : 'Waiting') : (zh ? `已等待 ${waited} 秒` : `Waiting ${waited}s`)
    case 'dialogue': return zh ? '对话播放中' : 'Playing dialogue'
    case 'delay': return token.readyAtSeconds !== undefined && now !== undefined
      ? (zh ? `还有 ${Math.max(0, Math.ceil(token.readyAtSeconds - now))} 秒` : `${Math.max(0, Math.ceil(token.readyAtSeconds - now))}s left`)
      : (zh ? '计时中' : 'Timing')
    case 'ai': return zh ? '等待 AI' : 'Waiting for AI'
    case 'queued': return zh ? '排队等对话通道' : 'Queued for the dialogue lane'
    default: return zh ? '执行中' : 'Running'
  }
}
