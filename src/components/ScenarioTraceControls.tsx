import { CircleCheck, CircleDashed, FastForward, Hourglass, LocateFixed, LockKeyhole, Play } from 'lucide-react'
import type { ScenarioTraceStatus } from '../lib/worldScenarioTrace'
import '../styles/scenario-trace.css'

const marks = {
  active: { Icon: Play, zh: '执行中', en: 'Running' },
  waiting: { Icon: Hourglass, zh: '等待中', en: 'Waiting' },
  completed: { Icon: CircleCheck, zh: '已执行', en: 'Executed' },
  skipped: { Icon: FastForward, zh: '已跳过', en: 'Skipped' },
  unreachable: { Icon: LockKeyhole, zh: '不可达', en: 'Unreachable' },
  pending: { Icon: CircleDashed, zh: '未执行', en: 'Pending' },
} satisfies Record<ScenarioTraceStatus, { Icon: typeof Play; zh: string; en: string }>

export const TraceMark = ({ status, zh, legend }: { status: ScenarioTraceStatus; zh: boolean; legend?: boolean }) => {
  const { Icon, zh: cn, en } = marks[status]
  const label = zh ? cn : en
  return (
    <span className={`scenario-trace-mark trace-${status}`} title={label} role={legend ? undefined : 'img'} aria-label={legend ? undefined : label}>
      <Icon size={14} strokeWidth={2.25} aria-hidden="true" />
      {legend && <span>{label}</span>}
    </span>
  )
}

export const TraceLegend = ({ zh }: { zh: boolean }) => (
  <div className="scenario-trace-legend" role="group" aria-label={zh ? '节点执行状态' : 'Execution states'}>
    {(Object.keys(marks) as ScenarioTraceStatus[]).map(status => <TraceMark key={status} status={status} zh={zh} legend />)}
  </div>
)

export const TraceJump = ({ zh, currentIds, selectedId, locate, compact }: {
  zh: boolean
  currentIds: string[]
  selectedId: string
  locate: (id: string) => void
  compact?: boolean
}) => {
  const count = currentIds.length
  const index = currentIds.indexOf(selectedId)
  const label = compact ? (zh ? '定位当前节点' : 'Locate current node')
    : (zh ? '定位当前节点（所选剧情线）' : 'Locate current node in selected storyline')
  const hint = !count ? (zh ? '本线暂无执行或等待中的节点' : 'No running or waiting nodes in this storyline')
    : count > 1 ? (zh ? '再次点击可轮流定位并行节点' : 'Click again to cycle through concurrent nodes') : label
  return (
    <button type="button" className="scenario-trace-jump" aria-label={label} title={hint} disabled={!count}
      onClick={() => locate(currentIds[(index + 1) % count])}>
      <LocateFixed size={compact ? 15 : 14} aria-hidden="true" />
      {!compact && (count ? (zh ? '定位当前' : 'Locate') : (zh ? '暂无当前节点' : 'No current node'))}
      {count > 1 && <small>{index >= 0 ? `${index + 1}/${count}` : `×${count}`}</small>}
    </button>
  )
}
