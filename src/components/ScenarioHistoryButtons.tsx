import { Undo2, Redo2 } from 'lucide-react'
import type { GraphHistory } from './ScenarioStudioControls'

export function ScenarioHistoryButtons({ history, zh }: { history: GraphHistory; zh: boolean }) {
  return <span className="scenario-graph-history" role="group" aria-label={zh ? '编辑历史' : 'Edit history'}>
    <button type="button" title={zh ? '撤销 (Ctrl/⌘ Z)' : 'Undo (Ctrl/⌘ Z)'} aria-label={zh ? '撤销' : 'Undo'} disabled={!history.canUndo} onClick={history.undo}><Undo2 size={15}/></button>
    <button type="button" title={zh ? '重做 (Ctrl/⌘ Shift Z)' : 'Redo (Ctrl/⌘ Shift Z)'} aria-label={zh ? '重做' : 'Redo'} disabled={!history.canRedo} onClick={history.redo}><Redo2 size={15}/></button>
  </span>
}
