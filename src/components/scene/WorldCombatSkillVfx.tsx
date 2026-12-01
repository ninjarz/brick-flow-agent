import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { getWorldProjectileFlightSeconds } from '../../lib/worldProjectiles'
import type { WorldEntity, WorldEvent } from '../../types/world'
import { ThirdPersonSkillVfx, type SkillVfxEvent } from './ThirdPersonSkillVfx'

type ScheduledWorldSkillFx = {
  id: number
  kind: SkillVfxEvent['kind']
  startTimeSeconds: number
  durationSeconds: number
  x: number
  y: number
  z: number
  yaw: number
  radius: number
}

const getSkillDuration = (kind: SkillVfxEvent['kind']) => {
  if (kind === 'cleave') return 0.36
  if (kind === 'arrow-hit') return 0.36
  if (kind === 'heal') return 0.85
  return 0.68
}

/**
 * Renders multi-layered 3D class skill VFX (knight crescent slash, archer emerald arrow hit,
 * catapult shockwave & smoke blast, priest golden light pillar) for autonomous NPC-vs-NPC combat.
 */
export const WorldCombatSkillVfx = ({
  events,
  entities,
  elapsedSeconds,
  paused,
}: {
  events: WorldEvent[]
  entities: WorldEntity[]
  elapsedSeconds: number
  paused: boolean
}) => {
  const scheduled = useMemo(() => {
    const entityById = new Map(entities.map((entity) => [entity.id, entity]))
    const items: ScheduledWorldSkillFx[] = []
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]
      if (ev.type !== 'attack' && ev.type !== 'revive') continue
      const actor = entityById.get(ev.actorId)
      const target = ev.targetId ? entityById.get(ev.targetId) : undefined
      const actorDef = actor ? worldEntityDefinitionById.get(actor.definitionId) : undefined
      const roleId = actor?.definitionId

      let numericId = 0
      for (let c = 0; c < ev.id.length; c++) numericId = (numericId * 31 + ev.id.charCodeAt(c)) | 0
      numericId = Math.abs(numericId) + 1

      if (ev.type === 'revive') {
        const pos = target?.transform ?? actor?.transform
        if (!pos) continue
        const duration = getSkillDuration('heal')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        items.push({
          id: numericId,
          kind: 'heal',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: 0,
          radius: 3.2,
        })
        continue
      }

      const origin = ev.origin ?? (actor && actorDef ? {
        x: actor.transform.x,
        y: actor.transform.y + actorDef.body.attackOriginHeightStuds,
        z: actor.transform.z,
      } : undefined)
      const impact = ev.impactPoint ?? (target ? {
        x: target.transform.x,
        y: target.transform.y + 1.8,
        z: target.transform.z,
      } : undefined)
      if (!origin || !impact) continue

      const dx = impact.x - origin.x
      const dz = impact.z - origin.z
      const dist = Math.hypot(dx, dz)
      const yaw = Math.atan2(dx, dz)

      if (ev.projectileKind === 'stone' || roleId === 'catapult') {
        const flight = getWorldProjectileFlightSeconds('stone', dist)
        const startAt = ev.timeSeconds + flight
        const duration = getSkillDuration('blast')
        if (elapsedSeconds - startAt > duration + 0.2) continue
        items.push({
          id: numericId,
          kind: 'blast',
          startTimeSeconds: startAt,
          durationSeconds: duration,
          x: impact.x,
          y: impact.y,
          z: impact.z,
          yaw,
          radius: 3.2,
        })
      } else if (ev.projectileKind === 'arrow' || roleId === 'archer') {
        const flight = getWorldProjectileFlightSeconds('arrow', dist)
        const startAt = ev.timeSeconds + flight
        const duration = getSkillDuration('arrow-hit')
        if (elapsedSeconds - startAt > duration + 0.2) continue
        items.push({
          id: numericId,
          kind: 'arrow-hit',
          startTimeSeconds: startAt,
          durationSeconds: duration,
          x: impact.x,
          y: impact.y,
          z: impact.z,
          yaw,
          radius: 1.4,
        })
      } else if (roleId === 'priest') {
        const duration = getSkillDuration('heal')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        items.push({
          id: numericId,
          kind: 'heal',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: impact.x,
          y: Math.max(0, impact.y - 1.5),
          z: impact.z,
          yaw,
          radius: 2.6,
        })
      } else {
        // Knight crescent sword slash
        const duration = getSkillDuration('cleave')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        items.push({
          id: numericId,
          kind: 'cleave',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: origin.x,
          y: Math.max(0.8, origin.y - 0.5),
          z: origin.z,
          yaw,
          radius: 2.4,
        })
      }
    }
    return items
  }, [elapsedSeconds, entities, events])

  const visualTimeRef = useRef(elapsedSeconds)
  useEffect(() => {
    visualTimeRef.current = Math.max(visualTimeRef.current, elapsedSeconds)
  }, [elapsedSeconds])

  const [activeEffects, setActiveEffects] = useState<SkillVfxEvent[]>([])

  useFrame((_state, delta) => {
    if (scheduled.length === 0) {
      if (activeEffects.length > 0) setActiveEffects([])
      return
    }
    if (!paused) visualTimeRef.current += Math.min(delta, 0.05)
    const tNow = visualTimeRef.current
    const next: SkillVfxEvent[] = []
    for (let i = 0; i < scheduled.length; i++) {
      const fx = scheduled[i]
      const age = tNow - fx.startTimeSeconds
      if (age >= 0 && age < fx.durationSeconds) {
        next.push({
          id: fx.id,
          kind: fx.kind,
          x: fx.x,
          y: fx.y,
          z: fx.z,
          yaw: fx.yaw,
          radius: fx.radius,
          age,
        })
      }
    }
    if (next.length > 0 || activeEffects.length > 0) {
      setActiveEffects(next)
    }
  })

  if (activeEffects.length === 0) return null
  return <ThirdPersonSkillVfx projectiles={[]} effects={activeEffects} debris={[]} />
}
