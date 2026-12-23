import { X } from 'lucide-react'
import type { NodeRehearsalPreparation } from '../lib/nodeRehearsalPreparation'
import { useI18n } from '../lib/i18n'

type Props = {
  label: string
  result: NodeRehearsalPreparation
  onChoose: (key: string, id: string) => void
  onPrepared: () => void
  onCurrent: () => void
  onClose: () => void
}

export const NodeRehearsalDialog = ({ label, result, onChoose, onPrepared, onCurrent, onClose }: Props) => {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  return <div className="modal-backdrop node-rehearsal-backdrop" onMouseDown={onClose}>
    <section className="node-rehearsal-dialog" role="dialog" aria-modal="true" aria-labelledby="node-rehearsal-title" onMouseDown={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <header><div><h2 id="node-rehearsal-title">{zh ? '准备节点试演' : 'Prepare node rehearsal'}</h2><p>{label}</p></div><button type="button" className="icon-button" aria-label={t('common.close')} onClick={onClose}><X size={18}/></button></header>
      <div className="node-rehearsal-content">
        <p>{zh ? '前置状态仅在本次临时试演中恢复，不会改动存档。' : 'Prerequisites are restored only in this temporary rehearsal; your save is untouched.'}</p>
        {result.kind === 'choose' && <><h3>{result.title}</h3><div className="node-rehearsal-options">{result.options.map(option => <button key={option.id} type="button" onClick={() => onChoose(result.key, option.id)}>{option.label}</button>)}</div></>}
        {result.kind === 'blocked' && <p className="node-rehearsal-warning">{result.reason}</p>}
        {result.kind === 'ready' && <><h3>{zh ? '仍需在试演中确认' : 'Needs verification during rehearsal'}</h3><ul className="node-rehearsal-warnings">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></>}
      </div>
      <footer>
        <button type="button" onClick={onClose}>{zh ? '取消' : 'Cancel'}</button>
        <button type="button" onClick={onCurrent} title={zh ? '仅切换节点，不还原任何前置状态' : 'Jump to the node without restoring prerequisites'}>{zh ? '仅从当前状态试演' : 'Use current state only'}</button>
        {result.kind === 'ready' && <button type="button" className="node-rehearsal-primary" onClick={onPrepared}>{zh ? '开始试演' : 'Start rehearsal'}</button>}
      </footer>
    </section>
  </div>
}
