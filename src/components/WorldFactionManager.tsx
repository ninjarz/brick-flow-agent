import { createId } from '../lib/planUtils'
import { referencesFaction } from './worldFactionReferences'
import { useState } from 'react'
import { setFactionDiplomacy } from '../lib/worldCeasefire'
import { getFactionRelation, upsertWorldFaction } from '../lib/worldFactions'
import { useI18n } from '../lib/i18n'
import type { WorldFactionRelation, WorldState } from '../types/world'
import { useWorldFactionOptions } from './WorldFactionContext'
import './world-faction-manager.css'

type Apply = (update: (world: WorldState) => WorldState) => void
const relations = { allied: ['友好', 'Allied'], neutral: ['中立', 'Neutral'], hostile: ['敌对', 'Hostile'] } as const
const normalizeName = (s: string) => s.trim().normalize('NFKC').toLowerCase()

export function WorldFactionManager({ world, onEdit }: { world: WorldState; onEdit?: Apply }) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const options = useWorldFactionOptions()
  const [picked, setPicked] = useState('blue')
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#327966')
  const selected = options.find(f => f.id === picked) ?? options[0]
  const custom = world.factions?.some(f => f.id === selected.id)
  const isReferenced = (s: WorldState) => s.entities.some(e => e.factionId === selected.id) || referencesFaction(s.scenarios, selected.id)
  const busy = custom && isReferenced(world)
  const duplicate = options.some(f => normalizeName(f.name) === normalizeName(name))
  const add = () => {
    if (!onEdit || !name.trim() || duplicate) return
    const id = createId('faction')
    onEdit(s => upsertWorldFaction(s, { id, name: name.trim(), color }))
    setPicked(id); setName(''); setAdding(false)
  }
  return <section className="world-faction-manager" aria-label={zh ? '阵营管理' : 'Faction management'}>
    <header><div><h4>{zh ? '阵营管理' : 'Factions'}</h4>
      <p>{zh ? '先建阵营，再在角色面板里分配。两个阵营之间只需设置一次关系。' : 'Create factions here, then assign characters in their panel. Set each relationship once for both sides.'}</p></div>
      {onEdit && !adding && <button type="button" onClick={() => setAdding(true)}>{zh ? '＋ 新建阵营' : '+ New faction'}</button>}</header>
    {onEdit && adding && <form className="world-faction-create" onSubmit={e => { e.preventDefault(); add() }}>
      <label>{zh ? '名称' : 'Name'}<input autoFocus maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder={zh ? '例如：摩云洞' : 'e.g. Cloud Cave'} /></label>
      <label>{zh ? '颜色' : 'Color'}<input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>
      <button type="submit" disabled={!name.trim() || duplicate}>{zh ? '创建' : 'Create'}</button>
      <button type="button" onClick={() => { setAdding(false); setName('') }}>{zh ? '取消' : 'Cancel'}</button>
      {duplicate && <small role="status">{zh ? '名称已存在。' : 'Name already in use.'}</small>}
    </form>}
    <label className="world-faction-picker">{zh ? '当前阵营' : 'Selected faction'}
      <select value={selected.id} onChange={e => setPicked(e.target.value)}>{options.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    {onEdit && custom && <div className="world-faction-create" key={selected.id}>
      <label>{zh ? '修改名称' : 'Rename'}<input key={selected.name} maxLength={40} defaultValue={selected.name}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
        onBlur={e => { const val = e.target.value.trim(); if (!val || options.some(f => f.id !== selected.id && normalizeName(f.name) === normalizeName(val))) { e.target.value = selected.name; return }
          if (val !== selected.name) onEdit(s => upsertWorldFaction(s, { ...selected, name: val })) }} /></label>
      <label>{zh ? '阵营颜色' : 'Faction color'}<input type="color" value={selected.color} onChange={e => { const newColor = e.target.value; onEdit(s => upsertWorldFaction(s, { ...selected, color: newColor })) }} /></label>
      <button type="button" disabled={busy} onClick={() => {
        onEdit(s => isReferenced(s) ? s : ({ ...s, factions: s.factions?.filter(f => f.id !== selected.id),
          factionRelations: s.factionRelations?.filter(r => r.a !== selected.id && r.b !== selected.id) }))
        setPicked('blue')
      }}>{zh ? '删除阵营' : 'Delete faction'}</button>
      {busy && <small>{zh ? '角色或剧本仍在使用，不能删除。' : 'Used by a character or story; cannot delete.'}</small>}
    </div>}
    <div className="world-faction-relations">{options.filter(f => f.id !== selected.id).map(f => <label key={f.id}>
      <span><i style={{ backgroundColor: f.color }} />{f.name}</span>
      <select disabled={!onEdit} aria-label={zh ? `${selected.name}与${f.name}的关系` : `${selected.name} ↔ ${f.name}`}
        value={getFactionRelation(world, selected.id, f.id)} onChange={e => { const value = e.target.value as WorldFactionRelation['relation']; onEdit?.(s => setFactionDiplomacy(s, selected.id, f.id, value)) }}>
        {(Object.keys(relations) as (keyof typeof relations)[]).map(r => <option key={r} value={r}>{relations[r][zh ? 0 : 1]}</option>)}</select>
    </label>)}</div>
  </section>
}
