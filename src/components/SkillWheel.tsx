import { useMemo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pipette, Users, type LucideIcon } from 'lucide-react'
import { firstPersonHudStore } from '../stores/firstPersonHudStore'
import { getSkillMeta, ModeIcons } from '../lib/skillPresentation'
import './skillWheel.css'

import { defaultSkill, skillLoadout, canEquipSkill, type SkillChoice } from '../lib/firstPersonSkills'

type WheelActionId = 'switch' | 'build' | 'combat' | 'pick'
type WheelItem = { id: WheelActionId; label: string; Icon: LucideIcon }

export function SkillWheel({
  actorId,
  decisionKey,
  role,
  zh,
  weapon,
  equipped,
  mode = 'combat',
  onSetMode,
}: {
  actorId: string
  decisionKey?: string
  role: string
  zh: boolean
  weapon: string
  equipped: boolean
  mode?: 'combat' | 'build'
  onSetMode?: (mode: 'combat' | 'build') => void
}) {
  const loadout = skillLoadout(role, decisionKey ?? actorId)
  const [selected, setSelected] = useState<SkillChoice>(defaultSkill(role))
  const [focus, setFocus] = useState<number | null>(null)

  useEffect(() => {
    const initial = defaultSkill(role)
    setSelected(initial)
    firstPersonHudStore.setEquippedSkill(initial)
  }, [actorId, role])

  useEffect(() => {
    const onEquip = (event: Event) => {
      const next = (event as CustomEvent).detail
      if (!canEquipSkill(role, next, decisionKey ?? actorId)) return
      setSelected(next)
      setMiss('')
      firstPersonHudStore.setEquippedSkill(next)
    }
    window.addEventListener('brick-flow-equip', onEquip)
    return () => window.removeEventListener('brick-flow-equip', onEquip)
  }, [actorId, decisionKey, role])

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

  const setModeRef = useRef(onSetMode)
  setModeRef.current = onSetMode

  const items = useMemo<WheelItem[]>(() => {
    const switchItem: WheelItem = { id: 'switch', label: zh ? '切换队友' : 'Switch ally', Icon: Users }
    if (mode === 'build') {
      return [
        { id: 'combat', label: zh ? '战斗模式' : 'Combat mode', Icon: ModeIcons.combat },
        { id: 'pick', label: zh ? '吸取砖块' : 'Pick brick', Icon: Pipette },
        switchItem,
      ]
    }
    return [
      { id: 'build', label: zh ? '建造模式' : 'Build mode', Icon: ModeIcons.build },
      switchItem,
    ]
  }, [mode, zh])

  const count = items.length
  const angles = useMemo(() => items.map((_, i) => i * 2 * Math.PI / count), [count, items])

  useEffect(() => {
    let index: number | null = null
    let x = 0, y = 0
    const close = () => { index = null; setFocus(null) }
    const choose = () => {
      const id = index === null ? undefined : items[index]?.id
      close()
      if (!id) return
      if (id === 'switch') return void window.dispatchEvent(new Event('brick-flow-fp-switch-ally'))
      if (id === 'pick') return void window.dispatchEvent(new Event('brick-flow-fp-pick-brick'))
      if (id === 'build') return void setModeRef.current?.('build')
      if (id === 'combat') return void setModeRef.current?.('combat')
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
        x = y = 0
        index = -1
        setFocus(index)
      } else if (e.code === 'Enter') choose()
      else if (e.code.startsWith('Arrow')) {
        index = index === null || index < 0 ? 0 : (index + count + (['ArrowLeft', 'ArrowUp'].includes(e.code) ? -1 : 1)) % count
        setFocus(index)
      }
    }
    const move = (e: MouseEvent) => {
      if (index === null) return
      e.stopImmediatePropagation()
      if (document.pointerLockElement) {
        x += e.movementX
        y += e.movementY
        const scale = Math.max(1, Math.hypot(x, y) / 95)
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

  const active = getSkillMeta(selected, weapon, zh)

  return <>
    {equipped && mode === 'combat' && loadout.skills.length > 1 && <span className="fp-equipped">{miss || active.label}</span>}
    {focus !== null && createPortal(<div className="fp-wheel">
      <div className="fp-ring">
        <strong>{focus < 0 ? (zh ? '切换模式 / 队友' : 'Mode / Ally') : items[focus]?.label}</strong>
        <small>{zh ? '松开确认 · 右键取消' : 'Release · Right click cancels'}</small>
        {items.map(({ id, label, Icon }, i) => {
          const angle = angles[i]
          return <div key={id} className="fp-choice" data-active={focus === i} style={{
            left: 50 + 35 * Math.sin(angle) + '%', top: 50 - 35 * Math.cos(angle) + '%',
          }}>
            <Icon size={22} />{label}
          </div>
        })}
      </div>
    </div>, document.body)}
  </>
}
