import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import {
  CATAPULT_BLAST_RADIUS,
  getBrickIdsInBlastRadius,
  spawnDebrisFromBricks,
  stepDebrisFragments,
  type ActiveBoulder,
  type DebrisFragment,
} from '../../lib/catapultBallistics'
import { getWorldProjectileFlightSeconds, getWorldProjectileVisuals, sampleWorldProjectilePosition } from '../../lib/worldProjectiles'
import {
  getSpatialSoundGain,
  playArrowShotSound,
  playCatapultLaunchSound,
  playExplosionSound,
  playHealRepairSound,
  playSwordSwingSound,
} from '../../lib/soundEffects'
import type { BrickStructure, PlacedBrick } from '../../types/bricks'
import type { WorldEntity, WorldEvent } from '../../types/world'
import { ThirdPersonSkillVfx, type SkillVfxEvent } from './ThirdPersonSkillVfx'

type ScheduledWorldSkillFx = {
  eventId: string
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
  if (kind === 'cleave') return 0.45
  if (kind === 'arrow-hit') return 0.42
  if (kind === 'heal') return 0.9
  return 0.75
}

/**
 * Unified 3D skill VFX & projectile renderer for autonomous NPC combat:
 * reuses the exact same `ThirdPersonSkillVfx` projectiles, impact effects, and
 * sublimating LDraw brick debris as first-person player attacks.
 */
export const WorldCombatSkillVfx = ({
  events,
  entities,
  bricks,
  structures,
  elapsedSeconds,
  paused,
  onDestroyBricks,
}: {
  events: WorldEvent[]
  entities: WorldEntity[]
  bricks: PlacedBrick[]
  structures: BrickStructure[]
  elapsedSeconds: number
  paused: boolean
  onDestroyBricks?: (brickIds: Set<string>) => void
}) => {
  const bricksRef = useRef(bricks)
  const onDestroyBricksRef = useRef(onDestroyBricks)
  bricksRef.current = bricks
  onDestroyBricksRef.current = onDestroyBricks

  const projectiles = useMemo(
    () => getWorldProjectileVisuals(events, entities, elapsedSeconds),
    [elapsedSeconds, entities, events],
  )

  const structureById = useMemo(() => new Map(structures.map(structure => [structure.id, structure])), [structures])
  const structuralHits = useMemo(() => events.flatMap(event => {
    const { id, type, targetId, impactPoint, projectileKind, timeSeconds } = event
    return (type === 'brick-hit' || type === 'structure-hit') && projectileKind !== 'arrow'
      && impactPoint && targetId && elapsedSeconds - timeSeconds <= 0.75
      ? [{ id, type, targetId, impactPoint, projectileKind }] : []
  }), [events, elapsedSeconds])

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
          eventId: ev.id,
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
          eventId: ev.id,
          id: numericId,
          kind: 'blast',
          startTimeSeconds: startAt,
          durationSeconds: duration,
          x: impact.x,
          y: impact.y,
          z: impact.z,
          yaw,
          radius: CATAPULT_BLAST_RADIUS + 0.6,
        })
      } else if (ev.projectileKind === 'arrow' || roleId === 'archer') {
        const flight = getWorldProjectileFlightSeconds('arrow', dist)
        const startAt = ev.timeSeconds + flight
        const duration = getSkillDuration('arrow-hit')
        if (elapsedSeconds - startAt > duration + 0.2) continue
        items.push({
          eventId: ev.id,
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
          eventId: ev.id,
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
        const duration = getSkillDuration('cleave')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        const isStructuralStrike = Boolean(ev.targetId && !target)
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: 'cleave',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: isStructuralStrike ? impact.x : origin.x,
          y: isStructuralStrike ? Math.max(0.6, impact.y) : Math.max(0.8, origin.y - 0.5),
          z: isStructuralStrike ? impact.z : origin.z,
          yaw,
          radius: isStructuralStrike ? 2.2 : 2.4,
        })
      }
    }
    return items
  }, [elapsedSeconds, entities, events])

  const { camera, invalidate } = useThree()
  const visualTimeRef = useRef(elapsedSeconds)
  useEffect(() => {
    // Re-sync directly to authoritative simulation clock so drift or scene resets never hide VFX
    visualTimeRef.current = elapsedSeconds
  }, [elapsedSeconds])

  const triggeredDestructionIdsRef = useRef(new Set<string>())
  useEffect(() => {
    const recentIds = new Set(structuralHits.map(hit => hit.id))
    for (const id of triggeredDestructionIdsRef.current) {
      if (!recentIds.has(id)) triggeredDestructionIdsRef.current.delete(id)
    }
  }, [structuralHits])
  const playedAudioIdsRef = useRef(new Set<string>())
  const debrisRef = useRef<DebrisFragment[]>([])
  const nextDebrisIdRef = useRef(50000)

  const [renderProjectiles, setRenderProjectiles] = useState<ActiveBoulder[]>([])
  const [activeEffects, setActiveEffects] = useState<SkillVfxEvent[]>([])
  const [renderDebris, setRenderDebris] = useState<DebrisFragment[]>([])

  useEffect(() => {
    const onCollapseDebris = (event: Event) => {
      const falling = (event as CustomEvent<{ bricks?: PlacedBrick[] }>).detail?.bricks
      if (!falling || falling.length === 0) return
      const ids = new Set(falling.map((b) => b.id))
      const first = falling[0]
      const origin = {
        x: first.pose.xStud,
        y: Math.max(0.5, first.pose.yStud - 0.5),
        z: first.pose.zStud,
      }
      const spawned = spawnDebrisFromBricks(
        falling,
        ids,
        origin,
        () => nextDebrisIdRef.current++,
        24,
      )
      debrisRef.current = [...debrisRef.current.slice(-24), ...spawned]
      invalidate()
    }
    window.addEventListener('brick-flow-spawn-collapse-debris', onCollapseDebris)
    return () => window.removeEventListener('brick-flow-spawn-collapse-debris', onCollapseDebris)
  }, [invalidate])

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05)
    if (!paused) visualTimeRef.current += dt
    const tNow = visualTimeRef.current

    // Confirmed structural hits remove masonry: stone boulders blast all nearby bricks
    // within CATAPULT_BLAST_RADIUS (matching first-person catapult destruction).
    if (!paused && structuralHits.length > 0) {
      const destroyedIds = new Set<string>()
      for (const hit of structuralHits) {
        if (triggeredDestructionIdsRef.current.has(hit.id)) continue
        triggeredDestructionIdsRef.current.add(hit.id)
        const impact = hit.impactPoint
        const isStone = hit.projectileKind === 'stone'
        const candidateBricks = isStone
          ? bricksRef.current.filter((brick) => !destroyedIds.has(brick.id))
          : (() => {
              const targetIds = new Set(hit.type === 'structure-hit' ? structureById.get(hit.targetId)?.brickIds : [hit.targetId])
              return targetIds.size > 0
                ? bricksRef.current.filter((brick) => targetIds.has(brick.id) && !destroyedIds.has(brick.id))
                : []
            })()
        if (candidateBricks.length === 0) continue
        const blastRadius = isStone ? CATAPULT_BLAST_RADIUS : 2.2
        const hitIds = getBrickIdsInBlastRadius(candidateBricks, impact, blastRadius)
        if (hit.type === 'brick-hit' && !destroyedIds.has(hit.targetId)) hitIds.add(hit.targetId)
        for (const id of hitIds) destroyedIds.add(id)
        if (hitIds.size === 0) continue
        const spawned = spawnDebrisFromBricks(candidateBricks, hitIds, impact, () => nextDebrisIdRef.current++, isStone ? 24 : 14)
        debrisRef.current = [...debrisRef.current.slice(-24), ...spawned]
      }
      if (destroyedIds.size > 0) onDestroyBricksRef.current?.(destroyedIds)
    }

    const nextProjectiles: ActiveBoulder[] = []
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i]
      const age = tNow - p.createdAtSeconds
      if (age < 0 || age >= p.lifetimeSeconds) continue
      const pos = sampleWorldProjectilePosition(p, tNow)
      if (!paused && age < 0.25) {
        const audioKey = `launch:${p.id}`
        if (!playedAudioIdsRef.current.has(audioKey)) {
          playedAudioIdsRef.current.add(audioKey)
          if (playedAudioIdsRef.current.size > 200) {
            playedAudioIdsRef.current.clear()
            playedAudioIdsRef.current.add(audioKey)
          }
          const dist = Math.hypot(
            pos.x - camera.position.x,
            pos.y - camera.position.y,
            pos.z - camera.position.z,
          )
          const gain = getSpatialSoundGain(dist)
          if (gain > 0.01) {
            if (p.kind === 'stone') playCatapultLaunchSound(gain)
            else playArrowShotSound(gain)
          }
        }
      }
      const nextPos = sampleWorldProjectilePosition(p, Math.min(p.createdAtSeconds + p.lifetimeSeconds, tNow + 0.02))
      const invStep = 1 / 0.02
      let numericId = 0
      for (let c = 0; c < p.id.length; c++) numericId = (numericId * 31 + p.id.charCodeAt(c)) | 0
      nextProjectiles.push({
        id: Math.abs(numericId) + 100000,
        kind: p.kind,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        vx: (nextPos.x - pos.x) * invStep,
        vy: (nextPos.y - pos.y) * invStep,
        vz: (nextPos.z - pos.z) * invStep,
        age,
      })
    }

    const nextEffects: SkillVfxEvent[] = []
    for (let i = 0; i < scheduled.length; i++) {
      const fx = scheduled[i]
      const age = tNow - fx.startTimeSeconds
      if (age >= 0 && age < fx.durationSeconds) {
        if (!paused && age < 0.25) {
          const audioKey = `fx:${fx.eventId}`
          if (!playedAudioIdsRef.current.has(audioKey)) {
            playedAudioIdsRef.current.add(audioKey)
            if (playedAudioIdsRef.current.size > 200) {
              playedAudioIdsRef.current.clear()
              playedAudioIdsRef.current.add(audioKey)
            }
            const dist = Math.hypot(
              fx.x - camera.position.x,
              fx.y - camera.position.y,
              fx.z - camera.position.z,
            )
            const gain = getSpatialSoundGain(dist)
            if (gain > 0.01) {
              if (fx.kind === 'blast') playExplosionSound(gain)
              else if (fx.kind === 'cleave') playSwordSwingSound(gain)
              else if (fx.kind === 'heal') playHealRepairSound(gain)
            }
          }
        }
        nextEffects.push({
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

    if (debrisRef.current.length > 0 && !paused) {
      debrisRef.current = stepDebrisFragments(debrisRef.current, dt)
    }

    if (nextProjectiles.length > 0 || renderProjectiles.length > 0) {
      setRenderProjectiles(nextProjectiles)
    }
    if (nextEffects.length > 0 || activeEffects.length > 0) {
      setActiveEffects(nextEffects)
    }
    if (debrisRef.current.length > 0 || renderDebris.length > 0) {
      setRenderDebris([...debrisRef.current])
    }
    if (nextProjectiles.length > 0 || nextEffects.length > 0 || debrisRef.current.length > 0) {
      invalidate()
    }
  })

  if (renderProjectiles.length === 0 && activeEffects.length === 0 && renderDebris.length === 0) return null
  return <ThirdPersonSkillVfx projectiles={renderProjectiles} effects={activeEffects} debris={renderDebris} />
}
