import { Plus, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { TeleportAnimationEditor } from './TeleportAnimationEditor'
import { useWorldFactionOptions } from './WorldFactionContext'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { getVoxelInteractionKind } from '../lib/voxelBlockState'
import { isAreaTrigger, scenarioTriggerLabel, scenarioTriggerTypes, withTriggerDefaults } from '../lib/worldScenarioAuthoringOptions'
import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type {
  WorldEntity,
  WorldFactionDefinition,
  WorldFactionRelation,
  WorldEntityCommand,
  WorldEvent,
  WorldScenarioAction,
  WorldScenarioArea,
  WorldScenarioCondition,
  WorldScenarioConditionGroup,
  WorldScenarioDialogueLine,
  WorldScenarioRuntime,
  WorldScenarioTrigger,
  WorldTargetRef,
} from '../types/world'

/**
 * Shared authoring widgets for node graph storylines (docs/world_scenario_node_graph_design_zh.md):
 * the trigger, condition group, dialogue line and single-action editors of the node inspector,
 * and the scenario area panel (extension spec v2).
 */

export type ScenarioAuthoringContext = {
  passengerIds?: string[]
  entities: WorldEntity[]
  structures: BrickStructure[]
  bricks: PlacedBrick[]
  areas: WorldScenarioArea[]
  scenarios: WorldScenarioRuntime[]
  zh: boolean
}


const commandTypes: WorldEntityCommand['type'][] = ['attack', 'interact', 'follow', 'guard', 'move', 'revive', 'wander', 'stop']
const definitions = () => [...worldEntityDefinitionById.values()]

const commandLabel = (type: WorldEntityCommand['type'], zh: boolean) => ({
  attack: zh ? '攻击' : 'Attack', interact: zh ? '交谈' : 'Talk', follow: zh ? '跟随' : 'Follow',
  guard: zh ? '守卫' : 'Guard', move: zh ? '移动' : 'Move', patrol: zh ? '巡逻' : 'Patrol',
  revive: zh ? '复活' : 'Revive', wander: zh ? '闲逛' : 'Wander', stop: zh ? '停止' : 'Stop',
} as Record<WorldEntityCommand['type'], string>)[type] ?? type

const makeCommand = (type: WorldEntityCommand['type'], targetId = '', targetKind: 'entity' | 'structure' = 'entity'): WorldEntityCommand => {
  if (type === 'stop' || type === 'wander') return { type }
  if (type === 'patrol') return { type, waypointIds: [] }
  if ((type === 'move' || type === 'guard') && targetKind === 'structure') return { type, target: { kind: 'structure', id: targetId } }
  return { type, target: { kind: 'entity', id: targetId } } as WorldEntityCommand
}

const commandTargetValue = (command: WorldEntityCommand) => {
  if (!('target' in command)) return ''
  return command.target.kind === 'entity' || command.target.kind === 'structure' ? `${command.target.kind}:${command.target.id}` : ''
}

const parseTargetValue = (value: string): { kind: 'entity' | 'structure'; id: string } => (
  value.startsWith('structure:')
    ? { kind: 'structure', id: value.slice('structure:'.length) }
    : { kind: 'entity', id: value.startsWith('entity:') ? value.slice('entity:'.length) : value }
)

const parsePoint = (id: string) => {
  const [x, y, z] = id.slice('point:'.length).split(',').map(Number)
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, z: Number.isFinite(z) ? z : 0 }
}

const num = (value: string, min: number, max: number, fallback = 0) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback
}

const optionalNum = (value: string, min: number, max: number) => value === '' ? undefined : num(value, min, max)

const EntitySelect = ({ value, entities, onChange, label, allowEmpty }: {
  value: string | undefined
  entities: WorldEntity[]
  onChange: (id: string) => void
  label?: string
  allowEmpty?: string
}) => (
  <select value={value ?? ''} aria-label={label} title={label} onChange={(event) => onChange(event.target.value)}>
    {allowEmpty !== undefined && <option value="">{allowEmpty}</option>}
    {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
  </select>
)

const ComparisonSelect = ({ value, onChange }: { value: 'gte' | 'lte'; onChange: (value: 'gte' | 'lte') => void }) => (
  <select value={value} onChange={(event) => onChange(event.target.value as 'gte' | 'lte')}><option value="gte">≥</option><option value="lte">≤</option></select>
)

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const actionLabel = (type: WorldScenarioAction['type'], zh: boolean) => {
  const labels: Record<WorldScenarioAction['type'], [string, string]> = {
    'set-faction': ['阵营变化', 'Faction'],
    'set-faction-relation': ['阵营关系', 'Faction relation'],
    'join-party': ['加入队伍', 'Join party'],
    'leave-party': ['离开队伍', 'Leave party'],
    'grant-clue': ['授予线索', 'Grant clue'],
    'issue-command': ['单位命令', 'Command'],
    'add-story': ['剧情段落', 'Passage'],
    'set-visibility': ['显示/隐藏', 'Visibility'],
    'world-object': ['世界物件', 'World object'],
    teleport: ['位移', 'Relocate'],
    'adjust-relationship': ['改关系', 'Relationship'],
    'set-outcome': ['锁定结局', 'Outcome'],
    'set-definition': ['变身', 'Transform'],
    'set-health': ['剧情血量', 'Set health'],
    'revoke-clue': ['收回线索', 'Revoke clue'],
    'set-controller': ['切换主控', 'Controller'],
    'set-scenario-state': ['启停剧情线', 'Storyline state'],
    'set-essential': ['开关保护', 'Protection'],
    'start-voyage': ['船队航程', 'Voyage'],
  }
  return labels[type][zh ? 0 : 1]
}

const ScenarioActionFields = ({ action, onChange, context }: {
  action: WorldScenarioAction
  onChange: (action: WorldScenarioAction) => void
  context: ScenarioAuthoringContext
}) => {
  const { entities, structures, bricks, scenarios, zh } = context
  const factions = useWorldFactionOptions(zh ? 'zh-CN' : 'en-US')
  const firstEntityId = entities[0]?.id ?? ''
  const interactiveBricks = bricks.filter((brick) => getVoxelInteractionKind(brick))
  switch (action.type) {
    case 'set-faction':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select aria-label={zh ? '目标阵营' : 'Target faction'} value={action.factionId} onChange={(event) => onChange({ ...action, factionId: event.target.value })}>
          {!factions.some(faction => faction.id === action.factionId) && <option value={action.factionId}>{action.factionId}</option>}
          {factions.map(faction => <option key={faction.id} value={faction.id}>{faction.name}</option>)}
        </select>
      </>
    case 'set-faction-relation':
      return <>
        <label>{zh ? '阵营 A' : 'Faction A'}
          <select value={action.a} onChange={event => onChange({ ...action, a: event.target.value })}>
            {!factions.some(faction => faction.id === action.a) && <option value={action.a}>{action.a}</option>}
            {factions.filter(faction => faction.id !== action.b || faction.id === action.a).map(faction => <option key={faction.id} value={faction.id}>{faction.name}</option>)}
          </select>
        </label>
        <label>{zh ? '阵营 B' : 'Faction B'}
          <select value={action.b} onChange={event => onChange({ ...action, b: event.target.value })}>
            {!factions.some(faction => faction.id === action.b) && <option value={action.b}>{action.b}</option>}
            {factions.filter(faction => faction.id !== action.a || faction.id === action.b).map(faction => <option key={faction.id} value={faction.id}>{faction.name}</option>)}
          </select>
        </label>
        <label>{zh ? '关系（双方）' : 'Mutual relation'}
          <select value={action.relation} onChange={event => onChange({ ...action, relation: event.target.value as WorldFactionRelation['relation'] })}>
            <option value="allied">{zh ? '友好' : 'Allied'}</option>
            <option value="hostile">{zh ? '敌对' : 'Hostile'}</option>
            <option value="neutral">{zh ? '中立' : 'Neutral'}</option>
          </select>
        </label>
      </>
    case 'join-party':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <EntitySelect value={action.leaderId} entities={entities} label={zh ? '队长' : 'Leader'} onChange={(leaderId) => onChange({ ...action, leaderId })} />
        <select value={action.status ?? 'active'} onChange={(event) => onChange({ ...action, status: event.target.value as 'active' | 'reserve' })}><option value="active">{zh ? '正式成员' : 'Active'}</option><option value="reserve">{zh ? '候补成员' : 'Reserve'}</option></select>
        <input value={action.partyName ?? ''} placeholder={zh ? '队伍名称（可选）' : 'Party name (optional)'} onChange={(event) => onChange({ ...action, partyName: event.target.value || undefined })} />
      </>
    case 'leave-party':
      return <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
    case 'grant-clue':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <input value={action.clue.id} placeholder={zh ? '线索 ID' : 'Clue ID'} title={zh ? '线索 ID（供条件引用）' : 'Clue ID (for condition matching)'} onChange={(event) => onChange({ ...action, clue: { ...action.clue, id: event.target.value.trim() || action.clue.id } })} />
        <select value={action.clue.kind} onChange={(event) => onChange({ ...action, clue: { ...action.clue, kind: event.target.value as 'fact' | 'rumor' | 'secret' } })}><option value="fact">{zh ? '事实' : 'Fact'}</option><option value="rumor">{zh ? '传闻' : 'Rumor'}</option><option value="secret">{zh ? '秘密' : 'Secret'}</option></select>
        <input type="number" min="0.05" max="1" step="0.05" value={action.clue.confidence} title={zh ? '可信度' : 'Confidence'} onChange={(event) => onChange({ ...action, clue: { ...action.clue, confidence: num(event.target.value, 0.05, 1, 0.05) } })} />
        <textarea rows={2} value={action.clue.text} placeholder={zh ? '角色获得的线索' : 'Clue learned by this character'} onChange={(event) => onChange({ ...action, clue: { ...action.clue, text: event.target.value } })} />
        <input value={action.clue.tags.join(', ')} placeholder={zh ? '标签，用逗号分隔' : 'Comma-separated tags'} onChange={(event) => onChange({ ...action, clue: { ...action.clue, tags: event.target.value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean) } })} />
      </>
    case 'issue-command':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={action.command.type} onChange={(event) => {
          const parsed = parseTargetValue(commandTargetValue(action.command) || `entity:${firstEntityId}`)
          onChange({ ...action, command: makeCommand(event.target.value as WorldEntityCommand['type'], parsed.id, parsed.kind) })
        }}>{commandTypes.map((type) => <option key={type} value={type}>{commandLabel(type, zh)}</option>)}</select>
        {'target' in action.command && (
          <select value={commandTargetValue(action.command)} onChange={(event) => {
            const parsed = parseTargetValue(event.target.value)
            onChange({ ...action, command: makeCommand(action.command.type, parsed.id, parsed.kind) })
          }}>
            <optgroup label={zh ? '角色' : 'Characters'}>{entities.map((entity) => <option key={entity.id} value={`entity:${entity.id}`}>{entity.name}</option>)}</optgroup>
            {(action.command.type === 'move' || action.command.type === 'guard') && structures.length > 0 && (
              <optgroup label={zh ? '建筑' : 'Structures'}>{structures.map((structure) => <option key={structure.id} value={`structure:${structure.id}`}>{structure.name}</option>)}</optgroup>
            )}
          </select>
        )}
      </>
    case 'set-visibility':
      return <>
        <select value={action.target.kind} onChange={(event) => {
          const kind = event.target.value as 'entity' | 'structure' | 'brick'
          onChange({ ...action, hideEffect: undefined, target: { kind, id: kind === 'entity' ? firstEntityId : kind === 'brick' ? bricks[0]?.id ?? '' : structures[0]?.id ?? '' } })
        }}><option value="entity">{zh ? '单位' : 'Entity'}</option><option value="structure">{zh ? '建筑' : 'Structure'}</option>{action.target.kind === 'brick' && <option value="brick">{zh ? '零件' : 'Part'}</option>}</select>
        <select value={action.target.id} onChange={(event) => onChange({ ...action, target: { ...action.target, id: event.target.value } })}>
          {action.target.kind === 'brick'
            ? <option value={action.target.id}>{bricks.find(b => b.id === action.target.id)?.brickId ?? action.target.id}</option>
            : (action.target.kind === 'entity' ? entities : structures).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select value={action.visible ? 'show' : 'hide'} onChange={(event) => onChange({ ...action, visible: event.target.value === 'show', hideEffect: undefined })}><option value="show">{zh ? '显示登场' : 'Reveal'}</option><option value="hide">{zh ? '隐藏退场' : 'Hide'}</option></select>
        {!action.visible && action.target.kind === 'structure' && <label>{zh ? '退场效果' : 'Exit effect'}
          <select value={action.hideEffect ?? 'none'} onChange={event => onChange({ ...action, hideEffect: event.target.value === 'collapse' ? 'collapse' : undefined })}>
            <option value="none">{zh ? '直接隐藏' : 'Hide immediately'}</option>
            <option value="collapse">{zh ? '建筑坍塌' : 'Building collapse'}</option>
          </select>
        </label>}
      </>
    case 'add-story':
      return <>
        <input value={action.title} placeholder={zh ? '段落标题' : 'Passage title'} onChange={(event) => onChange({ ...action, title: event.target.value })} />
        <textarea rows={2} value={action.body} placeholder={zh ? '段落内容' : 'Passage body'} onChange={(event) => onChange({ ...action, body: event.target.value })} />
      </>
    case 'world-object':
      return <>
        <select value={action.brickId} onChange={(event) => onChange({ ...action, brickId: event.target.value })}>{interactiveBricks.map((brick) => <option key={brick.id} value={brick.id}>{brick.voxelState?.containerName || `${getVoxelInteractionKind(brick)} · ${brick.id}`}</option>)}</select>
        <select value={action.action} onChange={(event) => onChange({ ...action, action: event.target.value as typeof action.action })}><option value="open">{zh ? '打开' : 'Open'}</option><option value="close">{zh ? '关闭' : 'Close'}</option><option value="toggle">{zh ? '切换' : 'Toggle'}</option><option value="inspect">{zh ? '检查' : 'Inspect'}</option><option value="power-on">{zh ? '点亮' : 'Power on'}</option><option value="power-off">{zh ? '熄灭' : 'Power off'}</option></select>
      </>
    case 'teleport': {
      const targetValue = action.target.kind === 'waypoint' ? 'point' : `${action.target.kind}:${action.target.id}`
      const point = action.target.kind === 'waypoint' ? parsePoint(action.target.id) : undefined
      const setPoint = (patch: Partial<{ x: number; y: number; z: number }>) => {
        const next = { ...(point ?? { x: 0, y: 0, z: 0 }), ...patch }
        onChange({ ...action, target: { kind: 'waypoint', id: `point:${next.x},${next.y},${next.z}` } })
      }
      return <>
        <EntitySelect value={action.entityId} label={zh ? '位移角色' : 'Character to relocate'} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={targetValue} aria-label={zh ? '位移目标' : 'Relocation target'} onChange={(event) => {
          const value = event.target.value
          if (value === 'point') { setPoint({}); return }
          const [kind, ...rest] = value.split(':')
          onChange({ ...action, target: { kind, id: rest.join(':') } as WorldTargetRef })
        }}>
          <option value="point">{zh ? '坐标点' : 'Coordinates'}</option>
          <optgroup label={zh ? '角色身边' : 'Next to character'}>{entities.map((entity) => <option key={entity.id} value={`entity:${entity.id}`}>{entity.name}</option>)}</optgroup>
          {structures.length > 0 && <optgroup label={zh ? '建筑中心' : 'Structure centre'}>{structures.map((structure) => <option key={structure.id} value={`structure:${structure.id}`}>{structure.name}</option>)}</optgroup>}
        </select>
        {point && <>
          <label>X<input type="number" step="0.5" value={point.x} onChange={(event) => setPoint({ x: num(event.target.value, -10_000, 10_000) })} /></label>
          <label>Z<input type="number" step="0.5" value={point.z} onChange={(event) => setPoint({ z: num(event.target.value, -10_000, 10_000) })} /></label>
        </>}
        <label><input type="checkbox" checked={action.includeParty ?? false} onChange={(event) => onChange({ ...action, includeParty: event.target.checked || undefined })} />{zh ? '带上队伍' : 'With party'}</label>
        <label title={zh ? '落点所在区域不产生进入区域事件（S1）' : 'Do not raise area-enter for the landing area (S1)'}><input type="checkbox" checked={action.suppressAreaEvents ?? false} onChange={(event) => onChange({ ...action, suppressAreaEvents: event.target.checked || undefined })} />{zh ? '不触发区域' : 'No area events'}</label>
        <label className="teleport-focus-camera">
          <input type="checkbox" checked={action.focusCamera ?? false} onChange={event => onChange({ ...action, focusCamera: event.target.checked || undefined })} />
          {zh ? '镜头聚焦角色（可跟拍飞行，不接管手动第一人称）' : 'Focus camera on actor (can follow flight; manual first person stays in control)'}
        </label>
      </>
    }
    case 'adjust-relationship':
      return <>
        <EntitySelect value={action.fromId} entities={entities} label={zh ? '谁' : 'From'} onChange={(fromId) => onChange({ ...action, fromId })} />
        <EntitySelect value={action.toId} entities={entities} label={zh ? '对谁' : 'Towards'} onChange={(toId) => onChange({ ...action, toId })} />
        <label>{zh ? '好感' : 'Affinity'}<input type="number" value={action.affinityDelta ?? ''} placeholder="±" onChange={(event) => onChange({ ...action, affinityDelta: optionalNum(event.target.value, -200, 200) })} /></label>
        <label>{zh ? '信任' : 'Trust'}<input type="number" value={action.trustDelta ?? ''} placeholder="±" onChange={(event) => onChange({ ...action, trustDelta: optionalNum(event.target.value, -100, 100) })} /></label>
        <label>{zh ? '敌意' : 'Hostility'}<input type="number" value={action.hostilityDelta ?? ''} placeholder="±" onChange={(event) => onChange({ ...action, hostilityDelta: optionalNum(event.target.value, -100, 100) })} /></label>
        <label>{zh ? '恐惧' : 'Fear'}<input type="number" value={action.fearDelta ?? ''} placeholder="±" onChange={(event) => onChange({ ...action, fearDelta: optionalNum(event.target.value, -100, 100) })} /></label>
        <label><input type="checkbox" checked={action.mutual ?? false} onChange={(event) => onChange({ ...action, mutual: event.target.checked || undefined })} />{zh ? '双向' : 'Mutual'}</label>
        <input value={action.reason} placeholder={zh ? '原因（写入日志）' : 'Reason'} onChange={(event) => onChange({ ...action, reason: event.target.value })} />
      </>
    case 'set-outcome':
      return <>
        <input value={action.outcomeId} placeholder={zh ? '结局 ID' : 'Outcome ID'} onChange={(event) => onChange({ ...action, outcomeId: event.target.value.trim() })} />
        <label><input type="checkbox" checked={action.lock ?? true} onChange={(event) => onChange({ ...action, lock: event.target.checked ? undefined : false })} />{zh ? '锁定' : 'Lock'}</label>
        <label title={zh ? '同战役组里还没定结局的剧情线全部停止' : 'Stop every unlocked storyline of the same campaign'}><input type="checkbox" checked={action.haltCampaign ?? false} onChange={(event) => onChange({ ...action, haltCampaign: event.target.checked || undefined })} />{zh ? '终止战役' : 'Halt campaign'}</label>
      </>
    case 'set-definition':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={action.definitionId} aria-label={zh ? '新原型' : 'New definition'} onChange={(event) => onChange({ ...action, definitionId: event.target.value })}>
          <option value="">{zh ? '选择原型' : 'Choose definition'}</option>
          {definitions().map((definition) => <option key={definition.id} value={definition.id}>{definition.displayName}</option>)}
        </select>
        <select value={action.healthMode ?? 'keep-ratio'} onChange={(event) => onChange({ ...action, healthMode: event.target.value as 'keep-ratio' | 'full' | 'keep-value' })}>
          <option value="keep-ratio">{zh ? '保持血量比例' : 'Keep ratio'}</option>
          <option value="full">{zh ? '满血' : 'Full health'}</option>
          <option value="keep-value">{zh ? '保持血量数值' : 'Keep value'}</option>
        </select>
        <input value={action.identity?.name ?? ''} aria-label={zh ? '变身后名称' : 'Name after transformation'} placeholder={zh ? '变身后名称（可选）' : 'Name after transformation (optional)'} maxLength={120} onChange={(event) => onChange({ ...action, identity: { ...action.identity, name: event.target.value || undefined } })} />
        <input value={action.identity?.description ?? ''} aria-label={zh ? '变身后简介' : 'Description after transformation'} placeholder={zh ? '变身后简介（可选）' : 'Description after transformation (optional)'} maxLength={500} onChange={(event) => onChange({ ...action, identity: { ...action.identity, description: event.target.value || undefined } })} />
      </>
    case 'set-health':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={action.mode} onChange={(event) => onChange({ ...action, mode: event.target.value as 'set-ratio' | 'heal' | 'damage', value: event.target.value === 'set-ratio' ? 0.5 : 20 })}>
          <option value="set-ratio">{zh ? '设为比例' : 'Set ratio'}</option>
          <option value="heal">{zh ? '回血' : 'Heal'}</option>
          <option value="damage">{zh ? '扣血（不致死）' : 'Damage (non-lethal)'}</option>
        </select>
        <input type="number" min="0" step={action.mode === 'set-ratio' ? 0.05 : 1} max={action.mode === 'set-ratio' ? 1 : undefined} value={action.value} onChange={(event) => onChange({ ...action, value: num(event.target.value, 0, action.mode === 'set-ratio' ? 1 : 100_000) })} />
      </>
    case 'revoke-clue':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <input value={action.clueId} placeholder={zh ? '线索 ID' : 'Clue ID'} onChange={(event) => onChange({ ...action, clueId: event.target.value.trim() })} />
      </>
    case 'set-controller':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={action.controller} onChange={(event) => onChange({ ...action, controller: event.target.value as typeof action.controller })}>
          <option value="player">{zh ? '玩家操控' : 'Player'}</option>
          <option value="rule">{zh ? '规则 AI' : 'Rule AI'}</option>
          <option value="ai">{zh ? '大模型 AI' : 'LLM AI'}</option>
        </select>
        <label title={zh ? '切换主控时将镜头聚焦到该角色' : 'Focus the camera on this character when switching controller'}>
          <input type="checkbox" checked={action.focusCamera ?? false} onChange={(event) => onChange({ ...action, focusCamera: event.target.checked || undefined })} />
          {zh ? '聚焦镜头' : 'Focus camera'}
        </label>
      </>
    case 'set-scenario-state':
      return <>
        <select value={action.scenarioId} aria-label={zh ? '剧情线' : 'Storyline'} onChange={(event) => onChange({ ...action, scenarioId: event.target.value })}>
          <option value="">{zh ? '选择剧情线' : 'Choose storyline'}</option>
          {scenarios.map((scenario) => <option key={scenario.id} value={scenario.id}>{scenario.title}</option>)}
        </select>
        <select value={action.state} onChange={(event) => onChange({ ...action, state: event.target.value as 'enabled' | 'disabled' | 'halted' })}>
          <option value="enabled">{zh ? '启用' : 'Enable'}</option>
          <option value="disabled">{zh ? '暂停' : 'Disable'}</option>
          <option value="halted">{zh ? '终止（不可恢复）' : 'Halt (final)'}</option>
        </select>
        <input value={action.reason ?? ''} placeholder={zh ? '原因（可选）' : 'Reason (optional)'} onChange={(event) => onChange({ ...action, reason: event.target.value || undefined })} />
      </>
    case 'start-voyage':
      return <>
        <EntitySelect value={action.entityId} entities={entities.filter(e => context.passengerIds?.includes(e.id))}
          label={zh ? '随船角色' : 'Passenger'} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={action.landing ? 'land' : 'board'} onChange={event => onChange({ ...action, landing: event.target.value === 'land' || undefined })}>
          <option value="board">{zh ? '全员登船后启航' : 'Sail once all aboard'}</option>
          <option value="land">{zh ? '靠岸后下船' : 'Disembark on arrival'}</option>
        </select>
      </>
    case 'set-essential':
      return <>
        <EntitySelect value={action.entityId} entities={entities} onChange={(entityId) => onChange({ ...action, entityId })} />
        <select value={action.essential ? 'on' : 'off'} onChange={(event) => onChange({ ...action, essential: event.target.value === 'on' })}>
          <option value="on">{zh ? '打开保护（只倒地不死）' : 'Protect (downed, not killed)'}</option>
          <option value="off">{zh ? '关闭保护' : 'Remove protection'}</option>
        </select>
      </>
  }
}

const newActionFor = (type: WorldScenarioAction['type'], context: ScenarioAuthoringContext, factions: readonly WorldFactionDefinition[]): WorldScenarioAction | undefined => {
  const entityId = context.entities[0]?.id ?? ''
  const secondId = context.entities[1]?.id ?? entityId
  const brick = context.bricks.find((candidate) => getVoxelInteractionKind(candidate))
  const zh = context.zh
  switch (type) {
    case 'set-faction': return { type, entityId, factionId: 'red' }
    case 'set-faction-relation': return { type, a: factions[0]?.id ?? 'blue', b: factions[1]?.id ?? 'red', relation: 'neutral' }
    case 'join-party': return { type, entityId, leaderId: entityId }
    case 'leave-party': return { type, entityId }
    case 'grant-clue': return { type, entityId, clue: { id: `clue-${Date.now()}`, text: '', kind: 'fact', confidence: 1, tags: [] } }
    case 'issue-command': return { type, entityId, command: { type: 'wander' } }
    case 'add-story': return { type, title: zh ? '新段落' : 'New passage', body: '' }
    case 'set-visibility': return { type, target: { kind: 'entity', id: entityId }, visible: true }
    case 'world-object': return brick ? { type, brickId: brick.id, action: 'toggle' } : undefined
    case 'teleport': return { type, entityId, target: { kind: 'waypoint', id: 'point:0,0,0' } }
    case 'adjust-relationship': return { type, fromId: secondId, toId: entityId, trustDelta: 10, reason: '' }
    case 'set-outcome': return { type, outcomeId: `ending-${Date.now()}` }
    case 'set-definition': return { type, entityId, definitionId: '' }
    case 'set-health': return { type, entityId, mode: 'set-ratio', value: 0.5 }
    case 'revoke-clue': return { type, entityId, clueId: '' }
    case 'set-controller': return { type, entityId, controller: 'player' }
    case 'set-scenario-state': return { type, scenarioId: '', state: 'halted' }
    case 'set-essential': return { type, entityId, essential: false }
    case 'start-voyage': return { type, entityId: context.passengerIds?.[0] ?? entityId }
  }
}

const needsEntity = (type: WorldScenarioAction['type']) => type !== 'set-faction-relation' && type !== 'add-story' && type !== 'world-object' && type !== 'set-outcome' && type !== 'set-scenario-state'

const baseActionTypes: WorldScenarioAction['type'][] = ['set-faction', 'set-faction-relation', 'join-party', 'leave-party', 'grant-clue', 'issue-command', 'add-story', 'set-visibility', 'world-object']
const extensionActionTypes: WorldScenarioAction['type'][] = ['teleport', 'adjust-relationship', 'set-outcome', 'set-definition', 'set-health', 'revoke-clue', 'set-controller', 'set-scenario-state', 'set-essential']

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

const ExtensionConditionOptions = ({ zh }: { zh: boolean }) => <>{([
  ['in-area', zh ? '在区域内' : 'In area'],
  ['near-entity', zh ? '两角色距离' : 'Distance between characters'],
  ['relationship', zh ? '关系数值' : 'Relationship'],
  ['stage-status', zh ? '节点进度' : 'Stage progress'],
  ['party-at-area', zh ? '在场队员全部抵达区域' : 'Present party reached area'],
  ['party-size', zh ? '队伍人数' : 'Party size'],
  ['definition', zh ? '当前原型' : 'Definition'],
  ['stage-elapsed', zh ? '节点已激活' : 'Stage elapsed'],
  ['alive-count', zh ? '存活人数' : 'Alive count'],
  ['entity-downed', zh ? '倒地状态' : 'Downed'],
] as const).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>

const ExtensionConditionFields = ({ condition, onChange, context, currentScenarioId }: {
  condition: WorldScenarioCondition
  onChange: (condition: WorldScenarioCondition) => void
  context: ScenarioAuthoringContext
  currentScenarioId?: string
}) => {
  const { entities, areas, scenarios, zh } = context
  switch (condition.type) {
    case 'in-area':
      return <>
        <EntitySelect value={condition.entityId} entities={entities} onChange={(entityId) => onChange({ ...condition, entityId })} />
        <AreaSelect value={condition.areaId} areas={areas} zh={zh} onChange={(areaId) => onChange({ ...condition, areaId })} />
      </>
    case 'near-entity':
      return <>
        <EntitySelect value={condition.entityId} entities={entities} label={zh ? '角色' : 'Character'} onChange={(entityId) => onChange({ ...condition, entityId })} />
        <EntitySelect value={condition.targetId} entities={entities} label={zh ? '另一角色' : 'Other character'} onChange={(targetId) => onChange({ ...condition, targetId })} />
        <label>{zh ? '距离不超过（格）' : 'Within (studs)'}
          <input type="number" min="0.5" max="128" step="0.5" value={condition.maxDistanceStuds}
            onChange={(event) => onChange({ ...condition, maxDistanceStuds: num(event.target.value, 0.5, 128, 8) })} />
        </label>
      </>
    case 'relationship':
      return <>
        <EntitySelect value={condition.fromId} entities={entities} onChange={(fromId) => onChange({ ...condition, fromId })} />
        <EntitySelect value={condition.toId} entities={entities} onChange={(toId) => onChange({ ...condition, toId })} />
        <select value={condition.metric} onChange={(event) => onChange({ ...condition, metric: event.target.value as typeof condition.metric })}>
          <option value="affinity">{zh ? '好感' : 'Affinity'}</option><option value="trust">{zh ? '信任' : 'Trust'}</option>
          <option value="hostility">{zh ? '敌意' : 'Hostility'}</option><option value="fear">{zh ? '恐惧' : 'Fear'}</option>
        </select>
        <ComparisonSelect value={condition.comparison} onChange={(comparison) => onChange({ ...condition, comparison })} />
        <input type="number" min="-100" max="100" value={condition.value} onChange={(event) => onChange({ ...condition, value: num(event.target.value, -100, 100) })} />
      </>
    case 'stage-status': {
      const targetScenario = scenarios.find((scenario) => scenario.id === (condition.scenarioId || currentScenarioId))
      return <>
        <select value={condition.scenarioId} onChange={(event) => onChange({ ...condition, scenarioId: event.target.value, stageId: '' })}>
          <option value="">{zh ? '选择剧情线' : 'Choose storyline'}</option>
          {scenarios.map((scenario) => <option key={scenario.id} value={scenario.id}>{scenario.title}</option>)}
        </select>
        <select value={condition.stageId} onChange={(event) => onChange({ ...condition, stageId: event.target.value })}>
          <option value="">{zh ? '选择节点' : 'Choose node'}</option>
          {(targetScenario?.graph.nodes.filter((node) => node.kind !== 'start').map((node) => ({ id: node.id, title: node.title || node.id })) ?? []
          ).map((stage) => <option key={stage.id} value={stage.id}>{stage.title}</option>)}
        </select>
        <select value={condition.status ?? ''} onChange={(event) => onChange({ ...condition, status: (event.target.value || undefined) as typeof condition.status })}>
          <option value="">{zh ? '任意状态' : 'Any status'}</option><option value="locked">{zh ? '未开始' : 'Locked'}</option>
          <option value="active">{zh ? '进行中' : 'Active'}</option><option value="completed">{zh ? '已完成' : 'Completed'}</option>
        </select>
        <label title={zh ? '可重复节点至少完成过几次' : 'Repeatable stage completed at least'}>{zh ? '完成次数 ≥' : 'Runs ≥'}<input type="number" min="0" value={condition.minRuns ?? ''} onChange={(event) => onChange({ ...condition, minRuns: optionalNum(event.target.value, 0, 999) })} /></label>
      </>
    }
    case 'party-at-area':
      return <>
        <EntitySelect value={condition.leaderId} entities={entities} label={zh ? '队长' : 'Leader'} onChange={leaderId => onChange({ ...condition, leaderId })} />
        <AreaSelect value={condition.areaId} areas={areas} zh={zh} onChange={areaId => onChange({ ...condition, areaId })} />
      </>
    case 'party-size':
      return <>
        <EntitySelect value={condition.leaderId} entities={entities} label={zh ? '队长' : 'Leader'} onChange={(leaderId) => onChange({ ...condition, leaderId })} />
        <ComparisonSelect value={condition.comparison} onChange={(comparison) => onChange({ ...condition, comparison })} />
        <input type="number" min="0" max="40" value={condition.value} onChange={(event) => onChange({ ...condition, value: Math.floor(num(event.target.value, 0, 40)) })} />
        <label><input type="checkbox" checked={condition.aliveOnly ?? true} onChange={(event) => onChange({ ...condition, aliveOnly: event.target.checked ? undefined : false })} />{zh ? '只算存活' : 'Alive only'}</label>
      </>
    case 'definition':
      return <>
        <EntitySelect value={condition.entityId} entities={entities} onChange={(entityId) => onChange({ ...condition, entityId })} />
        <select value={condition.definitionId} onChange={(event) => onChange({ ...condition, definitionId: event.target.value })}>
          <option value="">{zh ? '选择原型' : 'Choose definition'}</option>
          {definitions().map((definition) => <option key={definition.id} value={definition.id}>{definition.displayName}</option>)}
        </select>
      </>
    case 'stage-elapsed':
      return <>
        <ComparisonSelect value={condition.comparison} onChange={(comparison) => onChange({ ...condition, comparison })} />
        <label><input type="number" min="0" max="3600" value={condition.seconds} onChange={(event) => onChange({ ...condition, seconds: num(event.target.value, 0, 3600) })} />{zh ? '秒' : 's'}</label>
      </>
    case 'alive-count':
      return <>
        <select multiple size={Math.min(4, Math.max(2, entities.length))} value={condition.entityIds} aria-label={zh ? '统计哪些角色' : 'Entities to count'} onChange={(event) => onChange({ ...condition, entityIds: Array.from(event.target.selectedOptions, (option) => option.value) })}>
          {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
        </select>
        <ComparisonSelect value={condition.comparison} onChange={(comparison) => onChange({ ...condition, comparison })} />
        <input type="number" min="0" max="40" value={condition.value} onChange={(event) => onChange({ ...condition, value: Math.floor(num(event.target.value, 0, 40)) })} />
        <label><input type="checkbox" checked={condition.includeHidden ?? false} onChange={(event) => onChange({ ...condition, includeHidden: event.target.checked || undefined })} />{zh ? '含隐藏角色' : 'Include hidden'}</label>
      </>
    case 'voyage-docked':
      return <EntitySelect value={condition.entityId} entities={entities.filter(e => context.passengerIds?.includes(e.id))}
        label={zh ? '随船角色' : 'Passenger'} onChange={(entityId) => onChange({ ...condition, entityId })} />
    case 'entity-downed':
      return <>
        <EntitySelect value={condition.entityId} entities={entities} onChange={(entityId) => onChange({ ...condition, entityId })} />
        <select value={condition.downed ? 'downed' : 'standing'} onChange={(event) => onChange({ ...condition, downed: event.target.value === 'downed' })}>
          <option value="downed">{zh ? '正在倒地' : 'Downed'}</option><option value="standing">{zh ? '没有倒地' : 'Standing'}</option>
        </select>
      </>
    default:
      return null
  }
}

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------

const AreaSelect = ({ value, areas, zh, onChange, label }: { value: string | undefined; areas: WorldScenarioArea[]; zh: boolean; onChange: (id: string) => void; label?: string }) => (
  <select value={value ?? ''} aria-label={label} onChange={(event) => onChange(event.target.value)}>
    <option value="">{zh ? '选择区域' : 'Choose area'}</option>
    {areas.map((area) => <option key={area.id} value={area.id}>{area.name || area.id}</option>)}
  </select>
)


/** Target picker that switches to scenario areas for area events and hides itself for timers. */
const ScenarioTriggerTarget = ({ trigger, onChange, context, label }: {
  trigger: WorldScenarioTrigger
  onChange: (trigger: WorldScenarioTrigger) => void
  context: ScenarioAuthoringContext
  label?: string
}) => {
  const { entities, structures, areas, zh } = context
  if (trigger.eventType === 'stage-timer') return null
  if (isAreaTrigger(trigger.eventType)) {
    return <AreaSelect value={trigger.targetId} areas={areas} zh={zh} label={label} onChange={(targetId) => onChange({ ...trigger, targetId: targetId || undefined })} />
  }
  return (
    <select value={trigger.targetId ?? ''} aria-label={label} onChange={(event) => onChange({ ...trigger, targetId: event.target.value || undefined })}>
      <option value="">{zh ? '任意目标' : 'Any target'}</option>
      <optgroup label={zh ? '角色' : 'Characters'}>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</optgroup>
      {structures.length > 0 && <optgroup label={zh ? '建筑' : 'Structures'}>{structures.map((structure) => <option key={structure.id} value={structure.id}>{structure.name}</option>)}</optgroup>}
    </select>
  )
}

/** Threshold (T2) and timer (T3) parameters. */
const ScenarioTriggerParams = ({ trigger, onChange, zh }: {
  trigger: WorldScenarioTrigger
  onChange: (trigger: WorldScenarioTrigger) => void
  zh: boolean
}) => <>
  {trigger.eventType === 'health-threshold' && (
    <label>{zh ? '血量阈值' : 'Threshold'}
      <input type="number" min="0.05" max="1" step="0.05" value={trigger.threshold ?? 0.35} onChange={(event) => onChange({ ...trigger, threshold: num(event.target.value, 0.01, 1, 0.35) })} />
    </label>
  )}
  {trigger.eventType === 'stage-timer' && (
    <label>{zh ? '激活后秒数' : 'Seconds after activation'}
      <input type="number" min="0" max="3600" value={trigger.delaySeconds ?? 30} onChange={(event) => onChange({ ...trigger, delaySeconds: num(event.target.value, 0, 3600, 30) })} />
    </label>
  )}
</>


/** T4: alternative triggers, each with its own conditions. */
const ScenarioAlternativeTriggers = ({ trigger, onChange, context, renderConditions }: {
  trigger: WorldScenarioTrigger
  onChange: (trigger: WorldScenarioTrigger) => void
  context: ScenarioAuthoringContext
  renderConditions: (group: WorldScenarioConditionGroup | undefined, onChange: (group: WorldScenarioConditionGroup | undefined) => void) => ReactNode
}) => {
  const { entities, zh } = context
  const alternatives = trigger.alternatives ?? []
  const setAlternatives = (next: WorldScenarioTrigger[]) => onChange({ ...trigger, alternatives: next.length ? next : undefined })
  const patch = (index: number, alternative: WorldScenarioTrigger) => setAlternatives(alternatives.map((item, itemIndex) => itemIndex === index ? alternative : item))
  return (
    <div className="scenario-alternative-triggers">
      {alternatives.map((alternative, index) => (
        <div className="scenario-alternative-trigger" key={index}>
          <b>{zh ? '或' : 'OR'}</b>
          <select value={alternative.eventType} aria-label={zh ? '备选触发事件' : 'Alternative trigger'} onChange={(event) => patch(index, withTriggerDefaults(alternative, event.target.value as WorldEvent['type']))}>
            {scenarioTriggerTypes.map((type) => <option key={type} value={type}>{scenarioTriggerLabel(type, zh)}</option>)}
          </select>
          {alternative.eventType !== 'stage-timer' && (
            <EntitySelect value={alternative.actorId} entities={entities} allowEmpty={zh ? '任意发起者' : 'Any actor'} onChange={(actorId) => patch(index, { ...alternative, actorId: actorId || undefined })} />
          )}
          <ScenarioTriggerTarget trigger={alternative} context={context} onChange={(next) => patch(index, next)} />
          <ScenarioTriggerParams trigger={alternative} zh={zh} onChange={(next) => patch(index, next)} />
          <button type="button" className="icon-button" title={zh ? '删除备选触发' : 'Remove alternative'} onClick={() => setAlternatives(alternatives.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={13} /></button>
          {renderConditions(alternative.conditions, (conditions) => patch(index, { ...alternative, conditions }))}
        </div>
      ))}
      <button type="button" onClick={() => setAlternatives([...alternatives, { eventType: 'interaction' }])}><Plus size={13} />{zh ? '备选触发（满足任一即可）' : 'Alternative trigger (any matches)'}</button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Areas
// ---------------------------------------------------------------------------

export const ScenarioAreasEditor = ({ areas, onChange, structures, zh }: {
  areas: WorldScenarioArea[]
  onChange: (areas: WorldScenarioArea[]) => void
  structures: BrickStructure[]
  zh: boolean
}) => {
  const patch = (index: number, area: WorldScenarioArea) => onChange(areas.map((item, itemIndex) => itemIndex === index ? area : item))
  const setKind = (area: WorldScenarioArea, kind: WorldScenarioArea['shape']['kind']): WorldScenarioArea => ({
    ...area,
    shape: kind === 'structure'
      ? { kind, structureId: structures[0]?.id ?? '', padding: 1 }
      : kind === 'box'
        ? { kind, minX: -4, maxX: 4, minZ: -4, maxZ: 4 }
        : { kind, x: 0, z: 0, radius: 3 },
  })
  return (
    <div className="scenario-editor-section scenario-areas-editor">
      <header>
        <strong>{zh ? '剧情区域' : 'Scenario areas'}</strong>
        <small>{zh ? '供「进入/离开区域」触发和「在区域内」条件使用；ID 在整个世界里必须唯一，建议带剧本前缀。' : 'Used by area enter/exit triggers and in-area conditions. IDs are world-wide; prefix them with the scenario.'}</small>
      </header>
      {areas.map((area, index) => (
        <div className="scenario-area-row" key={index}>
          <input value={area.id} aria-label={zh ? '区域 ID' : 'Area ID'} placeholder="area-id" onChange={(event) => patch(index, { ...area, id: event.target.value.trim() })} />
          <input value={area.name} aria-label={zh ? '区域名称' : 'Area name'} placeholder={zh ? '名称' : 'Name'} onChange={(event) => patch(index, { ...area, name: event.target.value })} />
          <select value={area.shape.kind} onChange={(event) => patch(index, setKind(area, event.target.value as WorldScenarioArea['shape']['kind']))}>
            <option value="structure">{zh ? '建筑范围' : 'Structure'}</option>
            <option value="box">{zh ? '矩形' : 'Box'}</option>
            <option value="circle">{zh ? '圆形' : 'Circle'}</option>
          </select>
          {area.shape.kind === 'structure' && (() => {
            const shape = area.shape
            return <>
              <select value={shape.structureId} onChange={(event) => patch(index, { ...area, shape: { ...shape, structureId: event.target.value } })}>
                {structures.map((structure) => <option key={structure.id} value={structure.id}>{structure.name}</option>)}
              </select>
              <label>{zh ? '外扩' : 'Padding'}<input type="number" min="0" max="20" value={shape.padding ?? 0} onChange={(event) => patch(index, { ...area, shape: { ...shape, padding: num(event.target.value, 0, 20) } })} /></label>
            </>
          })()}
          {area.shape.kind === 'box' && (() => {
            const shape = area.shape
            const field = (key: 'minX' | 'maxX' | 'minZ' | 'maxZ') => (
              <label key={key}>{key}<input type="number" step="0.5" value={shape[key]} onChange={(event) => patch(index, { ...area, shape: { ...shape, [key]: num(event.target.value, -10_000, 10_000) } })} /></label>
            )
            return <>{(['minX', 'maxX', 'minZ', 'maxZ'] as const).map(field)}</>
          })()}
          {area.shape.kind === 'circle' && (() => {
            const shape = area.shape
            return <>
              <label>X<input type="number" step="0.5" value={shape.x} onChange={(event) => patch(index, { ...area, shape: { ...shape, x: num(event.target.value, -10_000, 10_000) } })} /></label>
              <label>Z<input type="number" step="0.5" value={shape.z} onChange={(event) => patch(index, { ...area, shape: { ...shape, z: num(event.target.value, -10_000, 10_000) } })} /></label>
              <label>{zh ? '半径' : 'Radius'}<input type="number" min="0.5" step="0.5" value={shape.radius} onChange={(event) => patch(index, { ...area, shape: { ...shape, radius: num(event.target.value, 0.5, 200, 3) } })} /></label>
            </>
          })()}
          <button type="button" className="icon-button" title={zh ? '删除区域' : 'Delete area'} onClick={() => onChange(areas.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={13} /></button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...areas, {
        id: `area-${Date.now()}`,
        name: zh ? '新区域' : 'New area',
        shape: structures[0] ? { kind: 'structure', structureId: structures[0].id, padding: 1 } : { kind: 'box', minX: -4, maxX: 4, minZ: -4, maxZ: 4 },
      }])}><Plus size={13} />{zh ? '添加区域' : 'Add area'}</button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Condition groups (shared by stages and node graphs)
// ---------------------------------------------------------------------------

const makeCondition = (
  type: WorldScenarioCondition['type'],
  firstEntityId: string,
  secondEntityId: string,
  firstStructureId: string,
): WorldScenarioCondition => {
  if (type === 'affinity') return { type, actorId: firstEntityId, targetId: secondEntityId || firstEntityId, comparison: 'gte', value: 45 }
  if (type === 'health-ratio') return { type, entityId: firstEntityId, comparison: 'lte', value: 0.4 }
  if (type === 'faction') return { type, entityId: firstEntityId, factionId: 'blue' }
  if (type === 'party-member') return { type, entityId: firstEntityId, status: 'active' }
  if (type === 'clue') return { type, entityId: firstEntityId, clueId: '', minimumConfidence: 0.5 }
  if (type === 'scenario-outcome') return { type, scenarioId: '' }
  if (type === 'visibility') return { type, target: firstStructureId ? { kind: 'structure', id: firstStructureId } : { kind: 'entity', id: firstEntityId }, visible: true }
  if (type === 'in-area') return { type, entityId: firstEntityId, areaId: '' }
  if (type === 'near-entity') return { type, entityId: firstEntityId, targetId: secondEntityId, maxDistanceStuds: 8 }
  if (type === 'relationship') return { type, fromId: firstEntityId, toId: secondEntityId || firstEntityId, metric: 'trust', comparison: 'gte', value: 30 }
  if (type === 'stage-status') return { type, scenarioId: '', stageId: '', status: 'completed' }
  if (type === 'party-at-area') return { type, leaderId: firstEntityId, areaId: '' }
  if (type === 'party-size') return { type, leaderId: firstEntityId, comparison: 'gte', value: 2 }
  if (type === 'definition') return { type, entityId: firstEntityId, definitionId: '' }
  if (type === 'stage-elapsed') return { type, comparison: 'gte', seconds: 30 }
  if (type === 'alive-count') return { type, entityIds: firstEntityId ? [firstEntityId] : [], comparison: 'lte', value: 0 }
  if (type === 'voyage-docked') return { type, entityId: firstEntityId }
  if (type === 'entity-downed') return { type, entityId: firstEntityId, downed: true }
  return { type, entityId: firstEntityId, alive: true }
}

export const ScenarioConditionEditor = ({
  group,
  context,
  currentScenarioId,
  summaryLabel,
  hint,
  onChange,
}: {
  group?: WorldScenarioConditionGroup
  context: ScenarioAuthoringContext
  currentScenarioId?: string
  summaryLabel?: string
  hint?: string
  onChange: (group: WorldScenarioConditionGroup | undefined) => void
}) => {
  const { entities, structures, zh } = context
  const factions = useWorldFactionOptions(zh ? 'zh-CN' : 'en-US')
  const firstEntityId = entities[0]?.id ?? ''
  const secondEntityId = entities[1]?.id ?? firstEntityId
  const firstStructureId = structures[0]?.id ?? ''
  const conditions = group?.conditions ?? []
  const patchCondition = (index: number, condition: WorldScenarioCondition) => onChange({
    mode: group?.mode ?? 'all',
    ...(group?.negate ? { negate: true } : {}),
    conditions: conditions.map((item, itemIndex) => itemIndex === index ? condition : item),
  })
  return (
    <details className="scenario-condition-editor" open={conditions.length > 0}>
      <summary>{zh ? `${summaryLabel ?? '组合条件'}（${conditions.length}）` : `${summaryLabel ?? 'Combined conditions'} (${conditions.length})`}</summary>
      {hint && <p className="scenario-graph-hint">{hint}</p>}
      <div className="scenario-condition-toolbar">
        <select value={group?.mode ?? 'all'} onChange={(event) => onChange({
          mode: event.target.value as 'all' | 'any',
          ...(group?.negate ? { negate: true } : {}),
          conditions,
        })}>
          <option value="all">{zh ? '全部满足' : 'Match all'}</option>
          <option value="any">{zh ? '任一满足' : 'Match any'}</option>
        </select>
        <label><input type="checkbox" checked={group?.negate ?? false} onChange={(event) => onChange({ mode: group?.mode ?? 'all', negate: event.target.checked || undefined, conditions })} />{zh ? '结果取反' : 'Negate'}</label>
      </div>
      {conditions.map((condition, index) => (
        <div className="scenario-condition-row" key={`${condition.type}-${index}`}>
          <select value={condition.type} onChange={(event) => patchCondition(index, makeCondition(event.target.value as WorldScenarioCondition['type'], event.target.value === 'voyage-docked' ? context.passengerIds?.[0] ?? firstEntityId : firstEntityId, secondEntityId, firstStructureId))}>
            <option value="affinity">{zh ? '角色好感' : 'Affinity'}</option>
            <option value="health-ratio">{zh ? '生命比例' : 'Health ratio'}</option>
            <option value="faction">{zh ? '所属阵营' : 'Faction'}</option>
            <option value="party-member">{zh ? '队伍成员' : 'Party member'}</option>
            <option value="clue">{zh ? '持有线索' : 'Known clue'}</option>
            <option value="entity-alive">{zh ? '存活状态' : 'Alive state'}</option>
            <option value="visibility">{zh ? '显隐状态' : 'Visibility'}</option>
            <option value="scenario-outcome">{zh ? '流程结果' : 'Flow outcome'}</option>
            {(Boolean(context.passengerIds?.length) || condition.type === 'voyage-docked') &&
              <option value="voyage-docked">{zh ? '船只已靠岸' : 'Ship docked'}</option>}
            <ExtensionConditionOptions zh={zh} />
          </select>
          <ExtensionConditionFields condition={condition} context={context} currentScenarioId={currentScenarioId} onChange={(next) => patchCondition(index, next)} />
          {condition.type === 'affinity' && <>
            <select value={condition.actorId} onChange={(event) => patchCondition(index, { ...condition, actorId: event.target.value })}>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select>
            <select value={condition.targetId} onChange={(event) => patchCondition(index, { ...condition, targetId: event.target.value })}>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select>
            <select value={condition.comparison} onChange={(event) => patchCondition(index, { ...condition, comparison: event.target.value as 'gte' | 'lte' })}><option value="gte">≥</option><option value="lte">≤</option></select>
            <input type="number" min="-100" max="100" value={condition.value} onChange={(event) => patchCondition(index, { ...condition, value: Math.max(-100, Math.min(100, Number(event.target.value) || 0)) })} />
          </>}
          {condition.type === 'health-ratio' && <>
            <select value={condition.entityId} onChange={(event) => patchCondition(index, { ...condition, entityId: event.target.value })}>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select>
            <select value={condition.comparison} onChange={(event) => patchCondition(index, { ...condition, comparison: event.target.value as 'gte' | 'lte' })}><option value="gte">≥</option><option value="lte">≤</option></select>
            <input type="number" min="0" max="1" step="0.05" value={condition.value} onChange={(event) => patchCondition(index, { ...condition, value: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} />
          </>}
          {(condition.type === 'faction' || condition.type === 'party-member' || condition.type === 'entity-alive' || condition.type === 'clue') && (
            <select value={condition.entityId} onChange={(event) => patchCondition(index, { ...condition, entityId: event.target.value })}>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select>
          )}
          {condition.type === 'faction' && <select aria-label={zh ? '所属阵营' : 'Faction membership'} value={condition.factionId} onChange={(event) => patchCondition(index, { ...condition, factionId: event.target.value })}>
            {!factions.some(faction => faction.id === condition.factionId) && <option value={condition.factionId}>{condition.factionId}</option>}
            {factions.map(faction => <option key={faction.id} value={faction.id}>{faction.name}</option>)}
          </select>}
          {condition.type === 'party-member' && <>
            <select value={condition.leaderId ?? ''} onChange={(event) => patchCondition(index, { ...condition, leaderId: event.target.value || undefined })}><option value="">{zh ? '任意队长' : 'Any leader'}</option>{entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}</select>
            <select value={condition.status ?? ''} onChange={(event) => patchCondition(index, { ...condition, status: event.target.value ? event.target.value as 'active' | 'reserve' : undefined })}><option value="">{zh ? '任意身份' : 'Any status'}</option><option value="active">{zh ? '正式' : 'Active'}</option><option value="reserve">{zh ? '候补' : 'Reserve'}</option></select>
          </>}
          {condition.type === 'entity-alive' && <select value={condition.alive ? 'alive' : 'dead'} onChange={(event) => patchCondition(index, { ...condition, alive: event.target.value === 'alive' })}><option value="alive">{zh ? '存活' : 'Alive'}</option><option value="dead">{zh ? '已倒下' : 'Defeated'}</option></select>}
          {condition.type === 'clue' && <>
            <input value={condition.clueId} placeholder={zh ? '线索 ID' : 'Clue ID'} onChange={(event) => patchCondition(index, { ...condition, clueId: event.target.value })} />
            <label>{zh ? '可信度 ≥' : 'Confidence ≥'}<input type="number" min="0" max="1" step="0.05" value={condition.minimumConfidence ?? 0} onChange={(event) => patchCondition(index, { ...condition, minimumConfidence: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })} /></label>
          </>}
          {condition.type === 'visibility' && <>
            <select value={condition.target.kind} onChange={(event) => {
              const kind = event.target.value as 'entity' | 'structure'
              patchCondition(index, { ...condition, target: { kind, id: kind === 'entity' ? firstEntityId : firstStructureId } })
            }}><option value="entity">{zh ? '单位' : 'Entity'}</option><option value="structure">{zh ? '建筑' : 'Structure'}</option></select>
            <select value={condition.target.id} onChange={(event) => patchCondition(index, { ...condition, target: { ...condition.target, id: event.target.value } })}>{(condition.target.kind === 'entity' ? entities : structures).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            <select value={condition.visible ? 'visible' : 'hidden'} onChange={(event) => patchCondition(index, { ...condition, visible: event.target.value === 'visible' })}><option value="visible">{zh ? '已显示' : 'Visible'}</option><option value="hidden">{zh ? '已隐藏' : 'Hidden'}</option></select>
          </>}
          {condition.type === 'scenario-outcome' && <>
            <input value={condition.scenarioId} placeholder={zh ? '流程 ID' : 'Flow ID'} onChange={(event) => patchCondition(index, { ...condition, scenarioId: event.target.value })} />
            <input value={condition.outcomeId ?? ''} placeholder={zh ? '结果 ID（可选）' : 'Outcome ID (optional)'} onChange={(event) => patchCondition(index, { ...condition, outcomeId: event.target.value || undefined })} />
          </>}
          <button type="button" className="icon-button" onClick={() => {
            const next = conditions.filter((_, itemIndex) => itemIndex !== index)
            onChange(next.length ? { mode: group?.mode ?? 'all', ...(group?.negate ? { negate: true } : {}), conditions: next } : undefined)
          }}><Trash2 size={13} /></button>
        </div>
      ))}
      <button type="button" disabled={!firstEntityId} onClick={() => onChange({
        mode: group?.mode ?? 'all',
        ...(group?.negate ? { negate: true } : {}),
        conditions: [...conditions, makeCondition('affinity', firstEntityId, secondEntityId, firstStructureId)],
      })}><Plus size={13} />{zh ? '添加条件' : 'Add condition'}</button>
    </details>
  )
}

// ---------------------------------------------------------------------------
// Trigger, dialogue and single-action editors (node graph inspector, G4)
// ---------------------------------------------------------------------------

/** Every field of a trigger: event, command, actor, target, parameters, affinity, conditions, alternatives. */
export const ScenarioTriggerEditor = ({ trigger, onChange, context, currentScenarioId }: {
  trigger: WorldScenarioTrigger
  onChange: (trigger: WorldScenarioTrigger) => void
  context: ScenarioAuthoringContext
  currentScenarioId?: string
}) => {
  const { entities, zh } = context
  return <>
    <label>{zh ? '触发事件' : 'Trigger event'}
      <select value={trigger.eventType} onChange={(event) => onChange(withTriggerDefaults(trigger, event.target.value as WorldEvent['type']))}>
        {scenarioTriggerTypes.map((type) => <option key={type} value={type}>{scenarioTriggerLabel(type, zh)}</option>)}
      </select>
    </label>
    {(trigger.eventType === 'command-complete' || trigger.eventType === 'command-issued') && (
      <label>{zh ? '命令类型' : 'Command type'}
        <select value={trigger.commandType ?? ''} onChange={(event) => onChange({ ...trigger, commandType: (event.target.value || undefined) as WorldEntityCommand['type'] | undefined })}>
          <option value="">{zh ? '任意命令' : 'Any command'}</option>
          {commandTypes.map((type) => <option key={type} value={type}>{commandLabel(type, zh)}</option>)}
        </select>
      </label>
    )}
    {trigger.eventType !== 'stage-timer' && (
      <label>{zh ? '发起者' : 'Actor'}
        <EntitySelect value={trigger.actorId} entities={entities} allowEmpty={zh ? '任意单位' : 'Any entity'} onChange={(actorId) => onChange({ ...trigger, actorId: actorId || undefined })} />
      </label>
    )}
    {trigger.eventType !== 'stage-timer' && (
      <label>{zh ? (isAreaTrigger(trigger.eventType) ? '区域' : '目标') : (isAreaTrigger(trigger.eventType) ? 'Area' : 'Target')}
        <ScenarioTriggerTarget trigger={trigger} context={context} onChange={onChange} />
      </label>
    )}
    <ScenarioTriggerParams trigger={trigger} zh={zh} onChange={onChange} />
    <details className="scenario-trigger-advanced" open={Boolean(
      trigger.minimumAffinity !== undefined || trigger.conditions?.conditions.length
      || trigger.readyWhen?.conditions.length || trigger.cancelWhen?.conditions.length || trigger.alternatives?.length,
    )}>
      <summary>{zh ? '高级条件与备选触发' : 'Advanced conditions and alternatives'}</summary>
      <div className="scenario-inspector-detail-fields">
        {trigger.eventType === 'interaction' && (
          <label>{zh ? '最低好感（可选）' : 'Minimum affinity (optional)'}
            <input type="number" min="-100" max="100" value={trigger.minimumAffinity ?? ''} placeholder={zh ? '不限制' : 'No limit'}
              onChange={(event) => onChange({ ...trigger, minimumAffinity: event.target.value === '' ? undefined : num(event.target.value, -100, 100) })} />
          </label>
        )}
        <ScenarioConditionEditor group={trigger.conditions} context={context} currentScenarioId={currentScenarioId} onChange={(conditions) => onChange({ ...trigger, conditions })} />
        <ScenarioConditionEditor group={trigger.readyWhen} context={context} currentScenarioId={currentScenarioId}
          summaryLabel={zh ? '触发后等待条件' : 'Wait after trigger'}
          hint={zh ? '事件只记一次，条件满足前不走出口。' : 'Remember the event and only take this port once the conditions hold.'}
          onChange={(readyWhen) => onChange({ ...trigger, readyWhen })} />
        <ScenarioConditionEditor group={trigger.cancelWhen} context={context} currentScenarioId={currentScenarioId}
          summaryLabel={zh ? '取消本次触发条件' : 'Cancel this trigger when'}
          hint={zh ? '等待期间如果成立，就取消本次触发，重新等待事件。' : 'If true while waiting, discard this occurrence and wait for a new event.'}
          onChange={(cancelWhen) => onChange({ ...trigger, cancelWhen })} />
        <ScenarioAlternativeTriggers
          trigger={trigger}
          context={context}
          onChange={onChange}
          renderConditions={(group, onGroupChange) => <ScenarioConditionEditor group={group} context={context} currentScenarioId={currentScenarioId} onChange={onGroupChange} />}
        />
      </div>
    </details>
  </>
}

/** An ordered list of dialogue lines (speaker, text, seconds). */
export const ScenarioDialogueLinesEditor = ({ lines, onChange, context, idPrefix, addLabel }: {
  lines: WorldScenarioDialogueLine[]
  onChange: (lines: WorldScenarioDialogueLine[]) => void
  context: ScenarioAuthoringContext
  idPrefix: string
  addLabel?: string
}) => {
  const { entities, zh } = context
  const patch = (index: number, line: WorldScenarioDialogueLine) => onChange(lines.map((item, itemIndex) => itemIndex === index ? line : item))
  const move = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= lines.length) return
    const next = [...lines]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }
  const nextLineId = () => {
    const used = new Set(lines.map((line) => line.id))
    for (let index = lines.length + 1; ; index += 1) if (!used.has(`${idPrefix}-l${index}`)) return `${idPrefix}-l${index}`
  }
  return <>
    {lines.map((line, index) => (
      <div className="scenario-dialogue-row" key={line.id}>
        <span>{index + 1}</span>
        <EntitySelect value={line.speakerId} entities={entities} label={zh ? `第 ${index + 1} 句说话角色` : `Line ${index + 1} speaker`} onChange={(speakerId) => patch(index, { ...line, speakerId })} />
        <label><input aria-label={zh ? `第 ${index + 1} 句时长（秒）` : `Line ${index + 1} duration (seconds)`} type="number" min="0.5" max="30" step="0.5" value={line.durationSeconds} onChange={(event) => patch(index, { ...line, durationSeconds: num(event.target.value, 0.5, 30, 3) })} />{zh ? '秒' : 's'}</label>
        <div className="scenario-dialogue-row-tools">
          <button type="button" className="icon-button" title={zh ? '上移' : 'Move up'} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
          <button type="button" className="icon-button" title={zh ? '下移' : 'Move down'} disabled={index === lines.length - 1} onClick={() => move(index, 1)}>↓</button>
          <button type="button" className="icon-button" title={zh ? '删除台词' : 'Delete line'} onClick={() => onChange(lines.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /></button>
        </div>
        <textarea aria-label={zh ? `第 ${index + 1} 句台词` : `Line ${index + 1} text`} rows={2} value={line.text} onChange={(event) => patch(index, { ...line, text: event.target.value })} />
      </div>
    ))}
    <button type="button" disabled={!entities[0]} onClick={() => onChange([...lines, {
      id: nextLineId(),
      speakerId: lines[lines.length - 1]?.speakerId ?? entities[0]?.id ?? '',
      text: zh ? '输入台词……' : 'Enter a line…',
      durationSeconds: 3,
    }])}><Plus size={13} />{addLabel ?? (zh ? '添加台词' : 'Add line')}</button>
  </>
}

/** One action: its type, its fields and the wait before it runs. */
export const ScenarioSingleActionEditor = ({ action, onChange, context }: {
  action: WorldScenarioAction
  onChange: (action: WorldScenarioAction) => void
  context: ScenarioAuthoringContext
}) => {
  const { zh } = context
  const factions = useWorldFactionOptions(zh ? 'zh-CN' : 'en-US')
  const types = [...baseActionTypes, ...extensionActionTypes]
  if (context.passengerIds?.length || action.type === 'start-voyage') types.push('start-voyage')
  return <>
    <label>{zh ? '行为' : 'Action'}
      <select value={action.type} onChange={(event) => {
        const next = newActionFor(event.target.value as WorldScenarioAction['type'], context, factions)
        if (next) onChange({ ...next, ...(action.delaySeconds ? { delaySeconds: action.delaySeconds } : {}) })
      }}>
        {types.map((type) => (
          <option key={type} value={type} disabled={(needsEntity(type) && !context.entities[0]) || (type === 'world-object' && !context.bricks.some((brick) => getVoxelInteractionKind(brick)))}>
            {actionLabel(type, zh)}
          </option>
        ))}
      </select>
    </label>
    <div className="scenario-action-row scenario-single-action">
      <ScenarioActionFields action={action} context={context} onChange={(next) => onChange(next)} />
    </div>
    {action.type === 'teleport' && (
      <TeleportAnimationEditor value={action.animation} includeParty={action.includeParty} zh={zh} onChange={animation => {
        const next = { ...action, animation }
        if (!animation) delete next.animation
        onChange(next)
      }} />
    )}
    <label>{zh ? '先等几秒再执行' : 'Wait before running'}
      <input type="number" min="0" max="120" step="0.5" value={action.delaySeconds ?? 0} onChange={(event) => onChange({ ...action, delaySeconds: num(event.target.value, 0, 120) || undefined })} />
    </label>
  </>
}
