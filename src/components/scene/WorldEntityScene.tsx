import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefCallback } from 'react'
import { Color, DoubleSide, Object3D, Vector3, type Group, type InstancedMesh } from 'three'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { useI18n } from '../../lib/i18n'
import { getWorldKnockdownPose } from '../../lib/worldCombatPresentation'
import { createIdlePose, updateIdlePose } from '../../lib/worldEntityIdlePose'
import { getWorldFactionPalette } from '../../lib/worldFactionStyle'
import { crowdedBattleEntityThreshold } from '../../lib/scenePerformance'
import { chooseCrowdedBattleSpeaker, getWorldBattleSpeechPriority, isWorldActionSpeech, isWorldActionSpeechClose, layoutStorySpeech, layoutWorldSpeechBubbles, selectWorldSpeechEntities, type SpeechExclusion, type VisibleBattleSpeaker } from '../../lib/worldSpeechLayout'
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

const WorldEntityMesh = memo(function WorldEntityMesh({ entity: initialEntity, ghost = false, selected = false, hovered = false, showNameplate = true, placementActive = false, paused: initialPaused = false, elapsedSeconds: initialElapsed = 0, onSelect, onHover, registry, readFrame }: {
  entity: WorldEntity
  ghost?: boolean
  selected?: boolean
  hovered?: boolean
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
  const visualClockRef = useRef(elapsedSeconds)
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
    const interpolation = 1 - Math.exp(-dt * 18)
    groupRef.current.position.x += (entity.transform.x - groupRef.current.position.x) * interpolation
    groupRef.current.position.z += (entity.transform.z - groupRef.current.position.z) * interpolation
    const yawDelta = Math.atan2(
      Math.sin(entity.transform.rotationRadians - groupRef.current.rotation.y),
      Math.cos(entity.transform.rotationRadians - groupRef.current.rotation.y),
    )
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
    const movingBob = !fall && entity.behaviorState === 'moving' ? Math.abs(Math.sin(animationTimeRef.current * 9)) * 0.09 : 0
    let attackBob = 0
    let attackLungeZ = 0
    if (!fall && entity.behaviorState === 'attacking' && definition && definition.id !== 'catapult') {
      const cd = definition.combat.cooldownSeconds
      const windup = Math.max(0.05, definition.combat.windupSeconds)
      const remaining = entity.combat.cooldownRemainingSeconds
      const sinceStrike = cd - remaining
      if (sinceStrike >= 0 && sinceStrike < 0.22) {
        const pulse = Math.sin(Math.PI * sinceStrike / 0.22)
        attackBob = pulse * 0.1
        if (definition.role === 'melee') attackLungeZ = pulse * 0.18
      } else if (remaining <= windup) {
        const charge = 1 - Math.max(0, remaining) / windup
        attackBob = -charge * 0.05
      } else {
        attackBob = Math.sin(animationTimeRef.current * 3.5) * 0.015
      }
    } else if (!fall && entity.behaviorState === 'reviving') {
      attackBob = Math.sin(animationTimeRef.current * 4.5) * 0.06
    }
    const hitAge = visualClockRef.current - (entity.combat.lastDamagedAtSeconds ?? -Infinity)
    if (!fall && hitAge >= 0 && hitAge < 0.22) {
      const hitPulse = Math.sin(Math.PI * hitAge / 0.22)
      const hitStrength = Math.min(1.65, Math.max(0.75, (entity.combat.lastDamageAmount ?? 10) / 14))
      const pitchScale = definition?.body.shape === 'box' ? 0.08 : 0.24
      body.quaternion.setFromAxisAngle(HIT_RECOIL_AXIS, -pitchScale * hitStrength * hitPulse)
      body.position.z = attackLungeZ - 0.18 * hitStrength * hitPulse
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
    groupRef.current.position.y += (targetY - groupRef.current.position.y) * Math.min(1, interpolation * 1.35)
  }, -3)
  if (!definition) return null
  const faction = getWorldFactionPalette(entity.factionId)
  const { attackRangeStuds, minimumRangeStuds = 0 } = definition.combat
  const rangeColor = faction.groundRing ?? '#0e7490'
  return (
    <group
      ref={groupRef}
      position={ghost ? [entity.transform.x, entity.transform.y, entity.transform.z] : undefined}
      rotation={ghost ? [0, entity.transform.rotationRadians, 0] : undefined}
      userData={ghost ? { placementGhost: true } : undefined}
      onClick={ghost || !onSelect ? undefined : (event) => {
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
          <WorldEntityModel
            entity={entity}
            elapsedSeconds={elapsedSeconds}
            ghost={ghost}
            paused={paused}
            motionRoot={groupRef}
            bodyPivot={bodyPivotRef}
            fallAmount={fallAmountRef}
            idlePose={idlePose}
            registry={registry}
            selected={selected}
            readFrame={readFrame}
          />
        </group>
      </group>
      {!ghost && showNameplate && (entity.health > 0 || selected || hovered) && (
        <SceneLabel name="world-entity-nameplate" position={[0, definition.visual.heightStuds + 0.65, 0]}
          plate={selected ? 'selected' : hovered ? 'hovered' : 'normal'}
          text={entity.name} size={0.4} color={faction.nameplate} />
      )}
    </group>
  )
}, (before, after) => {
  if (before.readFrame !== after.readFrame || before.registry !== after.registry
    || before.ghost !== after.ghost || before.selected !== after.selected || before.hovered !== after.hovered
    || before.showNameplate !== after.showNameplate || before.placementActive !== after.placementActive
    || before.onSelect !== after.onSelect || before.onHover !== after.onHover) return false
  if (!after.readFrame) return before.entity === after.entity
    && before.elapsedSeconds === after.elapsedSeconds && before.paused === after.paused
  // Batched actors receive the live simulation state in their frame callbacks.
  const previous = before.entity
  const next = after.entity
  return previous.id === next.id && previous.definitionId === next.definitionId
    && previous.autonomy.decisionKey === next.autonomy.decisionKey
    && previous.factionId === next.factionId && previous.name === next.name
    && (!(after.selected || after.hovered || after.showNameplate) || (previous.health > 0) === (next.health > 0))
})

const MAX_BATCHED_ENTITY_INDICATORS = 256
const tempIndicatorDummy = new Object3D()
const tempIndicatorRight = new Vector3()
const tempIndicatorColor = new Color()

/**
 * Batches ALL world-entity health bars (background + fill) and faction ground rings
 * into 3 single InstancedMesh draw calls total (instead of 3*N meshes + N Billboards).
 */
const WorldEntityIndicatorsBatch = ({ entities, selectedId }: { entities: WorldEntity[]; selectedId?: string }) => {
  const bgRef = useRef<InstancedMesh>(null)
  const fillRef = useRef<InstancedMesh>(null)
  const ringRef = useRef<InstancedMesh>(null)
  const smoothPosRef = useRef(new Map<string, { x: number; y: number; z: number }>())

  useFrame(({ camera }, deltaSeconds) => {
    const bgMesh = bgRef.current
    const fillMesh = fillRef.current
    const ringMesh = ringRef.current
    if (!bgMesh || !fillMesh || !ringMesh) return

    const interp = 1 - Math.exp(-Math.min(deltaSeconds, 0.05) * 18)
    const count = Math.min(entities.length, MAX_BATCHED_ENTITY_INDICATORS)
    tempIndicatorRight.set(1, 0, 0).applyQuaternion(camera.quaternion)

    let barCount = 0
    let ringCount = 0
    for (let i = 0; i < count; i += 1) {
      const entity = entities[i]
      const def = worldEntityDefinitionById.get(entity.definitionId)
      if (!def || entity.health <= 0) continue
      let pos = smoothPosRef.current.get(entity.id)
      if (!pos) {
        pos = { x: entity.transform.x, y: entity.transform.y, z: entity.transform.z }
        smoothPosRef.current.set(entity.id, pos)
      } else {
        pos.x += (entity.transform.x - pos.x) * interp
        pos.y += (entity.transform.y - pos.y) * interp
        pos.z += (entity.transform.z - pos.z) * interp
      }

      const barY = pos.y + def.visual.heightStuds + 0.65
      // Health bar background
      tempIndicatorDummy.position.set(pos.x, barY, pos.z)
      tempIndicatorDummy.quaternion.copy(camera.quaternion)
      tempIndicatorDummy.scale.set(1.65, 0.16, 1)
      tempIndicatorDummy.updateMatrix()
      bgMesh.setMatrixAt(barCount, tempIndicatorDummy.matrix)

      // Health bar fill
      const ratio = Math.max(0, Math.min(1, entity.health / Math.max(1, entity.maxHealth)))
      const offsetX = -0.8 + ratio * 0.8
      tempIndicatorDummy.position.set(
        pos.x + tempIndicatorRight.x * offsetX,
        barY + tempIndicatorRight.y * offsetX,
        pos.z + tempIndicatorRight.z * offsetX,
      )
      tempIndicatorDummy.quaternion.copy(camera.quaternion)
      tempIndicatorDummy.scale.set(Math.max(0.001, 1.55 * ratio), 0.1, 1)
      tempIndicatorDummy.updateMatrix()
      fillMesh.setMatrixAt(barCount, tempIndicatorDummy.matrix)
      tempIndicatorColor.set(ratio > 0.6 ? '#4ade80' : ratio > 0.3 ? '#facc15' : '#ff3b30')
      fillMesh.setColorAt(barCount, tempIndicatorColor)
      barCount += 1

      // Faction ground ring for living blue/red units
      const ringColor = getWorldFactionPalette(entity.factionId).groundRing
      if (entity.health > 0 && entity.id !== selectedId && ringColor) {
        tempIndicatorDummy.position.set(pos.x, pos.y + 0.03, pos.z)
        tempIndicatorDummy.rotation.set(-Math.PI / 2, 0, 0)
        tempIndicatorDummy.scale.set(1, 1, 1)
        tempIndicatorDummy.updateMatrix()
        ringMesh.setMatrixAt(ringCount, tempIndicatorDummy.matrix)
        tempIndicatorColor.set(ringColor)
        ringMesh.setColorAt(ringCount, tempIndicatorColor)
        ringCount += 1
      }
    }

    bgMesh.count = barCount
    fillMesh.count = barCount
    ringMesh.count = ringCount
    bgMesh.instanceMatrix.needsUpdate = true
    fillMesh.instanceMatrix.needsUpdate = true
    if (fillMesh.instanceColor) fillMesh.instanceColor.needsUpdate = true
    ringMesh.instanceMatrix.needsUpdate = true
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true
  })

  return (
    <group>
      <instancedMesh ref={bgRef} args={[undefined, undefined, MAX_BATCHED_ENTITY_INDICATORS]} frustumCulled={false} renderOrder={10} raycast={() => null}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#020617" transparent opacity={0.92} depthTest={false} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={fillRef} args={[undefined, undefined, MAX_BATCHED_ENTITY_INDICATORS]} frustumCulled={false} renderOrder={11} raycast={() => null}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={1} depthTest={false} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={ringRef} args={[undefined, undefined, MAX_BATCHED_ENTITY_INDICATORS]} frustumCulled={false} raycast={() => null}>
        <ringGeometry args={[0.74, 0.92, 24]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.58} depthWrite={false} />
      </instancedMesh>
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

const StorySpeechBubble = ({ entities, line }: { entities: WorldEntity[]; line: WorldScenarioDialogueLine }) => {
  const speaker = entities.find(entity => entity.id === line.speakerId && entity.health > 0)
  const bubble = useRef<HTMLDivElement | null>(null)
  const lastPlacement = useRef('')
  const hud = useRef<SpeechExclusion[]>([])
  const point = useMemo(() => new Vector3(), [])
  const canvas = useThree(state => state.gl.domElement)
  const invalidate = useThree(state => state.invalidate)
  const attachBubble = useCallback((node: HTMLDivElement | null) => {
    bubble.current = node
    lastPlacement.current = ''
    if (node) invalidate()
  }, [invalidate])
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
      })
      invalidate()
    }
    const observer = new ResizeObserver(measure)
    const watch = () => {
      observer.disconnect()
      elements = Array.from(viewer.querySelectorAll(
        '.world-story-dock, .scene-display-toolbar, .world-simulation-controls, .world-entity-roster, .brick-editor-window',
      ))
      observer.observe(canvas)
      for (const element of elements) observer.observe(element)
      measure()
    }
    const panels = new MutationObserver(watch)
    panels.observe(viewer, { childList: true })
    watch()
    return () => { observer.disconnect(); panels.disconnect() }
  }, [canvas, invalidate])

  useFrame(({ camera, size }) => {
    const node = bubble.current
    if (!node || !speaker) return
    const blocked = [...hud.current]
    let anchor
    // Protect nearby faces and both nameplate lanes. Nothing is projected in
    // the common case (no scripted dialogue), and crowds remain bounded.
    for (let i = -1; i < Math.min(entities.length, 40); i++) {
      const entity: WorldEntity = i < 0 ? speaker : entities[i]
      if (i >= 0 && (entity === speaker || entity.health <= 0 || entity.kind !== 'actor')) continue
      const definition = worldEntityDefinitionById.get(entity.definitionId)
      if (!definition) continue
      const { x, y, z } = entity.transform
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
    const slot = anchor && layoutStorySpeech(anchor.x, anchor.y, size, blocked)
    if (!slot) {
      lastPlacement.current = ''
      node.style.visibility = 'hidden'
      return
    }
    const left = slot.left.toFixed(1)
    const top = slot.top.toFixed(1)
    const width = slot.width.toFixed(1)
    const pointer = slot.pointer.toFixed(1)
    const key = `${left}:${top}:${width}:${pointer}:${slot.tail}`
    if (key === lastPlacement.current) return
    lastPlacement.current = key
    node.style.transform = `translate3d(${left}px,${top}px,0)`
    node.dataset.tailSide = slot.tail
    node.toggleAttribute('data-compact', slot.width < 96)
    node.style.setProperty('--speech-pointer', `${pointer}px`)
    node.style.width = `${width}px`
    node.style.visibility = 'visible'
  })

  return speaker && <Html fullscreen calculatePosition={calculateSpeechOverlayPosition} zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
    <div className="world-entity-speech-overlay" aria-hidden="true">
      <div ref={attachBubble} className="world-entity-speech-bubble" style={speechBubbleStyle}
        data-scripted-dialogue data-entity-id={speaker.id} aria-label={`${speaker.name}: ${line.text}`}>
        <p><strong>{speaker.name}</strong> <span>{line.text}</span></p>
      </div>
    </div>
  </Html>
}

const WorldEntitySpeechLayer = ({ entities, selectedId, paused }: { entities: WorldEntity[]; selectedId?: string; paused: boolean }) => {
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
        const { x, y, z } = entity.transform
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

export const WorldEntityScene = ({ entities, events, elapsedSeconds, paused, preview, selectedId, controlledEntityId, placementActive, hiddenEntityIdSet, showHiddenObjects, showSpeechBubbles = true, storyDialogueLine, showNameplates = true, forceNameplates = false, renderScale, cullOffscreenModels, onSelect }: {
  entities: WorldEntity[]
  events: WorldEvent[]
  elapsedSeconds: number
  paused: boolean
  preview?: WorldEntity | WorldEntity[]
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
  const renderedEntities = useMemo(
    () => entities.filter((entity) => entity.id !== controlledEntityId && (showHiddenObjects || !hiddenEntityIdSet.has(entity.id))),
    [controlledEntityId, entities, hiddenEntityIdSet, showHiddenObjects],
  )
  const solidRenderedEntities = useMemo(
    () => renderedEntities.filter((entity) => !hiddenEntityIdSet.has(entity.id)),
    [hiddenEntityIdSet, renderedEntities],
  )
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
          entity={entity}
          paused={paused}
          elapsedSeconds={elapsedSeconds}
          selected={entity.id === selectedId}
          hovered={entity.id === activeHoveredEntityId}
          showNameplate={showAllNameplates || (showNameplates && (entity.id === selectedId || entity.id === activeHoveredEntityId))}
          placementActive={placementActive}
          ghost={hiddenEntityIdSet.has(entity.id)}
          onSelect={onSelect}
          onHover={hoverNameplateEnabled ? handleEntityHover : undefined}
          registry={batchModels && !hiddenEntityIdSet.has(entity.id) ? registry.current : undefined}
          readFrame={batchModels && !hiddenEntityIdSet.has(entity.id) ? readFrame : undefined}
        />
      ))}</WorldNameplates>
      {batchModels && <WorldEntityModelBatch registry={registry.current} renderScale={renderScale} cullOffscreen={cullOffscreenModels} selectedId={selectedId}
        onSelect={placementActive ? undefined : onSelect}
        onHover={hoverNameplateEnabled ? handleEntityHover : undefined} />}
      <WorldEntityIndicatorsBatch entities={solidRenderedEntities} selectedId={selectedId} />
      <WorldCombatNumbersLayer entities={solidRenderedEntities} selectedId={selectedId} elapsedSeconds={elapsedSeconds} paused={paused} />
      {showSpeechBubbles && (storyDialogueLine
        ? <StorySpeechBubble line={storyDialogueLine} entities={solidRenderedEntities} />
        : <WorldEntitySpeechLayer selectedId={selectedId} entities={solidRenderedEntities} paused={paused} />)}
      {preview && (Array.isArray(preview)
        ? preview.map((item) => <WorldEntityMesh key={item.id} entity={item} ghost />)
        : <WorldEntityMesh entity={preview} ghost />)}
      <WorldCombatSkillVfx
        events={events}
        entities={renderedEntities}
        elapsedSeconds={elapsedSeconds}
        paused={paused}
      />
    </group>
  )
}
