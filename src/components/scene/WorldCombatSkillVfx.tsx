import { locateSound } from '../../lib/worldActorAudio'
import { getWorldImpactAge, type WorldImpactPlayback } from '../../lib/worldCombatPresentation'
import { getMeleeContact } from '../../lib/worldMeleePresentation'
import { getWorldMasonryDust, worldMasonryDustSeconds } from '../../lib/worldDestruction'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { getWorldProjectileProfile } from '../../data/worldProjectileProfiles'
import {
  CATAPULT_BLAST_RADIUS,
  MAX_STORY_COLLAPSE_PIECES,
  spawnDebrisFromBricks,
  stepDebrisFragments,
  type ActiveBoulder,
  type DebrisFragment,
} from '../../lib/catapultBallistics'
import { getWorldAttackVisualProfile, getWorldProjectileFlightSeconds, getWorldProjectileVisuals, sampleWorldProjectilePosition, worldLightningEffectSeconds } from '../../lib/worldProjectiles'
import {
  playArrowShotSound,
  playCatapultLaunchSound,
  playExplosionSound,
  playHealRepairSound,
  playHeavyContactSound,
  playShieldBlockSound,
  playSpellCastSound,
  playSwordSwingSound,
  updateBattleAmbience,
} from '../../lib/soundEffects'
import { createBattleAudioMixer, type BattleSound, type BattleSoundCue } from '../../lib/worldBattleAudio'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'
import type { WorldEntity, WorldEvent } from '../../types/world'
import { getRangedSigil, rangedWindup, releaseSeconds } from './rangedSigils'
import { ThirdPersonSkillVfx, type SkillVfxEvent } from './ThirdPersonSkillVfx'

const playBattleSound: Record<BattleSound, (gain: number, pan?: number) => void> = {
  arrow: playArrowShotSound,
  catapult: playCatapultLaunchSound,
  explosion: playExplosionSound,
  heal: playHealRepairSound,
  shield: playShieldBlockSound,
  spell: playSpellCastSound,
  sword: playSwordSwingSound,
  slam: playHeavyContactSound,
}

type ScheduledWorldSkillFx = {
  eventId: string
  id: number
  kind: SkillVfxEvent['kind']
  sigil?: SkillVfxEvent['sigil']
  startTimeSeconds: number
  durationSeconds: number
  x: number
  y: number
  z: number
  yaw: number
  radius: number
  color?: string
  accentColor?: string
  swingGain?: number
  sound?: BattleSound
  masonryShape?: SkillVfxEvent['masonryShape']
  end?: SkillVfxEvent['end']
  playLightningCast?: boolean
  confirmedImpact?: boolean
  melee?: SkillVfxEvent['melee']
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
    const entityById = new Map<string, WorldEntity>()
    const items: ScheduledWorldSkillFx[] = []
    for (let i = 0; i < entities.length; i++) {
      const actor = entities[i]
      entityById.set(actor.id, actor)
      const charge = rangedWindup(actor, elapsedSeconds, i)
      if (charge) items.push(charge)
    }
    const lightningHops = new Map<string, number>()
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]
      const lightningDamage = ev.type === 'damage' && ev.projectileKind === 'spell' && ev.origin && ev.impactPoint
      const shieldBlocked = ev.type === 'damage' && Boolean(ev.blocked)
      if ((ev.type !== 'attack' && ev.type !== 'revive' && ev.type !== 'heal' && ev.type !== 'projectile-impact' && !lightningDamage && !shieldBlocked) || elapsedSeconds - ev.timeSeconds > 3) continue
      const actor = entityById.get(ev.actorId)
      const target = ev.targetId ? entityById.get(ev.targetId) : undefined
      const actorDef = actor ? worldEntityDefinitionById.get(actor.definitionId) : undefined
      const roleId = actor?.definitionId

      let numericId = 0
      for (let c = 0; c < ev.id.length; c++) numericId = (numericId * 31 + ev.id.charCodeAt(c)) | 0
      numericId = Math.abs(numericId) + 1

      if (ev.type === 'projectile-impact') {
        if (ev.projectileKind === 'stone' && ev.impactPoint && elapsedSeconds - ev.timeSeconds <= 1.2) {
          const spec = getWorldProjectileProfile('stone').impactVfx
          items.push({
            eventId: ev.id, id: numericId, kind: spec.kind,
            startTimeSeconds: ev.timeSeconds, durationSeconds: getSkillDuration(spec.kind),
            ...ev.impactPoint, yaw: 0, radius: spec.radiusStuds ?? CATAPULT_BLAST_RADIUS + 0.6,
            color: spec.color, accentColor: spec.accentColor, sound: spec.sound,
            confirmedImpact: true,
          })
        }
        continue
      }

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
          color: ev.type === 'heal' ? actorDef?.support?.heal?.vfxColor : undefined,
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

      const attackProfile = getWorldAttackVisualProfile(ev, actorDef)
      const projectileKind = ev.projectileKind ?? attackProfile?.projectileKind
      // Stone blast comes from the resolved simulation event, never launch prediction.
      if (projectileKind === 'stone') continue
      if (projectileKind) {
        const profile = getWorldProjectileProfile(projectileKind)
        if (profile.meshStyle === 'instant-beam') {
          const cast = `${ev.actorId}:${ev.timeSeconds}`
          const hop = lightningDamage ? (lightningHops.get(cast) ?? 0) + 1 : 0
          lightningHops.set(cast, hop)
          const startAt = ev.timeSeconds + hop * 0.045
          if (elapsedSeconds - startAt > worldLightningEffectSeconds) continue
          items.push({
            eventId: ev.id,
            id: numericId,
            kind: 'lightning',
            startTimeSeconds: startAt,
            durationSeconds: worldLightningEffectSeconds,
            ...origin,
            end: impact,
            yaw,
            radius: 0,
            color: profile.impactVfx.color,
            accentColor: profile.impactVfx.accentColor,
            sound: profile.impactVfx.sound,
            playLightningCast: hop === 0,
          })
        } else {
          const flight = getWorldProjectileFlightSeconds(projectileKind, dist)
          const startAt = ev.timeSeconds + flight
          const sigil = getRangedSigil(projectileKind)
          const vfxKind = sigil ? 'ranged-impact' : profile.impactVfx.kind
          const duration = sigil ? releaseSeconds : getSkillDuration(vfxKind)
          if (elapsedSeconds - startAt > duration + 0.2) continue
          items.push({
            eventId: ev.id,
            id: numericId,
            kind: vfxKind,
            sigil,
            startTimeSeconds: startAt,
            durationSeconds: duration,
            x: impact.x,
            y: vfxKind === 'fire-blast' ? Math.max(0.2, impact.y - 0.6) : vfxKind === 'quake-slam' ? Math.max(0.08, (target?.transform.y ?? impact.y - 1.5)) : impact.y,
            z: impact.z,
            yaw,
            radius: profile.impactVfx.radiusStuds ?? 2.2,
            color: profile.impactVfx.color,
            accentColor: profile.impactVfx.accentColor ?? profile.trailColor,
            sound: profile.impactVfx.sound,
          })
        }
      } else {
        if (ev.type !== 'attack') continue
        const meleeVfx = attackProfile?.vfx
        const vfxKind = meleeVfx?.kind ?? (roleId === 'priest' ? undefined : 'cleave')
        if (!vfxKind || (vfxKind === 'heal' && roleId === 'priest')) continue
        // Melee resolves atomically with attack, damage and downing. Do not
        // restart an effect for every splash target or use the coasting FX clock.
        if (vfxKind === 'cleave' && actorDef && (roleId === 'monkey-king' || roleId === 'rake-warrior')) {
          const groundY = target ? impact.y - (worldEntityDefinitionById.get(target.definitionId)?.body.heightStuds ?? 2) * .55 : impact.y
          const contact = getMeleeContact(actorDef, origin, impact, groundY)
          if (contact) {
            if (elapsedSeconds - ev.timeSeconds <= contact.durationSeconds + .15) {
              items.push({
                eventId: ev.id, id: numericId, kind: vfxKind, yaw,
                startTimeSeconds: ev.timeSeconds, confirmedImpact: true, ...contact,
              })
            }
            continue
          }
        }
        const duration = getSkillDuration(vfxKind)
        if (elapsedSeconds - ev.timeSeconds > duration + 0.15) continue
        const isStructuralStrike = Boolean(ev.targetId && !target)
        const atImpact = vfxKind === 'quake-slam' || isStructuralStrike
        items.push({
          eventId: ev.id,
          id: numericId,
          kind: vfxKind,
          startTimeSeconds: ev.timeSeconds,
          durationSeconds: duration,
          confirmedImpact: true,
          x: atImpact ? impact.x : origin.x,
          y: vfxKind === 'quake-slam'
            ? Math.max(0.08, (target?.transform.y ?? impact.y - 1.5))
            : vfxKind === 'pike-thrust'
              ? Math.max(0.9, origin.y - 0.3)
              : isStructuralStrike
                ? Math.max(0.6, impact.y)
                : Math.max(0.8, origin.y - 0.5),
          z: atImpact ? impact.z : origin.z,
          yaw,
          radius: meleeVfx?.radiusStuds ?? (isStructuralStrike ? 2.2 : 2.4),
          color: meleeVfx?.color,
          accentColor: meleeVfx?.accentColor,
          swingGain: (ev.amount ?? actorDef?.combat.damage ?? 0) >= 20 ? 1.18 : .92,
          sound: meleeVfx?.sound,
        })
      }
    }
    return items
  }, [elapsedSeconds, entities, events])

  const { camera, invalidate } = useThree()
  const visualTimeRef = useRef(elapsedSeconds)
  const lastWorldTime = useRef(elapsedSeconds)
  const flightClock = useRef(elapsedSeconds)
  const impactPresentation = useRef<WorldImpactPlayback>(new Map())
  const lastPausedFrame = useRef<{ events: WorldEvent[]; debrisVersion: number; elapsedSeconds: number }>()

  const battleAudioRef = useRef<ReturnType<typeof createBattleAudioMixer>>()
  const projectilesRef = useRef<ActiveBoulder[]>([])
  const footprints = useRef<{ runner: string; start: number; puff: SkillVfxEvent }[]>([])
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
      cue.collapse ? 'support-loss' : 'blast',
    )
    // A combat spark during the fall must not evict most of the wall.
    const all = [...debrisRef.current, ...spawned]
    debrisRef.current = [...all.filter(f => f.collapseBrickId).slice(-MAX_STORY_COLLAPSE_PIECES),
      ...all.filter(f => !f.collapseBrickId).slice(-48)]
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
      flightClock.current = elapsedSeconds
      footprints.current.length = 0
      impactPresentation.current.clear()
      battleAudioRef.current = createBattleAudioMixer()
      debrisRef.current = []
      debrisDust.current = []
      lastPausedFrame.current = undefined
    }
    const newTick = elapsedSeconds !== lastWorldTime.current
    lastWorldTime.current = elapsedSeconds
    const showCollapse = debrisRef.current.some(f => f.collapseBrickId)
    if (paused && !showCollapse) {
      const previous = lastPausedFrame.current
      if (previous?.events === events && previous.elapsedSeconds === elapsedSeconds && previous.debrisVersion === debrisVersion.current) return
      lastPausedFrame.current = { events, elapsedSeconds, debrisVersion: debrisVersion.current }
    } else {
      lastPausedFrame.current = undefined
    }
    // Allow visualTimeRef to coast up to 1.2s past elapsedSeconds so active VFX always finish and vanish cleanly
    // even if simulation ticks slow down or stop at battle end.
    visualTimeRef.current = Math.max(elapsedSeconds, Math.min(elapsedSeconds + 1.2, visualTimeRef.current + (paused ? 0 : dt)))
    // Cosmetic flight may coast through a full stone flight (profile max 1.45s)
    // between worker snapshots. The blast still awaits a confirmed impact.
    flightClock.current = Math.max(elapsedSeconds, Math.min(elapsedSeconds + 1.6, flightClock.current + (paused ? 0 : Math.min(delta, .125))))
    const tNow = visualTimeRef.current
    const audioCues: BattleSoundCue[] = []
    const queueAudio = (id: string, kind: BattleSound, point: { x: number; y: number; z: number }, level = 1) => {
      const { gain, pan } = locateSound(camera, point, kind === 'explosion' ? 285 : 210)
      // Broad, distant volleys should be less hard-panned than close strikes.
      audioCues.push({ id, kind, gain: gain * level, pan: pan * Math.min(1, gain / .18) })
    }

    const nextProjectiles = projectilesRef.current
    nextProjectiles.length = 0
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i]
      const projectileTime = p.kind === 'stone' ? flightClock.current : tNow
      const age = projectileTime - p.createdAtSeconds
      if (age < 0 || age >= p.lifetimeSeconds) continue
      const pos = sampleWorldProjectilePosition(p, projectileTime)
      if (!paused && age < .25) queueAudio(`launch:${p.id}`, getWorldProjectileProfile(p.kind).launchSound, p.start)
      // Read the actual past arc for the stone wake. A clamped look-ahead used to
      // collapse its length in the final 20ms, just when the shot moved fastest.
      const step = p.kind === 'stone' ? -.12 : age < .02 ? .02 : -.02
      const nextPos = sampleWorldProjectilePosition(p, projectileTime + step)
      const invStep = 1 / (p.kind === 'stone' && age > 0 ? -Math.min(age, .12) : step)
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

    const nextEffects = effectsRef.current
    nextEffects.length = 0
    for (const [id, shown] of impactPresentation.current) {
      if (elapsedSeconds - shown.worldTime > 1.2) impactPresentation.current.delete(id)
    }
    for (let i = 0; i < scheduled.length; i++) {
      const fx = scheduled[i]
      let age = tNow - fx.startTimeSeconds
      if (fx.confirmedImpact) {
        age = getWorldImpactAge(impactPresentation.current, fx.eventId, fx.startTimeSeconds, elapsedSeconds, paused ? 0 : dt)
      }
      if (age >= 0 && age < fx.durationSeconds) {
        if (!paused && age < .25) {
          const kind: BattleSound | undefined = fx.sound ?? (
            (fx.kind === 'blast' || fx.kind === 'fire-blast' || fx.kind === 'quake-slam') ? 'explosion'
              : (fx.kind === 'cleave' || fx.kind === 'necro-slash' || fx.kind === 'pike-thrust') ? 'sword'
                : fx.kind === 'shield-block' ? 'shield'
                  : fx.kind === 'heal' || fx.kind === 'revive' ? 'heal'
                    : fx.playLightningCast ? 'spell' : undefined
          )
          if (kind) queueAudio(`fx:${fx.eventId}`, kind, fx, kind === 'sword' ? fx.swingGain : 1)
        }
        nextEffects.push({
          id: fx.id,
          kind: fx.kind,
          sigil: fx.sigil,
          x: fx.x,
          y: fx.y,
          z: fx.z,
          yaw: fx.yaw,
          radius: fx.radius,
          color: fx.color,
          accentColor: fx.accentColor,
          masonryShape: fx.masonryShape,
          melee: fx.melee,
          end: fx.end,
          age,
        })
      }
    }

    if (audioCues.length) {
      battleAudioRef.current ??= createBattleAudioMixer()
      const audio = battleAudioRef.current(tNow, audioCues)
      if (audio?.selected) playBattleSound[audio.selected.kind](audio.selected.gain, audio.selected.pan)
      if (audio) updateBattleAmbience(audio.density)
    }

    debrisDust.current = debrisDust.current.filter(fx => tNow - fx.startTimeSeconds < fx.durationSeconds)
    for (const fx of debrisDust.current) nextEffects.push({ ...fx, age: Math.max(0, tNow - fx.startTimeSeconds) })

    if (debrisRef.current.length > 0 && (!paused || showCollapse)) {
      // Dialogue can pause the simulation on the very tick the wall is hidden.
      // Let the already-triggered cosmetic fall finish; do not advance combat.
      debrisRef.current = !paused ? stepDebrisFragments(debrisRef.current, dt) : [
        ...debrisRef.current.filter(f => !f.collapseBrickId),
        ...stepDebrisFragments(debrisRef.current.filter(f => f.collapseBrickId), dt),
      ]
    }

    // Reuse the ground dust batch and a bounded ring of slots. Keep each
    // puff fixed at takeoff, including when its runner turns or stops.
    const tracks = footprints.current
    if (newTick && !paused) {
      let slot = 0
      for (let i = 0; i < entities.length; i++) {
        const unit = entities[i]
        if (!unit.stamina?.running || unit.behaviorState !== 'moving' || unit.health <= 0
          || unit.transform.y !== 0 || unit.physics?.combatJump) continue
        const { x, z, rotationRadians: yaw } = unit.transform
        if ((camera.position.x - x) ** 2 + camera.position.y ** 2 + (camera.position.z - z) ** 2 > 65 ** 2) continue
        while (slot < tracks.length && tNow - tracks[slot].start < .32) slot++
        if (slot >= 24) break
        if (tracks.some(track => track.runner === unit.id && tNow - track.start < .32)) continue
        const track = tracks[slot++] ??= { runner: '', start: 0, puff: { id: 0, kind: 'collapse-dust', x: 0, y: .04, z: 0, yaw: 0, radius: .38, age: 0 } }
        track.runner = unit.id
        track.start = tNow
        track.puff.id = -1 - i
        track.puff.x = x - Math.sin(yaw) * .38
        track.puff.z = z - Math.cos(yaw) * .38
      }
    }
    for (const { start, puff } of tracks) {
      if (tNow - start >= .32) continue
      puff.age = (tNow - start) * 1.45 / .32
      nextEffects.push(puff)
    }

    if (showCollapse || (!paused && (nextProjectiles.length > 0 || nextEffects.length > 0 || debrisRef.current.length > 0))) {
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
