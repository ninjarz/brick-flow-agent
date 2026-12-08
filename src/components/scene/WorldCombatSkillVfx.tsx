import { getWorldMasonryDust, worldMasonryDustSeconds } from '../../lib/worldDestruction'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import {
  CATAPULT_BLAST_RADIUS,
  spawnDebrisFromBricks,
  stepDebrisFragments,
  type ActiveBoulder,
  type DebrisFragment,
} from '../../lib/catapultBallistics'
import { getWorldProjectileFlightSeconds, getWorldProjectileVisuals, sampleWorldProjectilePosition, worldLightningEffectSeconds } from '../../lib/worldProjectiles'
import {
  getSpatialSoundGain,
  playArrowShotSound,
  playCatapultLaunchSound,
  playExplosionSound,
  playHealRepairSound,
  playShieldBlockSound,
  playSpellCastSound,
  playSwordSwingSound,
  updateBattleAmbience,
} from '../../lib/soundEffects'
import { createBattleAudioMixer, type BattleSound, type BattleSoundCue } from '../../lib/worldBattleAudio'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'
import type { WorldEntity, WorldEvent } from '../../types/world'
import { ThirdPersonSkillVfx, type SkillVfxEvent } from './ThirdPersonSkillVfx'

const playBattleSound: Record<BattleSound, (gain: number) => void> = {
  arrow: playArrowShotSound,
  catapult: playCatapultLaunchSound,
  explosion: playExplosionSound,
  heal: playHealRepairSound,
  shield: playShieldBlockSound,
  spell: playSpellCastSound,
  sword: playSwordSwingSound,
}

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
  masonryShape?: SkillVfxEvent['masonryShape']
  end?: SkillVfxEvent['end']
  playLightningCast?: boolean
}

const emptyProjectiles: ActiveBoulder[] = []
const emptyEffects: SkillVfxEvent[] = []
const emptyDebris: DebrisFragment[] = []

const getSkillDuration = (kind: SkillVfxEvent['kind']) => {
  if (kind === 'cleave') return 0.38
  if (kind === 'necro-slash') return 0.38
  if (kind === 'pike-thrust') return 0.3
  if (kind === 'quake-slam') return 0.85
  if (kind === 'fire-blast') return 0.9
  if (kind === 'arrow-hit') return 0.34
  if (kind === 'shield-block') return 0.2
  if (kind === 'heal') return 0.85
  if (kind === 'revive') return 1.2
  return .95
}

/**
 * Unified 3D skill VFX & projectile renderer for autonomous NPC combat:
 * reuses the exact same `ThirdPersonSkillVfx` projectiles, impact effects, and
 * sublimating LDraw brick debris as first-person player attacks.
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
  const projectiles = useMemo(
    () => getWorldProjectileVisuals(events, entities, elapsedSeconds),
    [elapsedSeconds, entities, events],
  )

  const scheduled = useMemo(() => {
    const entityById = new Map(entities.map((entity) => [entity.id, entity]))
    const items: ScheduledWorldSkillFx[] = []
    const lightningHops = new Map<string, number>()
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]
      const lightningDamage = ev.type === 'damage' && ev.projectileKind === 'spell' && ev.origin && ev.impactPoint
      const shieldBlocked = ev.type === 'damage' && Boolean(ev.blocked)
      if ((ev.type !== 'attack' && ev.type !== 'revive' && ev.type !== 'heal' && !lightningDamage && !shieldBlocked) || elapsedSeconds - ev.timeSeconds > 3) continue
      const actor = entityById.get(ev.actorId)
      const target = ev.targetId ? entityById.get(ev.targetId) : undefined
      const actorDef = actor ? worldEntityDefinitionById.get(actor.definitionId) : undefined
      const roleId = actor?.definitionId

      let numericId = 0
      for (let c = 0; c < ev.id.length; c++) numericId = (numericId * 31 + ev.id.charCodeAt(c)) | 0
      numericId = Math.abs(numericId) + 1

      if (shieldBlocked && target && target.health > 0) {
        const duration = getSkillDuration('shield-block')
        if (elapsedSeconds - ev.timeSeconds <= duration) {
          const facing = target.transform.rotationRadians
          items.push({
            eventId: `${ev.id}:block`,
            id: numericId + 700000,
            kind: 'shield-block',
            startTimeSeconds: ev.timeSeconds,
            durationSeconds: duration,
            x: target.transform.x + Math.sin(facing) * 0.72,
            y: target.transform.y + 2.35,
            z: target.transform.z + Math.cos(facing) * 0.72,
            yaw: facing,
            radius: 0.65,
          })
        }
        if (!lightningDamage) continue
      }

      if (ev.type === 'heal' || ev.type === 'revive') {
        const pos = ev.impactPoint ?? target?.transform ?? actor?.transform
        if (!pos) continue
        const duration = getSkillDuration(ev.type)
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: ev.type,
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          yaw: 0,
          radius: ev.type === 'revive' ? 3.2 : 2.1,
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
      } else if (ev.projectileKind === 'fireball' || roleId === 'dragon') {
        const flight = getWorldProjectileFlightSeconds('fireball', dist)
        const startAt = ev.timeSeconds + flight
        const duration = getSkillDuration('fire-blast')
        if (elapsedSeconds - startAt > duration + 0.2) continue
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: 'fire-blast',
          startTimeSeconds: startAt,
          durationSeconds: duration,
          x: impact.x,
          y: Math.max(0.2, impact.y - 0.6),
          z: impact.z,
          yaw,
          radius: 3.4,
        })
      } else if (ev.projectileKind === 'spell' || roleId === 'mage') {
        const cast = `${ev.actorId}:${ev.timeSeconds}`
        const hop = lightningDamage ? (lightningHops.get(cast) ?? 0) + 1 : 0
        lightningHops.set(cast, hop)
        const startAt = ev.timeSeconds + hop * 0.045
        if (elapsedSeconds - startAt > worldLightningEffectSeconds) continue
        items.push({
          eventId: ev.id, id: numericId, kind: 'lightning',
          startTimeSeconds: startAt, durationSeconds: worldLightningEffectSeconds,
          ...origin, end: impact, yaw, radius: 0, playLightningCast: hop === 0,
        })
      } else if (ev.projectileKind === 'arrow' || roleId === 'archer') {
        const startAt = ev.timeSeconds + getWorldProjectileFlightSeconds('arrow', dist)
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
      } else if (roleId === 'golem') {
        const duration = getSkillDuration('quake-slam')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: 'quake-slam',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: impact.x,
          y: Math.max(0.08, (target?.transform.y ?? impact.y - 1.5)),
          z: impact.z,
          yaw,
          radius: 3.5,
        })
      } else if (roleId === 'skeleton') {
        const duration = getSkillDuration('necro-slash')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        const isStructuralStrike = Boolean(ev.targetId && !target)
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: 'necro-slash',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: isStructuralStrike ? impact.x : origin.x,
          y: isStructuralStrike ? Math.max(0.6, impact.y) : Math.max(0.8, origin.y - 0.5),
          z: isStructuralStrike ? impact.z : origin.z,
          yaw,
          radius: 2.3,
        })
      } else if (roleId === 'pikeman') {
        const duration = getSkillDuration('pike-thrust')
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: 'pike-thrust',
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          x: origin.x,
          y: Math.max(0.9, origin.y - 0.3),
          z: origin.z,
          yaw,
          radius: 3.2,
        })
      } else if (roleId !== 'priest') {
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
  const lastWorldTime = useRef(elapsedSeconds)
  const lastPausedFrame = useRef<{ events: WorldEvent[]; debrisVersion: number; elapsedSeconds: number }>()

  const battleAudioRef = useRef<ReturnType<typeof createBattleAudioMixer>>()
  const projectilesRef = useRef<ActiveBoulder[]>([])
  const effectsRef = useRef<SkillVfxEvent[]>([])
  const debrisRef = useRef<DebrisFragment[]>([])
  const debrisDust = useRef<ScheduledWorldSkillFx[]>([])
  const debrisVersion = useRef(0)
  const nextDebrisIdRef = useRef(50000)

  useEffect(() => firstPersonHudStore.subscribeDebrisBurst((cue) => {
    if (cue.bricks.length === 0 || cue.destroyedIds.size === 0) return
    const spawned = spawnDebrisFromBricks(
      cue.bricks,
      cue.destroyedIds,
      cue.impact,
      () => nextDebrisIdRef.current++,
      cue.maxDebris,
    )
    debrisRef.current = [...debrisRef.current.slice(-24), ...spawned]
    const masonry = cue.masonry ? getWorldMasonryDust(cue.bricks, cue.impact) : undefined
    if (masonry || (cue.collapse && cue.destroyedIds.size >= 4)) {
      const id = nextDebrisIdRef.current++
      debrisDust.current = [...debrisDust.current.slice(-3), {
        id, eventId: `debris-dust-${id}`, kind: masonry ? 'masonry-dust' : 'collapse-dust',
        startTimeSeconds: visualTimeRef.current, durationSeconds: masonry ? worldMasonryDustSeconds : 1.45,
        yaw: 0, ...(masonry ?? { ...cue.impact, radius: Math.min(5, 1.8 + Math.sqrt(cue.destroyedIds.size) * .42) }),
      }]
    }
    debrisVersion.current += 1
    invalidate()
  }), [invalidate])

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05)
    if (elapsedSeconds < lastWorldTime.current) {
      visualTimeRef.current = elapsedSeconds
      battleAudioRef.current = createBattleAudioMixer()
      debrisRef.current = []
      debrisDust.current = []
      lastPausedFrame.current = undefined
    }
    lastWorldTime.current = elapsedSeconds
    if (paused) {
      const previous = lastPausedFrame.current
      if (previous?.events === events && previous.elapsedSeconds === elapsedSeconds && previous.debrisVersion === debrisVersion.current) return
      lastPausedFrame.current = { events, elapsedSeconds, debrisVersion: debrisVersion.current }
    } else {
      lastPausedFrame.current = undefined
    }
    // Allow visualTimeRef to coast up to 1.2s past elapsedSeconds so active VFX always finish and vanish cleanly
    // even if simulation ticks slow down or stop at battle end.
    visualTimeRef.current = Math.max(elapsedSeconds, Math.min(elapsedSeconds + 1.2, visualTimeRef.current + (paused ? 0 : dt)))
    const tNow = visualTimeRef.current
    const audioCues: BattleSoundCue[] = []
    const queueAudio = (id: string, kind: BattleSound, point: { x: number; y: number; z: number }) => {
      const gain = getSpatialSoundGain(Math.hypot(
        point.x - camera.position.x, point.y - camera.position.y, point.z - camera.position.z,
      ))
      audioCues.push({ id, kind, gain })
    }

    const nextProjectiles: ActiveBoulder[] = []
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i]
      const age = tNow - p.createdAtSeconds
      if (age < 0 || age >= p.lifetimeSeconds) continue
      const pos = sampleWorldProjectilePosition(p, tNow)
      if (!paused && age < .25) queueAudio(`launch:${p.id}`, p.kind === 'stone' ? 'catapult' : p.kind === 'fireball' ? 'spell' : 'arrow', p.start)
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
        if (!paused && age < .25) {
          const kind: BattleSound | undefined = (fx.kind === 'blast' || fx.kind === 'fire-blast' || fx.kind === 'quake-slam') ? 'explosion'
            : (fx.kind === 'cleave' || fx.kind === 'necro-slash' || fx.kind === 'pike-thrust') ? 'sword'
              : fx.kind === 'shield-block' ? 'shield'
                : fx.kind === 'heal' || fx.kind === 'revive' ? 'heal'
                  : fx.playLightningCast ? 'spell' : undefined
          if (kind) queueAudio(`fx:${fx.eventId}`, kind, fx)
        }
        nextEffects.push({
          id: fx.id,
          kind: fx.kind,
          x: fx.x,
          y: fx.y,
          z: fx.z,
          yaw: fx.yaw,
          radius: fx.radius,
          masonryShape: fx.masonryShape,
          end: fx.end,
          age,
        })
      }
    }

    if (audioCues.length) {
      battleAudioRef.current ??= createBattleAudioMixer()
      const audio = battleAudioRef.current(tNow, audioCues)
      if (audio?.selected) playBattleSound[audio.selected.kind](audio.selected.gain)
      if (audio) updateBattleAmbience(audio.density)
    }

    debrisDust.current = debrisDust.current.filter(fx => tNow - fx.startTimeSeconds < fx.durationSeconds)
    for (const fx of debrisDust.current) nextEffects.push({ ...fx, age: Math.max(0, tNow - fx.startTimeSeconds) })

    if (debrisRef.current.length > 0 && !paused) {
      debrisRef.current = stepDebrisFragments(debrisRef.current, dt)
    }

    // Feed all 6 InstancedMesh batches directly via refs (0 React re-renders per frame!).
    projectilesRef.current = nextProjectiles
    effectsRef.current = nextEffects

    if (!paused && (nextProjectiles.length > 0 || nextEffects.length > 0 || debrisRef.current.length > 0)) {
      invalidate()
    }
  }, -0.5)

  return (
    <ThirdPersonSkillVfx
      projectiles={emptyProjectiles}
      effects={emptyEffects}
      debris={emptyDebris}
      projectilesRef={projectilesRef}
      effectsRef={effectsRef}
      debrisRef={debrisRef}
    />
  )
}
