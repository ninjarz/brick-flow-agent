import { techniques, isTechnique } from '../lib/battleEffects'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { useMemo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { HeartPulse, Swords, Users, Sparkles, Shield, Crosshair, Zap, Sun } from 'lucide-react'
import { useFirstPersonHudSelector } from '../stores/firstPersonHudStore'
import './skillWheel.css'

import { skillInfo, defaultSkill, skillLoadout, skillKey, type SkillChoice } from '../lib/firstPersonSkills'

export function SkillWheel({ actorId, decisionKey, role, zh, weapon, selectSlot, equipped }: {
  actorId: string; decisionKey?: string; role: string; zh: boolean; weapon: string; selectSlot: (slot: number) => void; equipped: boolean
}) {
  const loadout = skillLoadout(role, decisionKey ?? actorId)
  const [selected, setSelected] = useState<SkillChoice>(defaultSkill(role))
  const [focus, setFocus] = useState<number | null>(null)
  const deadlines = useFirstPersonHudSelector(state => state.skillReadyAt)
  const [now, setNow] = useState(0)
  const open = focus !== null
  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(() => setNow(performance.now() / 1000), 100)
    return () => window.clearInterval(timer)
  }, [open])
  const [miss, setMiss] = useState('')
  useEffect(() => {
    let timer: number
    const notify = (event: Event) => {
      setMiss(event.type === 'brick-flow-revive-miss'
        ? (zh ? '请靠近并瞄准倒下的队友' : 'Move closer and aim at a fallen ally')
        : (selected === 'mercy' || selected === 'cleanse' || selected === 'defend') ? (zh ? '附近没有可救治的队友' : 'No wounded ally in sight')
          : (zh ? '攻击范围内没有可见敌人' : 'No visible enemy in range'))
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setMiss(''), 1500)
    }
    window.addEventListener('brick-flow-revive-miss', notify)
    window.addEventListener('brick-flow-pilgrim-miss', notify)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('brick-flow-revive-miss', notify)
      window.removeEventListener('brick-flow-pilgrim-miss', notify)
    }
  }, [selected, zh])
  const slot = useRef(selectSlot)
  slot.current = selectSlot
  const items = useMemo(() => {
    const presentation = {
      weapon: { label: weapon, Icon: Swords },
      staffSweep: { label: zh ? '横扫千军' : 'Staff sweep', Icon: Sun },
      rakeFan: { label: zh ? '九齿横耙' : 'Rake sweep', Icon: Swords },
      riverPierce: { label: zh ? '破浪刺' : 'Wave thrust', Icon: Crosshair },
      mercy: { label: zh ? '慈悲救急' : 'Mercy', Icon: Sparkles },
      bash: { label: zh ? '盾击' : 'Shield bash', Icon: Shield },
      volley: { label: zh ? '三连散射' : 'Volley', Icon: Crosshair },
      bolt: { label: zh ? '聚雷' : 'Thunderbolt', Icon: Zap },
      blessing: { label: zh ? '群体祈福' : 'Blessing', Icon: Sun },
      heal: { label: zh ? '恢复' : 'Heal', Icon: HeartPulse },
      revive: { label: zh ? '复活' : 'Revive', Icon: Sparkles },
    }
    const skills = loadout.skills.map(id => isTechnique(id)
      ? { id, label: techniques[id][zh ? 0 : 1], Icon: Sparkles } : { id, ...presentation[id] })
    const pivot = role === 'priest' ? 4 : skills.length
    return [...skills.slice(0, pivot), { id: 'switch' as const, label: zh ? '切换队友' : 'Switch ally', Icon: Users },
      ...skills.slice(pivot)]
  }, [loadout, weapon, zh, role])
  const count = items.length
  // Keep the priest's four original directions, adding blessing at lower left.
  const angles = useMemo(() => role === 'priest' && count >= 5
    ? [0, Math.PI / 2, Math.PI, 1.25 * Math.PI, 1.5 * Math.PI, 1.75 * Math.PI, .25 * Math.PI, .75 * Math.PI].slice(0, count)
    : items.map((_, i) => i * 2 * Math.PI / count), [count, items, role])
  useEffect(() => {
    let index: number | null = null
    let x = 0, y = 0
    const close = () => { index = null; setFocus(null) }
    const choose = () => {
      const id = index === null ? undefined : items[index]?.id
      close()
      if (!id) return
      if (id === 'switch') return void window.dispatchEvent(new Event('brick-flow-fp-switch-ally'))
      slot.current(0)
      setMiss('')
      setSelected(id)
      window.dispatchEvent(new CustomEvent('brick-flow-equip', { detail: id }))
    }
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true],[role=dialog]')) return
      if (e.code !== 'Tab' && index === null) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.code === 'Escape') close()
      else if (e.code === 'Tab' && index === null) {
        setNow(performance.now() / 1000)
        x = y = 0
        index = -1
        setFocus(index)
      } else if (e.code === 'Enter') choose()
      else if (e.code.startsWith('Arrow')) {
        index = index === null || index < 0 ? 0 : (index + count + (['ArrowLeft','ArrowUp'].includes(e.code) ? -1 : 1)) % count
        setFocus(index)
      }
    }
    const move = (e: MouseEvent) => {
      if (index === null) return
      e.stopImmediatePropagation()
      if (document.pointerLockElement) {
        x += e.movementX
        y += e.movementY
        const scale = Math.max(1, Math.hypot(x,y) / 95)
        x /= scale
        y /= scale
      } else {
        x = e.clientX - innerWidth / 2
        y = e.clientY - innerHeight / 2
      }
      const direction = Math.atan2(x, -y)
      index = Math.hypot(x, y) < 18 ? -1 : angles.reduce((best, angle, i) =>
        Math.cos(direction - angle) > Math.cos(direction - angles[best]) ? i : best, 0)
      setFocus(index)
    }
    const down = (e: MouseEvent) => {
      if (index === null) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.button === 0) choose()
      else close()
    }
    const release = (e: KeyboardEvent) => {
      if (e.code !== 'Tab' || index === null) return
      e.preventDefault()
      e.stopImmediatePropagation()
      choose()
    }
    window.addEventListener('keyup', release, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('mousemove', move, true)
    window.addEventListener('mousedown', down, true)
    window.addEventListener('blur', close)
    document.addEventListener('pointerlockchange', close)
    return () => {
      window.removeEventListener('keyup', release, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('mousemove', move, true)
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('blur', close)
      document.removeEventListener('pointerlockchange', close)
    }
  }, [angles, count, items])
  const definition = worldEntityDefinitionById.get(role)
  const hovered = focus !== null ? items[focus]?.id : undefined
  const info = definition && hovered && hovered !== 'switch' ? skillInfo(definition, hovered, zh) : undefined
  const active = items.find(item => item.id === selected)
  return <>
    {equipped && loadout.skills.length > 1 && <span className="fp-equipped">{miss || active?.label}</span>}
    {focus !== null && createPortal(<div className="fp-wheel">
      <div className="fp-ring">
        <strong>{focus < 0 ? (zh ? '选择技能' : 'Choose') : items[focus]?.label}</strong>
        {info?.map(line => <small key={line}>{line}</small>)}
        <small>{zh ? '松开确认 · 右键取消' : 'Release · Right click cancels'}</small>
        {items.map(({ id, label, Icon }, i) => {
          const remaining = id === 'switch' ? 0 : (deadlines[skillKey(actorId, id)] ?? 0) - now
          const angle = angles[i]
          return <div key={id} className="fp-choice" data-active={focus === i} style={{
            left: 50 + 35 * Math.sin(angle) + '%', top: 50 - 35 * Math.cos(angle) + '%',
          }}>
            <Icon size={22}/>{label}
            {remaining > 0 && <span className="fp-remaining">{(Math.ceil(remaining * 10) / 10).toFixed(1)}s</span>}
          </div>
        })}
      </div>
    </div>, document.body)}
  </>
}
