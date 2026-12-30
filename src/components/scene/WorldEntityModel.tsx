import { createVisualCooldown, type Gait } from '../../lib/worldMotion'
import { memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Group, type Material, type Object3D } from 'three'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { getMeleeArmPose } from '../../lib/worldMeleePresentation'
import { resolveWorldEntityVisualRole } from '../../lib/minifigureCostumes'
import { MINIFIGURE_EXPRESSIONS, type MinifigureExpression } from '../../lib/minifigurePrints'
import { catapultLoadedArmAngle, createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'
import type { WorldEntity } from '../../types/world'
import type { IdlePose } from '../../lib/worldEntityIdlePose'
import { registerWorldEntityRig, type WorldEntityFrameReader, type WorldEntityModelRegistry } from '../../lib/worldEntityRig'
import { isolateTeleportMaterials, type TeleportPlayback } from '../../lib/teleportPlayback'
import { BoundsOutline } from './BoundsOutline'
import { cloneMaterialWithLanternGlow, LanternGlow } from './useBrickLighting'

const catapultCooldownSeconds = worldEntityDefinitionById.get('catapult')!.combat.cooldownSeconds
const mageCombat = worldEntityDefinitionById.get('mage')!.combat
const knightCombat = worldEntityDefinitionById.get('knight')!.combat
const pikemanCombat = worldEntityDefinitionById.get('pikeman')!.combat
const skeletonCombat = worldEntityDefinitionById.get('skeleton')!.combat
const golemCombat = worldEntityDefinitionById.get('golem')!.combat
const dragonCombat = worldEntityDefinitionById.get('dragon')!.combat
const archerCombat = worldEntityDefinitionById.get('archer')!.combat
const priestDefinition = worldEntityDefinitionById.get('priest')!
const priestCombat = priestDefinition.combat
const priestSupport = priestDefinition.support!

const UnitSelectionBounds = ({ model }: { model?: Group }) => {
  const outline = useRef<Group>(null)
  const bounds = useMemo(() => ({
    result: new Box3(), part: new Box3(), local: new Matrix4(), inverse: new Matrix4(),
  }), [])
  useFrame(() => {
    const box = outline.current
    if (!box || !model) return
    model.updateWorldMatrix(true, true)
    bounds.inverse.copy(model.matrixWorld).invert()
    bounds.result.makeEmpty()
    model.traverse(object => {
      if (!(object instanceof Mesh) || !object.visible) return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      if (!object.geometry.boundingBox) return
      bounds.local.multiplyMatrices(bounds.inverse, object.matrixWorld)
      bounds.result.union(bounds.part.copy(object.geometry.boundingBox).applyMatrix4(bounds.local))
    })
    if (bounds.result.isEmpty()) return
    bounds.result.getCenter(box.position)
    bounds.result.getSize(box.scale).addScalar(.18)
  }, -1)
  return (
    <group ref={outline} name="world-unit-selection-bounds" position={[0, 2.5, 0]} scale={[2.1, 5.2, 1.55]}
      userData={{ ignoreFirstPersonRaycast: true }}>
      <BoundsOutline position={[0, 0, 0]} size={[1, 1, 1]} color="#38bdf8" />
    </group>
  )
}

export const WorldEntityModel = memo(function WorldEntityModel({
  entity, factionColor, elapsedSeconds, ghost, teleportFade, paused: initialPaused, motionRoot, bodyPivot, fallAmount, gait, idlePose, registry, selected, readFrame,
}: {
  entity: WorldEntity
  factionColor?: string
  teleportFade?: TeleportPlayback
  elapsedSeconds: number
  ghost: boolean
  paused: boolean
  motionRoot: RefObject<Group>
  bodyPivot: RefObject<Group>
  gait: RefObject<Gait>
  fallAmount: RefObject<number>
  idlePose: IdlePose
  registry?: WorldEntityModelRegistry
  selected?: boolean
  readFrame?: WorldEntityFrameReader
}) {
  const { id, definitionId, factionId, visualScale = 1 } = entity
  const visualRole = resolveWorldEntityVisualRole(entity)
  const [ready, setReady] = useState(false)
  const invalidate = useThree(state => state.invalidate)
  const batchAnchor = useRef<Group>(null)
  const time = useRef(0)
  const visualCooldown = useMemo(createVisualCooldown, [id])
  const rightArmAngle = useRef(0)
  const leftArmAngle = useRef(0)
  const previousCartPosition = useRef<Vector3>()
  const previousCartYaw = useRef<number>()
  const activeFaceRef = useRef<MinifigureExpression>('idle')
  const idleMoodRef = useRef<MinifigureExpression>('idle')
  const nextMoodAtRef = useRef(0)
  const nextBlinkAtRef = useRef(0)
  const blinkUntilRef = useRef(0)
  const chatPhaseRef = useRef(0)
  const rngSeedRef = useRef(0)
  useLayoutEffect(() => {
    let hash = 2166136261
    for (let i = 0; i < id.length; i += 1) {
      hash ^= id.charCodeAt(i)
      hash = Math.imul(hash, 16777619)
    }
    rngSeedRef.current = (hash >>> 0) || 1
    const unit = ((hash >>> 0) % 1000) / 1000
    nextMoodAtRef.current = 0.8 + unit * 3.2
    nextBlinkAtRef.current = 1.2 + ((unit * 7.3) % 1) * 3.5
  }, [id])
  useEffect(() => {
    let canceled = false
    void loadMinifigureMoulds().then(() => {
      if (!canceled) { setReady(true); invalidate() }
    }).catch(() => { /* Keep the placement silhouette if local mould loading fails. */ })
    return () => { canceled = true }
  }, [invalidate, definitionId])
  const model = useMemo(() => ready || visualRole === 'catapult' ? createWorldEntityVisual(visualRole, factionId, ghost, visualScale, factionColor) : undefined, [ready, visualRole, factionId, ghost, visualScale, factionColor])
  const lanternRig = useContext(LanternGlow)
  const placeholder = useRef<Group>(null)
  const fade = useRef<ReturnType<typeof isolateTeleportMaterials>>()
  useLayoutEffect(() => {
    if (!model || registry || ghost) return
    const originals = new Map<Mesh, Material | Material[]>()
    const clones = new Map<Material, Material>()
    const patchMaterial = (source: Material): Material => {
      if (!(source instanceof MeshStandardMaterial)) return source
      let copy = clones.get(source)
      if (!copy) {
        copy = cloneMaterialWithLanternGlow(source, lanternRig, { emissiveLamps: false, isCharacter: true })
        clones.set(source, copy)
      }
      return copy
    }
    model.traverse(part => {
      if (!(part instanceof Mesh)) return
      originals.set(part, part.material)
      part.material = Array.isArray(part.material) ? part.material.map(patchMaterial) : patchMaterial(part.material)
    })
    return () => {
      for (const [part, original] of originals) part.material = original
      for (const copy of clones.values()) copy.dispose()
      originals.clear()
      clones.clear()
    }
  }, [model, registry, ghost, lanternRig])
  useLayoutEffect(() => {
    const root = model ?? placeholder.current
    if (!teleportFade || !root || registry || ghost) return
    const materials = isolateTeleportMaterials(root)
    fade.current = materials
    return () => { materials.dispose(); fade.current = undefined }
  }, [teleportFade, model, registry, ghost, lanternRig])
  const isCatapult = definitionId === 'catapult'
  const joints = useMemo(() => model && !isCatapult
    ? ['left-leg', 'right-leg', 'left-arm', 'right-arm'].map(name => model.getObjectByName(name) as Group)
    : [], [isCatapult, model])
  const cart = useMemo(() => {
    if (!model || !isCatapult) return undefined
    return {
      arm: model.getObjectByName('throwing-arm')!,
      stone: model.getObjectByName('loaded-stone')!,
      wheels: ['front-axle', 'rear-axle'].flatMap(name => model.getObjectByName(name)!.children),
    }
  }, [isCatapult, model])
  useLayoutEffect(() => {
    if (!registry || !model || !batchAnchor.current) return
    const animatedParts = cart ? [cart.arm, ...cart.wheels] : joints
    const pose = motionRoot.current && bodyPivot.current ? { root: motionRoot.current, pivot: bodyPivot.current } : undefined
    const visual = worldEntityDefinitionById.get(definitionId)?.visual
    const height = (visual?.heightStuds ?? 5) * visualScale
    const unregister = registerWorldEntityRig(registry, id, model, batchAnchor.current, animatedParts, {
      role: visualRole, faction: factionId, factionColor, height,
      // Include swung weapons and the catapult's moving arm around the model center.
      visibilityRadius: .9 + Math.hypot(height, (visual?.widthStuds ?? 2) * visualScale, (visual?.depthStuds ?? 1.5) * visualScale) / 2,
    }, pose)
    invalidate()
    return unregister
  }, [bodyPivot, cart, definitionId, factionId, factionColor, id, invalidate, joints, model, motionRoot, registry, visualRole, visualScale])
  const faceMeshes = useMemo(() => {
    if (!model || ghost) return undefined
    const faceGroup = model.getObjectByName('face-expressions')
    if (!faceGroup) return undefined
    const map = new Map<MinifigureExpression, Object3D>()
    for (const expression of MINIFIGURE_EXPRESSIONS) {
      const child = faceGroup.getObjectByName(`face-${expression}`)
      if (child) map.set(expression, child)
    }
    return map.size > 0 ? map : undefined
  }, [ghost, model])
  useLayoutEffect(() => {
    activeFaceRef.current = 'idle'
  }, [faceMeshes])
  useFrame((_state, delta) => {
    if (teleportFade) fade.current?.setOpacity(teleportFade.opacity)
    if (!model || ghost) return
    const frame = readFrame?.(id)
    const actor = frame?.entity ?? entity
    const rig = registry?.get(model)
    if (rig?.distant || rig?.offscreen) {
      if (!(frame?.paused ?? initialPaused)) time.current += Math.min(delta, 0.05)
      previousCartPosition.current = undefined
      return
    }
    const alive = actor.health > 0
    const { behaviorState, speech, combat } = actor
    const blocking = Boolean(combat.isBlocking)
    const paused = frame?.paused ?? initialPaused
    const elapsed = frame?.elapsedSeconds ?? elapsedSeconds
    const cooldown = visualCooldown(elapsed, combat.cooldownRemainingSeconds, delta, paused)
    const hurt = alive && combat.lastDamagedAtSeconds !== undefined && elapsed - combat.lastDamagedAtSeconds < .75
    const speaking = alive && speech && speech.expiresAtSeconds > elapsed && speech.message !== 'combat-hurt'
    const nextRand = () => {
      let s = rngSeedRef.current
      s ^= s << 13
      s ^= s >>> 17
      s ^= s << 5
      rngSeedRef.current = (s >>> 0) || 1
      return (rngSeedRef.current % 10000) / 10000
    }
    if (faceMeshes) {
      const t = time.current
      if (!paused) {
        if (t >= nextMoodAtRef.current) {
          const r = nextRand()
          idleMoodRef.current = r < 0.4 ? 'idle' : r < 0.64 ? 'happy' : r < 0.84 ? 'wink' : 'curious'
          nextMoodAtRef.current = t + 2.4 + nextRand() * 3.6
        }
        if (t >= nextBlinkAtRef.current) {
          blinkUntilRef.current = t + 0.14
          nextBlinkAtRef.current = t + 2.6 + nextRand() * 3.2
        }
        if (speaking) chatPhaseRef.current += Math.min(delta, 0.05)
      }
      let nextFace: MinifigureExpression
      if (!alive) {
        nextFace = 'dead'
      } else if (hurt) {
        nextFace = 'hurt'
      } else if (speaking) {
        const beat = Math.floor(chatPhaseRef.current * 4.2) % 4
        nextFace = beat === 0 || beat === 2 ? 'chat' : beat === 1 ? 'happy' : 'wink'
      } else if (behaviorState === 'reviving') {
        nextFace = 'happy'
      } else if (behaviorState === 'attacking') {
        nextFace = 'attack'
      } else if (t < blinkUntilRef.current) {
        nextFace = 'blink'
      } else {
        nextFace = idleMoodRef.current
      }
      if (nextFace !== activeFaceRef.current) {
        const prevMesh = faceMeshes.get(activeFaceRef.current)
        if (prevMesh) prevMesh.visible = false
        const nextMesh = faceMeshes.get(nextFace)
        if (nextMesh) nextMesh.visible = true
        activeFaceRef.current = nextFace
      }
    }
    if (paused) return
    if (cart) {
      time.current += Math.min(delta, .05)
      const chassis = motionRoot.current
      if (chassis) {
        const previous = previousCartPosition.current ??= chassis.position.clone()
        const dx = chassis.position.x - previous.x
        const dz = chassis.position.z - previous.z
        const yaw = chassis.rotation.y
        const yawChange = yaw - (previousCartYaw.current ?? yaw)
        const turn = Math.atan2(Math.sin(yawChange), Math.cos(yawChange))
        const heading = yaw - turn * .5
        const distance = dx * Math.sin(heading) + dz * Math.cos(heading)
        for (const wheel of cart.wheels) wheel.rotation.x += (distance - turn * wheel.position.x) / .62
        previous.copy(chassis.position)
        previousCartYaw.current = yaw
      }
      const sinceShot = catapultCooldownSeconds - cooldown
      const releasing = alive && behaviorState === 'attacking' && sinceShot >= 0 && sinceShot < .72
      const angle = releasing
        ? 1.52 + (catapultLoadedArmAngle - 1.52) * Math.max(0, (sinceShot - .16) / .56)
        : catapultLoadedArmAngle
      cart.arm.rotation.x += (angle - cart.arm.rotation.x) * (1 - Math.exp(-delta * 22))
      cart.stone.visible = !releasing
      return
    }
    time.current += Math.min(delta, .05)
    const fall = fallAmount.current ?? 0
    if (fall > .025) {
      joints[0].rotation.x = -.22 * fall
      joints[1].rotation.x = -.42 * fall
      joints[2].rotation.set(-.52 * fall, 0, .37 * fall)
      joints[3].rotation.set(-.66 * fall, 0, -.26 * fall)
      return
    }
    joints[2].rotation.z = 0
    joints[3].rotation.z = 0
    const walking = alive && behaviorState === 'moving'
    const step = gait.current
    const run = step?.run ?? 0
    const swing = alive && step ? Math.sin(step.phase) * (.38 + .42 * run) * step.amount : 0
    const armSwing = swing * (.65 + .22 * run)
    const stride = faceMeshes && step ? swing * step.forward : swing
    joints[0].rotation.x = stride
    joints[1].rotation.x = -stride
    if (faceMeshes) {
      const lateral = swing * (step?.side ?? 0) * .55
      joints[0].rotation.z = -lateral
      joints[1].rotation.z = lateral
    }
    joints[2].rotation.x = (definitionId === 'knight' || definitionId === 'heavy-knight') && blocking
      ? -.85 + Math.sin(time.current * 6) * .05
      : -armSwing
    joints[3].rotation.x = armSwing
    // A few non-humanoids use arm joints for wings or front legs.
    if (faceMeshes && idlePose.leftArm) {
      joints[2].rotation.x = leftArmAngle.current = idlePose.leftArm
      joints[3].rotation.x = rightArmAngle.current = idlePose.rightArm
      return
    }
    if (definitionId === 'dragon' && alive) {
      // Dragon: left-arm (joints[2]) and right-arm (joints[3]) are articulated wings!
      const isCasting = behaviorState === 'attacking'
      const charge = isCasting && cooldown <= dragonCombat.windupSeconds ? 1 - Math.max(0, cooldown) / dragonCombat.windupSeconds : 0
      const sinceBreath = isCasting ? dragonCombat.cooldownSeconds - cooldown : -1
      const flapSpeed = isCasting ? 10 : walking ? 8.5 : 3.2
      const flapAmp = isCasting ? 0.36 : walking ? 0.44 : 0.14
      const baseSpread = isCasting
        ? (sinceBreath >= 0 && sinceBreath < 0.25 ? 0.42 : 0.22 + charge * 0.34)
        : (walking ? 0.18 : 0.1)
      const wingAngle = baseSpread + Math.sin(time.current * flapSpeed) * flapAmp
      joints[2].rotation.x = 0
      joints[3].rotation.x = 0
      joints[2].rotation.z = wingAngle
      joints[3].rotation.z = -wingAngle
      return
    }
    if (definitionId === 'mage' && alive) {
      const charge = cooldown <= mageCombat.windupSeconds ? 1 - cooldown / mageCombat.windupSeconds : 0
      const release = Math.max(0, 1 - (mageCombat.cooldownSeconds - cooldown) / .36)
      const cast = behaviorState === 'attacking'
      joints[3].rotation.x = cast ? -.58 - charge * .72 - release * .88 : -.53 + swing * .12
      joints[2].rotation.x = cast ? -.3 - charge * .7 : -armSwing
      return
    }
    if (alive && (behaviorState === 'attacking' || behaviorState === 'reviving')) {
      const smooth = 1 - Math.exp(-delta * 26)
      if (definitionId === 'monkey-king' || definitionId === 'rake-warrior') {
        const pose = getMeleeArmPose(worldEntityDefinitionById.get(definitionId)!, cooldown)
        const blend = pose.contact ? 1 : smooth
        rightArmAngle.current += (pose.right - rightArmAngle.current) * blend
        leftArmAngle.current += (pose.left - leftArmAngle.current) * blend
        joints[3].rotation.set(rightArmAngle.current, 0, pose.roll)
        joints[2].rotation.x = leftArmAngle.current
      } else if (definitionId === 'archer') {
        // Archer: synchronize bow draw -> release recoil -> nock with archerCombat cooldown & windup
        // Right arm at -0.65 cancels weapon mount +0.65 so the bow stands cleanly vertical toward the target
        const sinceShot = archerCombat.cooldownSeconds - cooldown
        let targetRight = -0.52
        let targetLeft = -0.2
        if (sinceShot >= 0 && sinceShot < 0.22) {
          const t = sinceShot / 0.22
          targetRight = -0.82 + t * 0.17 // crisp release recoil settling back to -0.65
          targetLeft = -0.25 + t * 0.15
        } else if (cooldown <= archerCombat.windupSeconds) {
          const t = 1 - Math.max(0, cooldown) / archerCombat.windupSeconds
          targetRight = -0.65 // steady vertical aim while drawing
          targetLeft = -0.2 - t * 0.68 // draw bowstring smoothly up to -0.88
        } else {
          targetRight = -0.5 + Math.sin(time.current * 4) * 0.03 // nocking next arrow
          targetLeft = -0.22
        }
        rightArmAngle.current += (targetRight - rightArmAngle.current) * smooth
        leftArmAngle.current += (targetLeft - leftArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        joints[2].rotation.x = leftArmAngle.current
      } else if (definitionId === 'priest') {
        // Priest: synchronize staff channel -> release pulse with combat/heal or revive cooldown & windup
        const isReviveCooldown = behaviorState === 'reviving' && cooldown > priestCombat.cooldownSeconds + 0.05
        const windup = isReviveCooldown ? priestSupport.reviveWindupSeconds : priestCombat.windupSeconds
        const cd = isReviveCooldown ? priestSupport.reviveCooldownSeconds : priestCombat.cooldownSeconds
        const sinceCast = cd - cooldown
        let targetRight = -0.58 + Math.sin(time.current * 3) * 0.04
        let targetLeft = -0.2
        if (sinceCast >= 0 && sinceCast < 0.28) {
          const t = sinceCast / 0.28
          targetRight = -1.16 + t * 0.58 // release surge returning to upright staff (-0.58)
          targetLeft = -0.78 + t * 0.58
        } else if (cooldown <= windup) {
          const t = 1 - Math.max(0, cooldown) / windup
          targetRight = -0.58 - t * 0.54 // raise staff smoothly to -1.12 during windup/channel
          targetLeft = -0.25 - t * 0.48
        }
        rightArmAngle.current += (targetRight - rightArmAngle.current) * smooth
        leftArmAngle.current += (targetLeft - leftArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        joints[2].rotation.x = leftArmAngle.current
      } else if (definitionId === 'pikeman') {
        // Pikeman: pull halberd back on windup -> crisp forward thrust on hit -> guard ready
        const sinceThrust = pikemanCombat.cooldownSeconds - cooldown
        let targetRight = -0.58 + Math.sin(time.current * 3.8) * 0.04
        let targetLeft = -0.35
        if (sinceThrust >= 0 && sinceThrust < 0.18) {
          const t = sinceThrust / 0.18
          targetRight = -0.15 - t * 1.15 // crisp forward pike thrust to -1.30
          targetLeft = -0.25 - t * 0.65
        } else if (sinceThrust >= 0.18 && sinceThrust < 0.48) {
          const t = (sinceThrust - 0.18) / 0.3
          targetRight = -1.3 + t * 0.72 // recover smoothly to -0.58
          targetLeft = -0.9 + t * 0.55
        } else if (cooldown <= pikemanCombat.windupSeconds) {
          const t = 1 - Math.max(0, cooldown) / pikemanCombat.windupSeconds
          targetRight = -0.58 + t * 0.43 // draw back to -0.15 before thrust
          targetLeft = -0.35 + t * 0.1
        }
        rightArmAngle.current += (targetRight - rightArmAngle.current) * smooth
        leftArmAngle.current += (targetLeft - leftArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        joints[2].rotation.x = leftArmAngle.current
      } else if (definitionId === 'golem' || definitionId === 'bull-demon-king' || definitionId === 'green-giant-knight' || definitionId === 'cyclops' || definitionId === 'mountain-troll') {
        // Heavy boss two-handed overhead raise on windup -> thunderous ground slam on hit
        const heavyCombat = worldEntityDefinitionById.get(definitionId)?.combat ?? golemCombat
        const sinceSlam = heavyCombat.cooldownSeconds - cooldown
        let targetArm = -0.25 + Math.sin(time.current * 2.6) * 0.05
        if (sinceSlam >= 0 && sinceSlam < 0.22) {
          const t = sinceSlam / 0.22
          targetArm = -2.1 + t * 2.55
        } else if (sinceSlam >= 0.22 && sinceSlam < 0.65) {
          const t = (sinceSlam - 0.22) / 0.43
          targetArm = 0.45 - t * 0.7
        } else if (cooldown <= heavyCombat.windupSeconds) {
          const t = 1 - Math.max(0, cooldown) / heavyCombat.windupSeconds
          targetArm = -0.25 - t * 1.85
        }
        rightArmAngle.current += (targetArm - rightArmAngle.current) * smooth
        leftArmAngle.current += (targetArm - leftArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        joints[2].rotation.x = leftArmAngle.current
      } else if (definitionId === 'skeleton') {
        // Skeleton: brisk rapid scimitar slashes synced to fast skeletonCombat cooldown
        const sinceStrike = skeletonCombat.cooldownSeconds - cooldown
        let targetSlashAngle: number
        if (sinceStrike >= 0 && sinceStrike < 0.14) {
          const t = sinceStrike / 0.14
          targetSlashAngle = -1.15 + t * 1.62
        } else if (sinceStrike >= 0.14 && sinceStrike < 0.36) {
          const t = (sinceStrike - 0.14) / 0.22
          targetSlashAngle = 0.47 - t * 0.85
        } else if (cooldown <= skeletonCombat.windupSeconds) {
          const t = 1 - Math.max(0, cooldown) / skeletonCombat.windupSeconds
          targetSlashAngle = -0.38 - t * 0.77
        } else {
          targetSlashAngle = -0.38 + Math.sin(time.current * 5.2) * 0.05
        }
        rightArmAngle.current += (targetSlashAngle - rightArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        joints[2].rotation.x = -0.38 + Math.sin(time.current * 4.5) * 0.08
      } else {
        // Generic melee/caster attack synced to each definition's own combat cooldown & windup
        const roleCombat = worldEntityDefinitionById.get(definitionId)?.combat ?? knightCombat
        const sinceStrike = roleCombat.cooldownSeconds - cooldown
        let targetSlashAngle: number
        const heavy = roleCombat.damage >= 20
        const followThrough = heavy ? .14 : .10
        const recovery = Math.min(heavy ? .38 : .27, roleCombat.cooldownSeconds - roleCombat.windupSeconds - followThrough)
        if (sinceStrike >= 0 && sinceStrike < followThrough) {
          const t = sinceStrike / followThrough
          targetSlashAngle = .42 - 1.47 * (1 - t) ** 2
        } else if (sinceStrike >= followThrough && sinceStrike < followThrough + recovery) {
          const t = (sinceStrike - followThrough) / recovery
          targetSlashAngle = .42 - .77 * t * t * (3 - 2 * t)
        } else if (cooldown <= roleCombat.windupSeconds) {
          const t = 1 - Math.max(0, cooldown) / Math.max(0.05, roleCombat.windupSeconds)
          targetSlashAngle = -0.35 - t * t * (3 - 2 * t) * 0.7 // wind up before next hit
        } else {
          targetSlashAngle = -0.35 + Math.sin(time.current * 4) * 0.04 // combat ready stance
        }
        rightArmAngle.current += (targetSlashAngle - rightArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        // Hold off-hand/shield arm defensively forward
        joints[2].rotation.x = -.42 + Math.sin(time.current * 3.8) * .06
      }
    } else {
      rightArmAngle.current = armSwing
      leftArmAngle.current = -armSwing
    }
    if (step && alive && actor.kind === 'actor' && definitionId !== 'dragon') {
      // Layer over the base pose without writing back into the attack smoother.
      joints[2].rotation.x -= .34 * step.block
      joints[3].rotation.x += .16 * step.hit
    }
  }, -2)
  return <>
    {model ? (registry
      ? <group ref={batchAnchor} />
      : <primitive object={model} dispose={null} />) : <group ref={placeholder}>
      <mesh position={[0, 2.7, 0]}><boxGeometry args={[1.9, 1.8, 1]} /><meshStandardMaterial color={ghost ? '#22d3ee' : '#64748b'} transparent={ghost} opacity={ghost ? .38 : 1} depthWrite={!ghost} /></mesh>
      <mesh position={[0, 4.1, 0]}><cylinderGeometry args={[.65, .65, 1.4, 16]} /><meshStandardMaterial color={ghost ? '#22d3ee' : '#ffcd42'} transparent={ghost} opacity={ghost ? .38 : 1} depthWrite={!ghost} /></mesh>
    </group>}
    {selected && !ghost && <UnitSelectionBounds model={model} />}
  </>
})
