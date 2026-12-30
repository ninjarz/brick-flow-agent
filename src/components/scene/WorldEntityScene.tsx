import { icons, type Effect } from '../../lib/battleEffects'
import { createActorAudio } from '../../lib/worldActorAudio'
import { advanceGait, createGait, createMotionBlend, createVisualCooldown, impactPulse } from '../../lib/worldMotion'
import { worldSimulationStepSeconds } from '../../lib/worldSimulation'
import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefCallback } from 'react'
import { DoubleSide, type Object3D, type Sprite, Vector3, type Group, type InstancedMesh } from 'three'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { useI18n } from '../../lib/i18n'
import type { TeleportPlayback } from '../../lib/teleportPlayback'
import { firstPersonNameplate } from '../../lib/firstPersonNameplate'
import { getWorldKnockdownPose } from '../../lib/worldCombatPresentation'
import { createIdlePose, updateIdlePose } from '../../lib/worldEntityIdlePose'
import { createWorldIndicatorWriter, maxEntityIndicators } from '../../lib/worldEntityIndicators'
import { playInterruptSound, playShieldBreakSound, playTelegraphWarningSound } from '../../lib/soundEffects'
import { buildSceneFactionColors, getWorldFactionPalette, type SceneFaction } from '../../lib/worldFactionStyle'
import { crowdedBattleEntityThreshold } from '../../lib/scenePerformance'
import { chooseCrowdedBattleSpeaker, getWorldBattleSpeechPriority, isWorldActionSpeech, isWorldActionSpeechClose, layoutFirstPersonSpeech, layoutStorySpeech, layoutWorldSpeechBubbles, selectWorldSpeechEntities, type SpeechExclusion, type VisibleBattleSpeaker } from '../../lib/worldSpeechLayout'
import type { WorldEntity, WorldEvent, WorldScenarioDialogueLine } from '../../types/world'
import { WorldCombatNumbersLayer } from './WorldCombatNumbersLayer'
import { WorldCombatSkillVfx } from './WorldCombatSkillVfx'
import { WorldEntityModel } from './WorldEntityModel'
import { WorldEntityModelBatch } from './WorldEntityModelBatch'
import { SceneLabel, WorldNameplates } from './SceneLabel'
import type { WorldEntityFrame, WorldEntityFrameReader, WorldEntityModelRegistry } from '../../lib/worldEntityRig'

const HIT_RECOIL_AXIS = new Vector3(1, 0, 0)

const AttackRangeRing = ({ radius, color, inner = false }: { radius: number; color: string; inner?: boolean }) => (
  <mesh name={inner ? 'world-unit-min-attack-range' : 'world-unit-attack-range'}
    position={[0, 0.065, 0]} rotation={[-Math.PI / 2, 0, 0]}
    userData={{ ignoreFirstPersonRaycast: true }} raycast={() => null}>
    <ringGeometry args={[Math.max(0, radius - (inner ? 0.095 : 0.13)), radius, 96]} />
    <meshBasicMaterial color={color} side={DoubleSide}
      transparent opacity={inner ? 0.48 : 0.74} depthWrite={false} forceSinglePass />
  </mesh>
)

const statusIcons = (u: WorldEntity) => u.combat.buffs
  ? ' ' + Object.keys(u.combat.buffs).map(key => icons[key as Effect]).join('') : ''

const WorldEntityMesh = memo(function WorldEntityMesh({ entity: initialEntity, blockedAt, factionColor, teleport, ghost = false, revealSelectable = false, selected = false, hovered = false, showNameplate = true, placementActive = false, paused: initialPaused = false, elapsedSeconds: initialElapsed = 0, onSelect, onHover, registry, readFrame, sprites }: {
  entity: WorldEntity
  blockedAt?: number
  factionColor?: string
  teleport?: TeleportPlayback
  ghost?: boolean
  revealSelectable?: boolean
  selected?: boolean
  hovered?: boolean
  sprites?: Map<string, Sprite>
  showNameplate?: boolean
  placementActive?: boolean
  paused?: boolean
  elapsedSeconds?: number
  onSelect?: (id: string) => void
  onHover?: (id: string | undefined, leavingId?: string) => void
  registry?: WorldEntityModelRegistry
  readFrame?: WorldEntityFrameReader
}) {
  const entity = initialEntity
  const elapsedSeconds = initialElapsed
  const paused = initialPaused
  const definition = worldEntityDefinitionById.get(entity.definitionId)
  const groupRef = useRef<Group>(null)
  const bodyPivotRef = useRef<Group>(null)
  const fallAmountRef = useRef(0)
  const fallAxis = useRef(new Vector3())
  const animationTimeRef = useRef(0)
  const motionBlend = useMemo(createMotionBlend, [entity.id])
  const gait = useRef(createGait())
  const visualCooldown = useMemo(createVisualCooldown, [entity.id])
  const visualClockRef = useRef(elapsedSeconds)
  const previousTick = useRef(elapsedSeconds)
  const idlePose = useMemo(() => createIdlePose(entity.autonomy.decisionKey ?? entity.id), [entity.autonomy.decisionKey, entity.id])
  const pivotHeight = (definition?.body.heightStuds ?? 4.8) * .43
  const initialVisualStateRef = useRef(entity.transform)
  useLayoutEffect(() => {
    if (!groupRef.current || ghost) return
    const initial = initialVisualStateRef.current
    groupRef.current.position.set(initial.x, initial.y, initial.z)
    groupRef.current.rotation.set(0, initial.rotationRadians, 0)
  }, [entity.id, ghost])
  useFrame((_state, deltaSeconds) => {
    if (!groupRef.current || !bodyPivotRef.current || ghost) return
    const frame = readFrame?.(initialEntity.id)
    const entity = frame?.entity ?? initialEntity
    const paused = frame?.paused ?? initialPaused
    const elapsedSeconds = frame?.elapsedSeconds ?? initialElapsed
    const dt = Math.min(deltaSeconds, 0.05)
    if (!paused) animationTimeRef.current += dt
    const moving = !paused && !teleport && entity.behaviorState === 'moving'
    const translation = motionBlend(entity.transform, elapsedSeconds, dt, moving, worldSimulationStepSeconds)
    const interpolation = 1 - Math.exp(-dt * 18)
    const stride = gait.current
    const oldX = groupRef.current.position.x
    const oldZ = groupRef.current.position.z
    // Move the original rig (including its nameplate), never a second clone
    // travelling towards an already visible destination.
    if (teleport) groupRef.current.position.copy(teleport.position)
    else {
      groupRef.current.position.x += (entity.transform.x - groupRef.current.position.x) * translation
      groupRef.current.position.z += (entity.transform.z - groupRef.current.position.z) * translation
    }
    const heading = teleport?.heading ?? entity.transform.rotationRadians
    const yawDelta = Math.atan2(
      Math.sin(heading - groupRef.current.rotation.y),
      Math.cos(heading - groupRef.current.rotation.y),
    )
    if (teleport || elapsedSeconds < previousTick.current) {
      visualClockRef.current = elapsedSeconds
      if (stride.amount || stride.brake || stride.turn || stride.phase) Object.assign(stride, createGait())
    } else if (!paused) {
      const travel = moving ? Math.hypot(groupRef.current.position.x - oldX, groupRef.current.position.z - oldZ) : 0
      const direction = travel > .0001
        ? Math.atan2(groupRef.current.position.x - oldX, groupRef.current.position.z - oldZ) - heading : 0
      advanceGait(stride, dt, travel, moving, !!entity.stamina?.running, yawDelta, direction)
    }
    previousTick.current = elapsedSeconds
    groupRef.current.rotation.y += yawDelta * interpolation
    visualClockRef.current = Math.max(elapsedSeconds, Math.min(elapsedSeconds + .1, visualClockRef.current + (paused ? 0 : dt)))
    const fall = getWorldKnockdownPose(entity, visualClockRef.current)
    const amount = fall?.amount ?? 0
    fallAmountRef.current = amount
    const body = bodyPivotRef.current
    updateIdlePose(idlePose, entity, visualClockRef.current, dt, paused, Boolean(fall))
    if (fall) {
      const yaw = groupRef.current.rotation.y
      const localX = fall.directionX * Math.cos(yaw) - fall.directionZ * Math.sin(yaw)
      const localZ = fall.directionX * Math.sin(yaw) + fall.directionZ * Math.cos(yaw)
      const angle = amount * (Math.PI / 2 - .025)
      fallAxis.current.set(localZ, 0, -localX).normalize()
      body.quaternion.setFromAxisAngle(fallAxis.current, angle)
      const contactHeight = definition?.body.shape === 'box'
        ? Math.abs(localX) * definition.visual.widthStuds / 2 + Math.abs(localZ) * definition.visual.depthStuds / 2
        : Math.abs(localX) * 1.04 + Math.abs(localZ) * .66
      body.position.y = pivotHeight * Math.cos(angle) + contactHeight * Math.sin(angle)
    } else {
      body.quaternion.identity()
      body.position.y = pivotHeight
    }
    const movingBob = fall ? 0 : Math.abs(Math.sin(stride.phase)) * (.09 + .105 * stride.run) * stride.amount
    let attackBob = 0
    let attackLungeZ = 0
    if (!fall && entity.behaviorState === 'attacking' && definition && definition.id !== 'catapult') {
      const cd = definition.combat.cooldownSeconds
      const windup = Math.max(0.05, definition.combat.windupSeconds)
      const remaining = visualCooldown(elapsedSeconds, entity.combat.cooldownRemainingSeconds, dt, paused)
      const sinceStrike = cd - remaining
      const weight = definition.role === 'melee' ? definition.combat.damage : 0
      if (sinceStrike >= 0 && sinceStrike < (weight >= 20 ? .32 : .22)) {
        const pulse = impactPulse(sinceStrike, weight, false)
        attackBob = pulse * 0.1
        if (definition.role === 'melee') attackLungeZ = pulse * (definition.combat.damage >= 20 ? .29 : .18)
      } else if (remaining <= windup) {
        const charge = 1 - Math.max(0, remaining) / windup
        const anticipation = Math.sin(charge * Math.PI)
        attackBob = -anticipation * .05
        if (definition.role === 'melee') attackLungeZ = -anticipation * (weight >= 20 ? .14 : .08)
      } else {
        attackBob = Math.sin(animationTimeRef.current * 3.5) * 0.015
      }
    } else if (!fall && entity.behaviorState === 'reviving') {
      attackBob = Math.sin(animationTimeRef.current * 4.5) * 0.06
    }
    const hitAge = visualClockRef.current - (entity.combat.lastDamagedAtSeconds ?? -Infinity)
    const damage = entity.combat.lastDamageAmount ?? 10
    const blocked = blockedAt !== undefined && blockedAt === entity.combat.lastDamagedAtSeconds
    const pulse = fall || teleport ? 0 : impactPulse(hitAge, damage, blocked)
    stride.block = blocked ? pulse : 0
    stride.hit = blocked ? 0 : pulse
    if (pulse > 0) {
      const strength = blocked ? .42 : Math.min(1.65, Math.max(.75, damage / 14))
      const pitchScale = definition?.body.shape === 'box' ? .08 : .24
      body.quaternion.setFromAxisAngle(HIT_RECOIL_AXIS, -pitchScale * strength * pulse)
      body.position.z = attackLungeZ - .18 * strength * pulse
    } else if (!fall && entity.kind === 'actor' && (stride.run > .01 || stride.brake > .01 || Math.abs(stride.turn) > .01)) {
      body.rotation.x = .18 * stride.run - .27 * stride.brake
      body.rotation.z = .045 * Math.cos(stride.phase) * stride.run - stride.turn * (.055 + .09 * stride.run)
      body.position.y -= .1 * stride.brake
      body.position.z = attackLungeZ + .12 * stride.run - .14 * stride.brake
    } else if (idlePose.pitch) {
      // Tilt about the soles, not the existing waist pivot. This works for
      // both detailed rigs and silhouettes while the moulds are loading.
      body.rotation.x = idlePose.pitch
      body.position.y = pivotHeight * Math.cos(idlePose.pitch)
      body.position.z = pivotHeight * Math.sin(idlePose.pitch)
    } else {
      body.position.z = attackLungeZ
    }
    const targetY = entity.transform.y + movingBob + attackBob
    if (!teleport) groupRef.current.position.y += (targetY - groupRef.current.position.y) * Math.min(1, interpolation * 1.35)
  }, -3)
  if (!definition) return null
  const faction = getWorldFactionPalette(entity.factionId, factionColor)
  const { attackRangeStuds, minimumRangeStuds = 0 } = definition.combat
  const rangeColor = faction.groundRing ?? '#0e7490'
  return (
    <group
      ref={groupRef}
      name={teleport ? 'world-teleport-subject' : undefined}
      position={ghost ? [entity.transform.x, entity.transform.y, entity.transform.z] : undefined}
      rotation={ghost ? [0, entity.transform.rotationRadians, 0] : undefined}
      userData={{ worldActorId: entity.id, placementGhost: ghost }}
      onClick={(ghost && !revealSelectable) || !onSelect ? undefined : (event) => {
        if (placementActive) return
        event.stopPropagation()
        onSelect(entity.id)
      }}
      onPointerOver={ghost || registry || !onHover ? undefined : (event) => {
        if (placementActive) return
        event.stopPropagation()
        onHover(entity.id)
      }}
      onPointerOut={ghost || registry || !onHover ? undefined : () => {
        onHover(undefined, entity.id)
      }}
    >
      {selected && !ghost && entity.health > 0 && attackRangeStuds > 0 && (
        <>
          <AttackRangeRing radius={attackRangeStuds} color={rangeColor} />
          {definition.combat.projectileKind === 'stone' && minimumRangeStuds > 0 && (
            <AttackRangeRing radius={minimumRangeStuds} color={rangeColor} inner />
          )}
        </>
      )}
      <group ref={bodyPivotRef} position={[0, pivotHeight, 0]}>
        <group position={[0, -pivotHeight, 0]}>
          <WorldEntityModel factionColor={factionColor}
            teleportFade={teleport?.hasFade ? teleport : undefined}
            entity={entity}
            elapsedSeconds={elapsedSeconds}
            ghost={ghost}
            paused={paused}
            motionRoot={groupRef}
            bodyPivot={bodyPivotRef}
            gait={gait}
            fallAmount={fallAmountRef}
            idlePose={idlePose}
            registry={registry}
            selected={selected}
            readFrame={readFrame}
          />
        </group>
      </group>
      {!ghost && showNameplate && (entity.health > 0 || selected || hovered) && (
        <SceneLabel entityId={entity.id} sprites={sprites} name="world-entity-nameplate" position={[0, definition.visual.heightStuds + 0.65, 0]}
          plate={selected ? 'selected' : hovered ? 'hovered' : 'normal'}
          text={entity.name + statusIcons(entity)} size={0.4} color={faction.nameplate} />
      )}
    </group>
  )
}, (before, after) => {
  if (before.blockedAt !== after.blockedAt || before.factionColor !== after.factionColor || before.teleport !== after.teleport || before.sprites !== after.sprites || before.readFrame !== after.readFrame || before.registry !== after.registry
    || before.revealSelectable !== after.revealSelectable || before.ghost !== after.ghost || before.selected !== after.selected || before.hovered !== after.hovered
    || before.showNameplate !== after.showNameplate || before.placementActive !== after.placementActive
    || before.onSelect !== after.onSelect || before.onHover !== after.onHover) return false
  if (!after.readFrame) return before.entity === after.entity
    && before.elapsedSeconds === after.elapsedSeconds && before.paused === after.paused
  // Batched actors receive the live simulation state in their frame callbacks.
  const previous = before.entity
  const next = after.entity
  return statusIcons(previous) === statusIcons(next) && previous.id === next.id && previous.definitionId === next.definitionId
    && previous.autonomy.decisionKey === next.autonomy.decisionKey
    && previous.factionId === next.factionId && previous.name === next.name
    && (!(after.selected || after.hovered || after.showNameplate) || (previous.health > 0) === (next.health > 0))
})

/**
 * Batches ALL world-entity health bars (background + fill) and faction ground rings
 * into 3 single InstancedMesh draw calls total (instead of 3*N meshes + N Billboards).
 */
const WorldEntityIndicatorsBatch = ({ colors, entities, selectedId, teleport }: { colors: ReadonlyMap<string,string>; entities: WorldEntity[]; selectedId?: string; teleport?: TeleportPlayback }) => {
  const bgRef = useRef<InstancedMesh>(null)
  const fillRef = useRef<InstancedMesh>(null)
  const ringRef = useRef<InstancedMesh>(null)
  const shieldRef = useRef<InstancedMesh>(null)
  const auraRef = useRef<InstancedMesh>(null)
  const writeIndicators = useMemo(createWorldIndicatorWriter, [])

  useFrame(({ camera }, deltaSeconds) => {
    if (bgRef.current && fillRef.current && ringRef.current) {
      writeIndicators(
        entities, selectedId, camera.quaternion, deltaSeconds,
        bgRef.current, fillRef.current, ringRef.current, teleport, colors,
        shieldRef.current ?? undefined, auraRef.current ?? undefined,
      )
    }
  })

  return (
    <group>
      <instancedMesh ref={bgRef} args={[undefined, undefined, maxEntityIndicators + 1]} frustumCulled={false} renderOrder={10} raycast={() => null}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#020617" transparent opacity={0.92} depthTest={false} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={fillRef} args={[undefined, undefined, maxEntityIndicators + 1]} frustumCulled={false} renderOrder={11} raycast={() => null}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={1} depthTest={false} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={shieldRef} args={[undefined, undefined, maxEntityIndicators]} frustumCulled={false} renderOrder={12} raycast={() => null}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={1} depthTest={false} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={ringRef} args={[undefined, undefined, maxEntityIndicators]} frustumCulled={false} raycast={() => null}>
        <ringGeometry args={[0.74, 0.92, 24]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.58} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={auraRef} args={[undefined, undefined, maxEntityIndicators]} frustumCulled={false} renderOrder={12} raycast={() => null}>
        <ringGeometry args={[0.91, 1.0, 32]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.68} depthWrite={false} />
      </instancedMesh>
    </group>
  )
}

const BossTelegraphMarkers = ({ entities, elapsedSeconds }: { entities: WorldEntity[]; elapsedSeconds: number }) => {
  const seenTelegraphs = useRef(new Map<string, number>())
  const seenCallouts = useRef(new Map<string, number>())
  useEffect(() => {
    for (const entity of entities) {
      const tele = entity.combat.telegraph
      if (entity.health > 0 && tele) {
        if (seenTelegraphs.current.get(entity.id) !== tele.startedAtSeconds) {
          seenTelegraphs.current.set(entity.id, tele.startedAtSeconds)
          playTelegraphWarningSound(0.75)
        }
      }
      const nums = entity.combat.numbers
      const latest = nums?.[nums.length - 1]
      if (latest && latest.kind === 'status' && seenCallouts.current.get(entity.id) !== latest.sequence) {
        seenCallouts.current.set(entity.id, latest.sequence)
        if (latest.label === '破盾!') playShieldBreakSound(0.8)
        else if (latest.label === '打断!' || latest.label === '撞墙!') playInterruptSound(0.8)
      }
    }
  }, [entities])
  const telegraphed = entities.filter(e => e.health > 0 && e.combat.telegraph)
  if (telegraphed.length === 0) return null
  return (
    <group userData={{ ignoreFirstPersonRaycast: true }}>
      {telegraphed.map((entity) => {
        const tele = entity.combat.telegraph!
        const dur = Math.max(0.1, tele.resolvesAtSeconds - tele.startedAtSeconds)
        const progress = Math.max(0, Math.min(1, (elapsedSeconds - tele.startedAtSeconds) / dur))
        const { x, y, z } = entity.transform
        const range = tele.range
        return (
          <group key={entity.id} position={[x, y + 0.08, z]} rotation={[0, tele.yaw, 0]}>
            {tele.skill === 'rush' ? (
              <>
                <mesh position={[0, 0, range / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                  <planeGeometry args={[2.4, range]} />
                  <meshBasicMaterial color="#ef4444" transparent opacity={0.22} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.01, (range * progress) / 2]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                  <planeGeometry args={[2.3, Math.max(0.1, range * progress)]} />
                  <meshBasicMaterial color="#f97316" transparent opacity={0.48} depthWrite={false} />
                </mesh>
              </>
            ) : tele.skill === 'wind' ? (
              <>
                <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                  <circleGeometry args={[range, 36, -5 * Math.PI / 6, 2 * Math.PI / 3]} />
                  <meshBasicMaterial color="#ef4444" transparent opacity={0.2} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                  <circleGeometry args={[Math.max(0.2, range * progress), 36, -5 * Math.PI / 6, 2 * Math.PI / 3]} />
                  <meshBasicMaterial color="#f97316" transparent opacity={0.42} depthWrite={false} />
                </mesh>
              </>
            ) : (
              <>
                <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                  <ringGeometry args={[Math.max(0.1, range - 0.18), range, 48]} />
                  <meshBasicMaterial color="#ef4444" transparent opacity={0.82} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                  <circleGeometry args={[Math.max(0.15, range * progress), 40]} />
                  <meshBasicMaterial color={tele.skill === 'frost' ? '#38bdf8' : '#ef4444'} transparent opacity={0.32} depthWrite={false} />
                </mesh>
              </>
            )}
          </group>
        )
      })}
    </group>
  )
}

const speechBubbleStyle = {
  pointerEvents: 'none',
  visibility: 'hidden',
  '--speech-tail-x': '0px',
} as CSSProperties

const speechLayoutIntervalSeconds = 1 / 20
const calculateSpeechOverlayPosition = (
  _object: Object3D,
  _camera: unknown,
  size: { width: number; height: number },
) => [size.width / 2, size.height / 2] as [number, number]

// The overlay is screen-space. Its dummy scene origin can be behind the
// camera even when a speaker is in front; we handle projection ourselves.
const handleSpeechOcclusion = () => undefined

const StoryFocusOverlay = ({ colors, entities, line, speaker, viewerId, names, selectedId, hoveredId, sprites, teleport }: {
  colors: ReadonlyMap<string,string>
  teleport?: TeleportPlayback
  sprites: Map<string, Sprite>
  entities: WorldEntity[]
  line?: WorldScenarioDialogueLine
  names?: 'all' | 'auto'
  selectedId?: string
  hoveredId?: string
  speaker?: WorldEntity
  viewerId?: string
}) => {
  type Candidate = { width: number; height: number; scrollable: boolean }
  const metrics = useRef<Candidate[]>([])
  const fallback = useRef<{ slot: NonNullable<ReturnType<typeof layoutFirstPersonSpeech>>; metric: Candidate }>()
  const textObserver = useRef<MutationObserver>()
  const measureKey = useRef('')
  const nameChip = useRef<HTMLDivElement | null>(null)
  const speechRect = useRef<SpeechExclusion>()
  const bubble = useRef<HTMLDivElement | null>(null)
  const lastPlacement = useRef('')
  const hud = useRef<SpeechExclusion[]>([])
  const point = useMemo(() => new Vector3(), [])
  const canvas = useThree(state => state.gl.domElement)
  const invalidate = useThree(state => state.invalidate)
  const prepareSpeech = useCallback(() => {
    const node = bubble.current
    if (!node) return
    const width = canvas.clientWidth, height = canvas.clientHeight
    const text = node.textContent ?? ''
    const key = `${width}:${height}:${text}`
    if (measureKey.current !== key) {
      measureKey.current = key
      lastPlacement.current = ''
      const previousWidth = node.style.width
      node.removeAttribute('data-scrollable')
      // Measure real glyphs and browser line breaking only on a new line or
      // canvas resize, never in the render loop. The narrow candidate is for
      // portrait side lanes. Keep exceptionally long custom lines scrollable.
      const widths = [...new Set([text.length > 35 ? 360 : 256, 184, 88, 52]
        .map(w => Math.min(w, width - 20)).filter(w => w >= 48))]
      const limit = Math.max(44, Math.min(172, Math.floor(height * .34)))
      metrics.current = widths.map(w => {
        node.style.width = `${w}px`
        node.toggleAttribute('data-compact', w < 96)
        const natural = node.offsetHeight
        return { width: w, height: Math.min(natural, limit), scrollable: natural > limit }
      })
      // Only use a short scrollable slot if the full-height candidates cannot fit.
      for (const candidate of metrics.current.slice()) {
        if (candidate.height > 60) metrics.current.push({ ...candidate, height: 60, scrollable: true })
      }
      node.style.width = previousWidth
      if (node.firstElementChild) node.firstElementChild.scrollTop = 0
    }
    fallback.current = undefined
    for (const metric of metrics.current) {
      const slot = layoutFirstPersonSpeech({ width, height }, hud.current, metric)
      if (slot) { fallback.current = { slot, metric }; break }
    }
    invalidate()
  }, [canvas, invalidate])
  const attachBubble = useCallback((node: HTMLDivElement | null) => {
    textObserver.current?.disconnect()
    bubble.current = node
    speechRect.current = undefined
    measureKey.current = ''
    lastPlacement.current = ''
    if (!node) return
    textObserver.current = new MutationObserver(prepareSpeech)
    textObserver.current.observe(node, { childList: true, characterData: true, subtree: true })
    prepareSpeech()
  }, [prepareSpeech])
  useLayoutEffect(() => {
    const viewer = canvas.closest('.viewer')
    if (!viewer) return
    // Dock resizing, collapses and the mobile toolbar can change the safe
    // area. Read their bounds on layout changes, not on every camera frame.
    let elements: Element[] = []
    const measure = () => {
      const origin = canvas.getBoundingClientRect()
      hud.current = elements.map(node => {
        const rect = node.getBoundingClientRect()
        return { dock: node.classList.contains('world-story-dock'),
          left: rect.left - origin.left, right: rect.right - origin.left,
          top: rect.top - origin.top, bottom: rect.bottom - origin.top }
      }).filter(rect => rect.right > rect.left && rect.bottom > rect.top)
      prepareSpeech()
      invalidate()
    }
    const observer = new ResizeObserver(measure)
    const moved = new MutationObserver(measure)
    const watch = () => {
      observer.disconnect()
      moved.disconnect()
      elements = Array.from(viewer.querySelectorAll(
        '.world-story-dock, .scene-display-toolbar, .world-simulation-controls, .world-entity-roster, .brick-editor-window, .third-person-hud-stack, .third-person-relock-banner, .fp-compass-bar',
      ))
      observer.observe(canvas)
      for (const element of elements) {
        observer.observe(element)
        if (element.classList.contains('world-story-dock')) {
          moved.observe(element, { attributes: true, attributeFilter: ['style', 'class'] })
        }
      }
      measure()
    }
    const panels = new MutationObserver(watch)
    panels.observe(viewer, { childList: true })
    watch()
    return () => { observer.disconnect(); panels.disconnect(); moved.disconnect() }
  }, [canvas, invalidate, prepareSpeech])

  useFrame(({ camera, size }) => {
    const node = bubble.current
    if (!node || !speaker) return
    const blocked = [...hud.current]
    let anchor
    // Protect nearby faces and both nameplate lanes. Nothing is projected in
    // the common case (no scripted dialogue), and crowds remain bounded.
    for (let i = -1; speaker.id !== viewerId && i < Math.min(entities.length, 40); i++) {
      const entity: WorldEntity = i < 0 ? speaker : entities[i]
      if (i >= 0 && (entity === speaker || entity.health <= 0 || entity.kind !== 'actor')) continue
      const definition = worldEntityDefinitionById.get(entity.definitionId)
      if (!definition) continue
      const { x, y, z } = teleport?.entityId === entity.id ? teleport.position : entity.transform
      point.set(x, y + definition.visual.heightStuds + .65, z).applyMatrix4(camera.matrixWorldInverse)
      if (point.z >= 0) continue
      const pixels = -size.height * camera.projectionMatrix.elements[5] / (2 * point.z)
      point.applyMatrix4(camera.projectionMatrix)
      if (point.z < -1 || point.z > 1) continue
      const cx = (point.x + 1) * size.width / 2
      const cy = (1 - point.y) * size.height / 2
      if (entity === speaker) anchor = { x: cx, y: cy }
      const radius = Math.max(pixels * 1.1, Math.min(84, (entity.name.length + 1) * 9))
      blocked.push({ left: cx - radius, right: cx + radius,
        top: cy - Math.min(56, 8 + pixels * 2), bottom: cy + pixels * 2.9 })
    }
    let placement: typeof fallback.current
    if (anchor) {
      for (const metric of metrics.current) {
        const slot = layoutStorySpeech(anchor.x, anchor.y, size, blocked, metric)
        if (slot) { placement = { slot, metric }; break }
      }
    }
    // A close camera can crop the speaker away. Keep the line in a safe HUD
    // slot in first person; in third person only if its speaker is on screen.
    if ((!placement || placement.metric.scrollable || placement.metric.width < 96)
      && (viewerId || anchor && anchor.x >= 0 && anchor.x <= size.width && anchor.y >= 0 && anchor.y <= size.height)
      && fallback.current && (!placement || !fallback.current.metric.scrollable)) placement = fallback.current
    if (!placement) {
      speechRect.current = undefined
      lastPlacement.current = ''
      node.style.visibility = 'hidden'
      return
    }
    const { slot, metric } = placement
    const left = slot.left.toFixed(1)
    const top = slot.top.toFixed(1)
    const width = slot.width.toFixed(1)
    const pointer = slot.pointer.toFixed(1)
    const key = `${left}:${top}:${width}:${pointer}:${slot.tail}:${metric.height}:${metric.scrollable}`
    if (key === lastPlacement.current) return
    lastPlacement.current = key
    speechRect.current = { left: slot.left, top: slot.top, right: slot.left + slot.width, bottom: slot.top + metric.height }
    node.style.transform = `translate3d(${left}px,${top}px,0)`
    node.dataset.tailSide = slot.tail
    node.toggleAttribute('data-compact', slot.width < 96)
    node.toggleAttribute('data-scrollable', metric.scrollable)
    node.style.setProperty('--speech-content-height', `${metric.height - 12}px`)
    node.style.setProperty('--speech-pointer', `${pointer}px`)
    node.style.width = `${width}px`
    node.style.visibility = 'visible'
  })

  useFrame(({ camera, size }) => {
    const node = nameChip.current
    if (!node || !names) return
    const label = firstPersonNameplate(entities, camera, size, hud.current, speechRect.current,
      names === 'all', selectedId, hoveredId, node.dataset.entityId, point)
    if (!label) {
      if (!node.hidden) { node.hidden = true; delete node.dataset.entityId }
      return
    }
    const { entity, left, top, width } = label
    // The native pass resets visibility each frame. Suppress just this
    // frame's replaced label, including any partially visible fragment.
    const sprite = sprites.get(entity.id)
    if (sprite) sprite.visible = false
    if (node.dataset.placement !== label.placement) node.dataset.placement = label.placement
    if (node.dataset.entityId !== entity.id || node.textContent !== entity.name + statusIcons(entity)) {
      node.dataset.entityId = entity.id
      node.textContent = entity.name + statusIcons(entity)
    }
    const ink = getWorldFactionPalette(entity.factionId, colors.get(entity.factionId)).nameplate
    if (node.dataset.factionInk !== ink) { node.dataset.factionInk = ink; node.style.color = ink }
    const transform = `translate3d(${left}px, ${top}px, 0px)`
    if (node.style.transform !== transform) node.style.transform = transform
    if (node.style.width !== `${width}px`) node.style.width = `${width}px`
    if (node.hidden) node.hidden = false
  })

  return <Html fullscreen onOcclude={handleSpeechOcclusion} calculatePosition={calculateSpeechOverlayPosition} zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
    <div className="world-entity-speech-overlay" aria-hidden="true">
      {names && <div ref={nameChip} className="first-person-focus-name" hidden />}
      {speaker && line && <div ref={attachBubble} className="world-entity-speech-bubble" style={speechBubbleStyle}
        data-scripted-dialogue data-entity-id={speaker.id} aria-label={`${speaker.name}: ${line.text}`}>
        <p><strong>{speaker.name}</strong> <span>{line.text}</span></p>
      </div>}
    </div>
  </Html>
}

const WorldEntitySpeechLayer = ({ entities, selectedId, paused, teleport }: { entities: WorldEntity[]; selectedId?: string; paused: boolean; teleport?: TeleportPlayback }) => {
  const { t } = useI18n()
  const invalidate = useThree(state => state.invalidate)
  const bubbleRefs = useRef(new Map<string, HTMLDivElement>())
  const bubbleSizeRefs = useRef(new Map<string, { width: number; height: number }>())
  const displayPositionsRef = useRef(new Map<string, { x: number; y: number; z: number }>())
  const layoutOffsetsRef = useRef(new Map<string, { offsetX: number; offsetY: number; tailOffsetX: number; tailSide: 'top' | 'bottom' }>())
  const targetLayoutOffsetsRef = useRef(new Map<string, { offsetX: number; offsetY: number; tailOffsetX: number; tailSide: 'top' | 'bottom' }>())
  const bubbleRefCallbacksRef = useRef(new Map<string, RefCallback<HTMLDivElement>>())
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
  const layoutElapsedRef = useRef(speechLayoutIntervalSeconds)
  const layoutDirtyRef = useRef(true)
  const lastStylesRef = useRef(new Map<string, { transform: string; visibility: string; tailOffsetX: string; tailSide: string }>())
  const projectedPoint = useMemo(() => new Vector3(), [])
  const [closeActionSpeakers, setCloseActionSpeakers] = useState<ReadonlySet<string>>(() => new Set())
  const crowdedBattle = entities.length >= crowdedBattleEntityThreshold
  const actionSpeakers = useMemo(() => {
    const speakers: Array<{ entity: WorldEntity; priority: number; expiresAt: number }> = []
    for (const entity of entities) {
      if (entity.id === selectedId || entity.health <= 0 || !entity.speech || !isWorldActionSpeech(entity.speech)) continue
      const priority = getWorldBattleSpeechPriority(entity.speech)
      if (crowdedBattle && !priority) continue
      speakers.push({ entity, priority, expiresAt: entity.speech.expiresAtSeconds })
    }
    return speakers
  }, [crowdedBattle, entities, selectedId])
  useLayoutEffect(() => {
    if (!paused || !actionSpeakers.length) return
    layoutDirtyRef.current = true
    invalidate()
  }, [actionSpeakers, invalidate, paused])
  const visibleMilestoneId = crowdedBattle ? closeActionSpeakers.values().next().value : undefined
  const ambientSpeechLimit = useThree(({ size }) => Math.max(1, Math.min(4, Math.floor(size.width * size.height / 155_000))))
  const speakingEntities = useMemo(
    () => selectWorldSpeechEntities(entities, selectedId, 8, ambientSpeechLimit, closeActionSpeakers)
      .filter(entity => !crowdedBattle || entity.id === selectedId
        || !isWorldActionSpeech(entity.speech) || entity.id === visibleMilestoneId && getWorldBattleSpeechPriority(entity.speech) > 0),
    [ambientSpeechLimit, closeActionSpeakers, crowdedBattle, entities, selectedId, visibleMilestoneId],
  )
  const getBubbleRef = useCallback((entityId: string) => {
    const existing = bubbleRefCallbacksRef.current.get(entityId)
    if (existing) return existing
    const callback: RefCallback<HTMLDivElement> = (node) => {
      const previousNode = bubbleRefs.current.get(entityId)
      if (previousNode && previousNode !== node) resizeObserverRef.current?.unobserve(previousNode)
      if (node) {
        bubbleRefs.current.set(entityId, node)
        resizeObserverRef.current?.observe(node)
        layoutDirtyRef.current = true
        return
      }
      bubbleRefs.current.delete(entityId)
      bubbleSizeRefs.current.delete(entityId)
      displayPositionsRef.current.delete(entityId)
      layoutOffsetsRef.current.delete(entityId)
      targetLayoutOffsetsRef.current.delete(entityId)
      lastStylesRef.current.delete(entityId)
      bubbleRefCallbacksRef.current.delete(entityId)
    }
    bubbleRefCallbacksRef.current.set(entityId, callback)
    return callback
  }, [])

  useLayoutEffect(() => {
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.entityId
        if (!id) continue
        bubbleSizeRefs.current.set(id, {
          width: entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width,
          height: entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height,
        })
      }
      layoutDirtyRef.current = true
      layoutElapsedRef.current = speechLayoutIntervalSeconds
      invalidate()
    })
    resizeObserverRef.current = observer
    for (const bubble of bubbleRefs.current.values()) observer.observe(bubble)
    return () => {
      observer.disconnect()
      resizeObserverRef.current = null
    }
  }, [invalidate])

  useFrame(({ camera, size }, deltaSeconds) => {
    layoutElapsedRef.current += Math.min(deltaSeconds, 0.05)
    const shouldLayout = layoutDirtyRef.current || layoutElapsedRef.current >= speechLayoutIntervalSeconds
    if (shouldLayout && (actionSpeakers.length > 0 || closeActionSpeakers.size > 0)) {
      const nearby = new Set<string>()
      const visibleMilestones: VisibleBattleSpeaker[] = []
      for (const { entity, priority, expiresAt } of actionSpeakers) {
        const definition = worldEntityDefinitionById.get(entity.definitionId)
        if (!definition) continue
        const { x, y, z } = teleport?.entityId === entity.id ? teleport.position : entity.transform
        projectedPoint.set(x, y + definition.visual.heightStuds, z).project(camera)
        if (projectedPoint.z < -1 || projectedPoint.z > 1
          || Math.abs(projectedPoint.x) > 1 || Math.abs(projectedPoint.y) > 1) continue
        const headX = projectedPoint.x
        const headY = projectedPoint.y
        projectedPoint.set(x, y, z).project(camera)
        const height = (headY - projectedPoint.y) * size.height / 2
        if (!isWorldActionSpeechClose(height, closeActionSpeakers.has(entity.id))) continue
        if (crowdedBattle) visibleMilestones.push({ id: entity.id, priority, viewDistance: headX ** 2 + headY ** 2, expiresAt })
        else nearby.add(entity.id)
      }
      if (crowdedBattle) {
        const speaker = chooseCrowdedBattleSpeaker(visibleMilestones, closeActionSpeakers.values().next().value)
        if (speaker) nearby.add(speaker)
      }
      if (nearby.size !== closeActionSpeakers.size || [...nearby].some(id => !closeActionSpeakers.has(id))) {
        setCloseActionSpeakers(nearby)
      }
    }
    const inputs = speakingEntities.flatMap((entity) => {
      const bubble = bubbleRefs.current.get(entity.id)
      const definition = worldEntityDefinitionById.get(entity.definitionId)
      if (!bubble || !definition) return []
      const position = displayPositionsRef.current.get(entity.id) ?? {
        x: entity.transform.x,
        y: entity.transform.y,
        z: entity.transform.z,
      }
      displayPositionsRef.current.set(entity.id, position)
      const interpolation = 1 - Math.exp(-Math.min(deltaSeconds, 0.05) * 18)
      position.x += (entity.transform.x - position.x) * interpolation
      position.y += (entity.transform.y - position.y) * interpolation
      position.z += (entity.transform.z - position.z) * interpolation
      if (teleport?.entityId === entity.id) Object.assign(position, teleport.position)
      projectedPoint.set(
        position.x,
        position.y + definition.visual.heightStuds + 0.85,
        position.z,
      ).project(camera)
      const anchorX = (projectedPoint.x + 1) * size.width / 2
      const anchorY = (1 - projectedPoint.y) * size.height / 2
      const visible = projectedPoint.z >= -1 && projectedPoint.z <= 1
        && anchorX >= -120 && anchorX <= size.width + 120
        && anchorY >= -120 && anchorY <= size.height + 120
      const existingTargetOffset = targetLayoutOffsetsRef.current.get(entity.id)
      const visibility = visible && existingTargetOffset ? 'visible' : 'hidden'
      const targetOffset = existingTargetOffset ?? {
        offsetX: 0,
        offsetY: -42,
        tailOffsetX: 0,
        tailSide: 'bottom' as const,
      }
      const offset = layoutOffsetsRef.current.get(entity.id) ?? { ...targetOffset }
      layoutOffsetsRef.current.set(entity.id, offset)
      const layoutInterpolation = 1 - Math.exp(-Math.min(deltaSeconds, 0.05) * 14)
      offset.offsetX += (targetOffset.offsetX - offset.offsetX) * layoutInterpolation
      offset.offsetY += (targetOffset.offsetY - offset.offsetY) * layoutInterpolation
      offset.tailOffsetX += (targetOffset.tailOffsetX - offset.tailOffsetX) * layoutInterpolation
      offset.tailSide = targetOffset.tailSide
      const transform = `translate3d(${(anchorX + offset.offsetX).toFixed(1)}px, ${(anchorY + offset.offsetY).toFixed(1)}px, 0) translate(-50%, -50%)`
      const tailOffsetX = `${offset.tailOffsetX.toFixed(1)}px`
      const previousStyle = lastStylesRef.current.get(entity.id)
      if (previousStyle?.transform !== transform) bubble.style.transform = transform
      if (previousStyle?.visibility !== visibility) bubble.style.visibility = visibility
      if (previousStyle?.tailOffsetX !== tailOffsetX) bubble.style.setProperty('--speech-tail-x', tailOffsetX)
      if (previousStyle?.tailSide !== offset.tailSide) bubble.dataset.tailSide = offset.tailSide
      lastStylesRef.current.set(entity.id, {
        transform,
        visibility,
        tailOffsetX,
        tailSide: offset.tailSide,
      })
      if (!shouldLayout || !visible) return []
      const sizeCache = bubbleSizeRefs.current.get(entity.id)
      return [{
        id: entity.id,
        anchorX,
        anchorY,
        width: sizeCache?.width || 180,
        height: sizeCache?.height || 58,
      }]
    })
    if (!shouldLayout) return
    layoutElapsedRef.current = 0
    layoutDirtyRef.current = false
    const activeIds = new Set(speakingEntities.map((entity) => entity.id))
    for (const id of displayPositionsRef.current.keys()) {
      if (!activeIds.has(id)) displayPositionsRef.current.delete(id)
    }
    const layout = layoutWorldSpeechBubbles(inputs, size, targetLayoutOffsetsRef.current)
    // A paused, demand-rendered scene needs another frame to display the first placement.
    if (paused && layout.some(item => !targetLayoutOffsetsRef.current.has(item.id))) invalidate()
    for (const item of layout) {
      targetLayoutOffsetsRef.current.set(item.id, item)
    }
  })

  return (
    <Html
      fullscreen
      calculatePosition={calculateSpeechOverlayPosition}
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <div className="world-entity-speech-overlay" aria-live="polite">
        {speakingEntities.map((entity) => {
          if (!entity.speech) return null
          const targetName = entity.speech.targetName
          const speechText = entity.speech.text
            ?? t(`worldEntity.speech.${entity.speech.message}`, {
              target: targetName?.startsWith('point:') ? t('worldEntity.speech.destination') : targetName ?? entity.name,
            })
          return (
            <div
              key={entity.id}
              ref={getBubbleRef(entity.id)}
              className="world-entity-speech-bubble"
              data-entity-id={entity.id}
              data-faction={entity.factionId}
              data-action-speech={isWorldActionSpeech(entity.speech) || undefined}
              data-battle-milestone={crowdedBattle && entity.id !== selectedId && getWorldBattleSpeechPriority(entity.speech) > 0 || undefined}
              data-tail-side="bottom"
              role="status"
              aria-label={`${entity.name}: ${speechText}`}
              style={speechBubbleStyle}
            >
              <strong className="world-entity-speech-speaker">{entity.name}</strong>
              <span>{speechText}</span>
            </div>
          )
        })}
      </div>
    </Html>
  )
}

export const WorldEntityScene = ({ factions, entities, events, blockedAt, elapsedSeconds, paused, preview, teleport, selectedId, controlledEntityId, placementActive, hiddenEntityIdSet, showHiddenObjects, showSpeechBubbles = true, storyDialogueLine, showNameplates = true, forceNameplates = false, renderScale, cullOffscreenModels, onSelect }: {
  entities: WorldEntity[]
  factions?: readonly SceneFaction[]
  events: WorldEvent[]
  blockedAt?: ReadonlyMap<string, number>
  elapsedSeconds: number
  paused: boolean
  preview?: WorldEntity | WorldEntity[]
  teleport?: TeleportPlayback
  selectedId?: string
  controlledEntityId?: string
  placementActive: boolean
  hiddenEntityIdSet: Set<string>
  showHiddenObjects: boolean
  showSpeechBubbles?: boolean
  storyDialogueLine?: WorldScenarioDialogueLine
  showNameplates?: boolean
  forceNameplates?: boolean
  renderScale: number
  cullOffscreenModels: boolean
  onSelect?: (id: string) => void
}) => {
  const colors = useMemo(() => buildSceneFactionColors(factions), [factions])
  // First-person hides the watched body, not the actor's skill identity.
  const effectActors = useMemo(
    () => showHiddenObjects || !hiddenEntityIdSet.size ? entities : entities.filter(entity => !hiddenEntityIdSet.has(entity.id)),
    [entities, hiddenEntityIdSet, showHiddenObjects],
  )
  const renderedEntities = useMemo(
    () => controlledEntityId ? effectActors.filter(entity => entity.id !== controlledEntityId) : effectActors,
    [controlledEntityId, effectActors],
  )
  const solidRenderedEntities = useMemo(
    () => renderedEntities.filter((entity) => !hiddenEntityIdSet.has(entity.id)),
    [hiddenEntityIdSet, renderedEntities],
  )
  // The watched body is intentionally omitted from meshes, never from the
  // active line. Still respect authored disappearances and hidden identities.
  const storySpeaker = showSpeechBubbles && storyDialogueLine && !hiddenEntityIdSet.has(storyDialogueLine.speakerId)
    ? entities.find(entity => entity.id === storyDialogueLine.speakerId && entity.health > 0)
    : undefined
  const audio = useMemo(createActorAudio, [])
  useEffect(() => {
    document.addEventListener('visibilitychange', audio.reset)
    return () => {
      document.removeEventListener('visibilitychange', audio.reset)
      audio.reset()
    }
  }, [audio])
  useFrame(({ camera }) => {
    if (paused || document.hidden) return audio.reset()
    audio.update(camera, elapsedSeconds, solidRenderedEntities, events, storyDialogueLine, controlledEntityId, teleport)
  })
  const [hoveredEntityId, setHoveredEntityId] = useState<string | undefined>(undefined)
  const showAllNameplates = showNameplates && (forceNameplates || solidRenderedEntities.length <= 24)
  const hoverNameplateEnabled = showNameplates && !showAllNameplates && !placementActive
  const activeHoveredEntityId = hoverNameplateEnabled ? hoveredEntityId : undefined
  const handleEntityHover = useCallback((id: string | undefined, leavingId?: string) => {
    setHoveredEntityId((previous) => {
      if (id !== undefined) return id
      if (!leavingId || previous === leavingId) return undefined
      return previous
    })
  }, [])
  const [sprites] = useState(() => new Map<string, Sprite>())
  const registry = useRef<WorldEntityModelRegistry>(new Map())
  const batchModels = entities.length >= 32
  const frameData = useRef(new Map<string, WorldEntityFrame>())
  useLayoutEffect(() => {
    frameData.current = batchModels
      ? new Map(solidRenderedEntities.map(entity => [entity.id, { entity, elapsedSeconds, paused }]))
      : new Map()
  }, [batchModels, elapsedSeconds, paused, solidRenderedEntities])
  const readFrame = useCallback<WorldEntityFrameReader>(id => frameData.current.get(id), [])
  return (
    <group>
      <WorldNameplates>{renderedEntities.map((entity) => (
        <WorldEntityMesh
          key={entity.id}
          blockedAt={blockedAt?.get(entity.id)}
          factionColor={colors.get(entity.factionId)}
          teleport={teleport?.entityId === entity.id ? teleport : undefined}
          entity={entity}
          paused={paused}
          elapsedSeconds={elapsedSeconds}
          selected={entity.id === selectedId}
          hovered={entity.id === activeHoveredEntityId}
          sprites={sprites}
          showNameplate={showAllNameplates || (showNameplates && (entity.id === selectedId || entity.id === activeHoveredEntityId || entity.id === teleport?.entityId))}
          placementActive={placementActive}
          ghost={hiddenEntityIdSet.has(entity.id)}
          revealSelectable={showHiddenObjects && hiddenEntityIdSet.has(entity.id)}
          onSelect={onSelect}
          onHover={hoverNameplateEnabled ? handleEntityHover : undefined}
          registry={batchModels && !hiddenEntityIdSet.has(entity.id) && !(teleport?.hasFade && teleport.entityId === entity.id) ? registry.current : undefined}
          readFrame={batchModels && !hiddenEntityIdSet.has(entity.id) ? readFrame : undefined}
        />
      ))}</WorldNameplates>
      {batchModels && <WorldEntityModelBatch registry={registry.current} renderScale={renderScale} cullOffscreen={cullOffscreenModels} selectedId={selectedId}
        onSelect={placementActive ? undefined : onSelect}
        onHover={hoverNameplateEnabled ? handleEntityHover : undefined} />}
      <WorldEntityIndicatorsBatch colors={colors} teleport={teleport} entities={solidRenderedEntities} selectedId={selectedId} />
      <BossTelegraphMarkers entities={solidRenderedEntities} elapsedSeconds={elapsedSeconds} />
      <WorldCombatNumbersLayer entities={solidRenderedEntities} selectedId={selectedId} elapsedSeconds={elapsedSeconds} paused={paused} />
      {(storySpeaker || (controlledEntityId && showNameplates)) && (
        <StoryFocusOverlay colors={colors} teleport={teleport} sprites={sprites} line={storyDialogueLine} speaker={storySpeaker} viewerId={controlledEntityId}
          names={controlledEntityId && showNameplates ? (showAllNameplates ? 'all' : 'auto') : undefined}
          selectedId={selectedId} hoveredId={activeHoveredEntityId} entities={solidRenderedEntities} />
      )}
      {showSpeechBubbles && !storyDialogueLine && (
        <WorldEntitySpeechLayer teleport={teleport} selectedId={selectedId} entities={solidRenderedEntities} paused={paused} />
      )}
      {preview && (Array.isArray(preview)
        ? preview.map((item) => <WorldEntityMesh key={item.id} entity={item} factionColor={colors.get(item.factionId)} ghost />)
        : <WorldEntityMesh entity={preview} factionColor={colors.get(preview.factionId)} ghost />)}
      <WorldCombatSkillVfx
        events={events}
        entities={effectActors}
        elapsedSeconds={elapsedSeconds}
        paused={paused}
      />
    </group>
  )
}
