import type { RenovationPlaytestRoute } from '../lib/renovationPlaytest'

type Props = { zh: boolean } & ({
  phase: 'offer'
  busy: boolean
  error?: string
  onStart: () => void
  onDismiss: () => void
} | {
  phase: 'playing'
  route: RenovationPlaytestRoute
  onExit: () => void
})

export const RenovationPlaytestBar = (props: Props) => {
  const { zh } = props
  if (props.phase === 'offer') return (
    <div className="scenario-playtest-bar renovation-playtest-bar" role="group" aria-label={zh ? '改造完成' : 'Renovation applied'}>
      <span>{zh ? '改造已应用，可以试玩或继续编辑。' : 'Renovation applied. Test the route or keep editing.'}</span>
      {props.error && <span role="alert">{props.error}</span>}
      <button disabled={props.busy} type="button" data-testid="renovation-playtest-start" onClick={props.onStart}>
        {props.busy ? (zh ? '正在准备…' : 'Preparing…') : (zh ? '试玩改造' : 'Playtest renovation')}
      </button>
      <button type="button" data-testid="renovation-continue-editing" onClick={props.onDismiss}>
        {zh ? '继续编辑' : 'Continue editing'}
      </button>
    </div>
  )

  const waypoints = props.route.checkpoints.map(checkpoint => (zh ? checkpoint.nameZh : checkpoint.nameEn) ?? checkpoint.id)
  return (
    <div className="scenario-playtest-bar renovation-playtest-bar" data-testid="renovation-playtest-guide" role="group" aria-label={zh ? '改造试玩路线' : 'Renovation playtest route'}>
      <span>{zh ? '步行路线：' : 'Walk from '}<strong>{waypoints[0]}</strong>{zh ? ' → ' : ' to '}<strong>{waypoints.at(-1)}</strong></span>
      <details>
        <summary>{zh ? '途经点与操作' : 'Waypoints and controls'}</summary>
        <ol>{waypoints.map((name, i) => <li key={props.route.checkpoints[i].id}>{name}</li>)}</ol>
        <span>{zh ? '点击画面后用 WASD 行走。按 Esc 释放鼠标，再点「退出试玩」。作品只保留改造，不保存试玩进度。' : 'Click the viewport, then use WASD to walk. Press Esc to release the pointer, then exit the playtest. Your project keeps the renovation, not play progress.'}</span>
      </details>
      <button type="button" data-testid="renovation-playtest-exit" onClick={props.onExit}>
        {zh ? '退出试玩' : 'Exit playtest'}
      </button>
    </div>
  )
}
