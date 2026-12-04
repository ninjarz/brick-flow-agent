import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, Matrix4, Mesh, Vector3, type Group } from 'three'
import { worldEntityDefinitionById } from '../../data/worldEntityDefinitions'
import { catapultLoadedArmAngle, createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'
import type { WorldEntity } from '../../types/world'
import { registerWorldEntityRig, type WorldEntityModelRegistry } from '../../lib/worldEntityRig'
import { BoundsOutline } from './BoundsOutline'

const catapultCooldownSeconds = worldEntityDefinitionById.get('catapult')!.combat.cooldownSeconds
const mageCombat = worldEntityDefinitionById.get('mage')!.combat
const knightCombat = worldEntityDefinitionById.get('knight')!.combat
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
  id, definitionId, factionId, alive, behaviorState, blocking, cooldown, ghost, paused, motionRoot, fallAmount, registry, selected,
}: {
  id: string
  definitionId: WorldEntity['definitionId']
  factionId: WorldEntity['factionId']
  alive: boolean
  behaviorState: WorldEntity['behaviorState']
  blocking: boolean
  cooldown: number
  ghost: boolean
  paused: boolean
  motionRoot: RefObject<Group>
  fallAmount: RefObject<number>
  registry?: WorldEntityModelRegistry
  selected?: boolean
}) {
  const [ready, setReady] = useState(false)
  const { invalidate } = useThree()
  const batchAnchor = useRef<Group>(null)
  const time = useRef(0)
  const rightArmAngle = useRef(0)
  const leftArmAngle = useRef(0)
  const previousCartPosition = useRef<Vector3>()
  const previousCartYaw = useRef<number>()
  useEffect(() => {
    let canceled = false
    void loadMinifigureMoulds().then(() => {
      if (!canceled) { setReady(true); invalidate() }
    }).catch(() => { /* Keep the placement silhouette if local mould loading fails. */ })
    return () => { canceled = true }
  }, [invalidate, definitionId])
  const model = useMemo(() => ready || definitionId === 'catapult' ? createWorldEntityVisual(definitionId, factionId, ghost) : undefined, [ready, definitionId, factionId, ghost])
  useLayoutEffect(() => {
    if (!registry || !model || !batchAnchor.current) return
    const unregister = registerWorldEntityRig(registry, id, model, batchAnchor.current)
    invalidate()
    return unregister
  }, [id, invalidate, model, registry])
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
  useFrame((_state, delta) => {
    if (!model || paused || ghost) return
    if (cart) {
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
    const swing = walking ? Math.sin(time.current * 9) * .38 : 0
    joints[0].rotation.x = swing
    joints[1].rotation.x = -swing
    joints[2].rotation.x = definitionId === 'knight' && blocking
      ? -.85 + Math.sin(time.current * 6) * .05
      : -swing * .65
    joints[3].rotation.x = swing * .65
    if (definitionId === 'mage' && alive) {
      const charge = cooldown <= mageCombat.windupSeconds ? 1 - cooldown / mageCombat.windupSeconds : 0
      const release = Math.max(0, 1 - (mageCombat.cooldownSeconds - cooldown) / .36)
      const cast = behaviorState === 'attacking'
      joints[3].rotation.x = cast ? -.58 - charge * .72 - release * .88 : -.53 + swing * .12
      joints[2].rotation.x = cast ? -.3 - charge * .7 : -swing * .65
      return
    }
    if (alive && (behaviorState === 'attacking' || behaviorState === 'reviving')) {
      const smooth = 1 - Math.exp(-delta * 26)
      if (definitionId === 'archer') {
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
      } else {
        // Knight: synchronize slash 1:1 with combat cooldown & windup
        // (windup -> fast forward chop right when hit lands -> recovery -> ready stance)
        const sinceStrike = knightCombat.cooldownSeconds - cooldown
        let targetSlashAngle: number
        if (sinceStrike >= 0 && sinceStrike < 0.16) {
          const t = sinceStrike / 0.16
          targetSlashAngle = -1.05 + t * 1.47 // fast downward chop to +0.42
        } else if (sinceStrike >= 0.16 && sinceStrike < 0.48) {
          const t = (sinceStrike - 0.16) / 0.32
          targetSlashAngle = 0.42 - t * 0.77 // recover smoothly to -0.35
        } else if (cooldown <= knightCombat.windupSeconds) {
          const t = 1 - Math.max(0, cooldown) / knightCombat.windupSeconds
          targetSlashAngle = -0.35 - t * 0.7 // wind up to -1.05 before next hit
        } else {
          targetSlashAngle = -0.35 + Math.sin(time.current * 4) * 0.04 // combat ready stance
        }
        rightArmAngle.current += (targetSlashAngle - rightArmAngle.current) * smooth
        joints[3].rotation.x = rightArmAngle.current
        // Hold shield arm defensively forward
        joints[2].rotation.x = -.42 + Math.sin(time.current * 3.8) * .06
      }
    } else {
      rightArmAngle.current = swing * .65
      leftArmAngle.current = -swing * .65
    }
  }, -2)
  return <>
    {model ? (registry
      ? <group ref={batchAnchor} />
      : <primitive object={model} dispose={null} />) : <group>
      <mesh position={[0, 2.7, 0]}><boxGeometry args={[1.9, 1.8, 1]} /><meshStandardMaterial color={ghost ? '#22d3ee' : '#64748b'} transparent={ghost} opacity={ghost ? .38 : 1} depthWrite={!ghost} /></mesh>
      <mesh position={[0, 4.1, 0]}><cylinderGeometry args={[.65, .65, 1.4, 16]} /><meshStandardMaterial color={ghost ? '#22d3ee' : '#ffcd42'} transparent={ghost} opacity={ghost ? .38 : 1} depthWrite={!ghost} /></mesh>
    </group>}
    {selected && !ghost && <UnitSelectionBounds model={model} />}
  </>
})
