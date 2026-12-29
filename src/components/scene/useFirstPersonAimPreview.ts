import { useEffect, useMemo, useRef } from 'react'
import { BufferAttribute, BufferGeometry, LineBasicMaterial, Line as ThreeLine, Plane, Vector2, Vector3, type Camera, type Group, type Mesh, type Object3D, type Raycaster, type Scene } from 'three'
import { friendly, isTechnique, techniques } from '../../lib/battleEffects'
import { updateBlastReticleUniforms } from '../../lib/cameraPeekShader'
import {
  ARCHER_GRAVITY,
  CATAPULT_BLAST_RADIUS,
  computeArcherArrowVelocity,
  computeCatapultLaunchVelocity,
  sampleCatapultTrajectory,
  type CatapultVec3,
} from '../../lib/catapultBallistics'
import { clipTrajectoryToHostileActor } from '../../lib/firstPersonAimPreview'
import { arrowSpread, blessing, priestCast, spells, type SkillChoice } from '../../lib/firstPersonSkills'
import type { ThirdPersonCollider } from '../../lib/thirdPersonPhysics'
import type { Diplomacy } from '../../lib/worldCombatDiplomacy'
import type { WorldEntity, WorldEntityDefinition } from '../../types/world'

const MAX_TRAJECTORY_POINTS = 46
const CENTER_NDC = new Vector2(0, 0)
const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0)

export type AimPreviewFrameInput = {
  isWeaponMode: boolean
  roleId: string
  choice: SkillChoice
  activeEntity: WorldEntity
  definition: WorldEntityDefinition | undefined
  characterHeight: number
  next: { x: number; y: number; z: number }
  syncedNext: { x: number; y: number; z: number; rotationRadians: number }
  lookYaw: number
  forwardVec: Vector3
  camera: Camera
  scene: Scene
  raycaster: Raycaster
  tempGroundPoint: Vector3
  collider: ThirdPersonCollider
  worldEntities: readonly WorldEntity[]
  diplomacy: Diplomacy | undefined
  hiddenIds: ReadonlySet<string>
  elapsed: number
  shouldIgnoreRaycastObject: (object: Object3D) => boolean
}

export function useFirstPersonAimPreview() {
  const areaRef = useRef<Group>(null)
  const groundReticleRef = useRef<Mesh>(null)
  const priestTargetRef = useRef<CatapultVec3>({ x: 0, y: 0, z: 0 })

  const aimingLines = useMemo(() => {
    return [0, 1, 2].map(() => {
      const geometry = new BufferGeometry()
      const positions = new Float32Array(MAX_TRAJECTORY_POINTS * 3)
      geometry.setAttribute('position', new BufferAttribute(positions, 3))
      geometry.setDrawRange(0, 0)
      const material = new LineBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.78 })
      const line = new ThreeLine(geometry, material)
      line.frustumCulled = false
      line.raycast = () => undefined
      return line
    })
  }, [])

  useEffect(() => () => {
    for (const line of aimingLines) {
      line.geometry.dispose()
      line.material.dispose()
    }
    updateBlastReticleUniforms(false)
  }, [aimingLines])

  const updateAimPreview = (input: AimPreviewFrameInput) => {
    const {
      isWeaponMode,
      roleId,
      choice,
      activeEntity,
      definition,
      characterHeight,
      next,
      syncedNext,
      lookYaw,
      forwardVec,
      camera,
      scene,
      raycaster,
      tempGroundPoint,
      collider,
      worldEntities,
      diplomacy,
      hiddenIds,
      elapsed,
      shouldIgnoreRaycastObject,
    } = input

    if (areaRef.current) {
      const area = areaRef.current
      area.position.set(syncedNext.x, syncedNext.y + 0.06, syncedNext.z)
      area.rotation.y = lookYaw
      for (const marker of area.children) marker.visible = isWeaponMode && marker.name === choice
    }

    const writeAimLine = (lineIdx: number, points: ReadonlyArray<[number, number, number]>, color: string, opacity = 0.78) => {
      const line = aimingLines[lineIdx]
      const posAttr = line.geometry.getAttribute('position') as BufferAttribute
      const arr = posAttr.array as Float32Array
      const count = Math.min(points.length, MAX_TRAJECTORY_POINTS)
      for (let i = 0; i < count; i++) {
        arr[i * 3] = points[i][0]
        arr[i * 3 + 1] = points[i][1]
        arr[i * 3 + 2] = points[i][2]
      }
      posAttr.needsUpdate = true
      line.geometry.setDrawRange(0, count)
      ;(line.material as LineBasicMaterial).color.set(color)
      ;(line.material as LineBasicMaterial).opacity = opacity
    }

    const clearAimLines = (fromIdx = 0) => {
      for (let i = fromIdx; i < aimingLines.length; i++) aimingLines[i].geometry.setDrawRange(0, 0)
    }

    const setGroundReticle = (visible: boolean, x = 0, y = 0, z = 0, radius = 1) => {
      const mesh = groundReticleRef.current
      if (!mesh) return
      if (!visible) {
        mesh.visible = false
        return
      }
      const groundRSq = radius * radius - y * y
      if (groundRSq > 0.04) {
        const groundR = Math.sqrt(groundRSq)
        mesh.visible = true
        mesh.position.set(x, 0.04, z)
        mesh.scale.set(groundR, groundR, 1)
      } else {
        mesh.visible = false
      }
    }

    const isCatapult = roleId === 'catapult'
    const isMage = roleId === 'mage'
    const isPriest = roleId === 'priest'

    if (isCatapult && isWeaponMode) {
      const origin: CatapultVec3 = { x: next.x, y: next.y + characterHeight * 0.92, z: next.z }
      const launchVel = computeCatapultLaunchVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
      const arcPoints = sampleCatapultTrajectory(origin, launchVel, collider, MAX_TRAJECTORY_POINTS - 1)
      writeAimLine(0, arcPoints, '#f59e0b', 0.8)
      clearAimLines(1)
      const count = Math.min(arcPoints.length, MAX_TRAJECTORY_POINTS)
      if (count > 0) {
        const last = arcPoints[count - 1]
        updateBlastReticleUniforms(true, last[0], last[1], last[2], CATAPULT_BLAST_RADIUS, '#ffad1f')
        setGroundReticle(true, last[0], last[1], last[2], CATAPULT_BLAST_RADIUS)
      } else {
        updateBlastReticleUniforms(false)
        setGroundReticle(false)
      }
    } else if (roleId === 'archer' && isWeaponMode) {
      const origin: CatapultVec3 = { x: next.x, y: next.y + characterHeight * 0.78, z: next.z }
      if (choice === 'pierce') {
        const reach = techniques.pierce[2]
        const end: [number, number, number] = [
          origin.x + Math.sin(lookYaw) * reach,
          origin.y,
          origin.z + Math.cos(lookYaw) * reach,
        ]
        writeAimLine(0, [[origin.x, origin.y, origin.z], end], '#fb923c', 0.88)
        clearAimLines(1)
        updateBlastReticleUniforms(false)
        setGroundReticle(false)
      } else {
        const arrowVel = computeArcherArrowVelocity({ x: forwardVec.x, y: forwardVec.y, z: forwardVec.z })
        const velocities = arrowSpread(arrowVel, choice)
        const color = choice === 'volley' ? '#fde047' : '#fbbf24'
        let centerEnd: [number, number, number] | undefined
        velocities.forEach((vel, idx) => {
          const arcPoints = sampleCatapultTrajectory(origin, vel, collider, MAX_TRAJECTORY_POINTS - 1, 0.06, ARCHER_GRAVITY)
          const clipped = clipTrajectoryToHostileActor(arcPoints, activeEntity, worldEntities, diplomacy, hiddenIds, elapsed)
          writeAimLine(idx, clipped, color, idx === 0 ? 0.78 : 0.62)
          if (idx === 0 && clipped.length > 0) centerEnd = clipped[clipped.length - 1]
        })
        clearAimLines(velocities.length)
        const impactRadius = 1.15
        if (centerEnd) {
          updateBlastReticleUniforms(true, centerEnd[0], centerEnd[1], centerEnd[2], impactRadius, color)
          setGroundReticle(true, centerEnd[0], centerEnd[1], centerEnd[2], impactRadius)
        } else {
          updateBlastReticleUniforms(false)
          setGroundReticle(false)
        }
      }
    } else if (isMage && isWeaponMode && choice !== 'frost') {
      const range = definition?.combat.attackRangeStuds ?? 12
      raycaster.setFromCamera(CENTER_NDC, camera)
      const hit = raycaster.intersectObjects(scene.children, true).find(
        (h) => h.distance <= range && !shouldIgnoreRaycastObject(h.object),
      )
      const tip = new Vector3(0.32, -0.22, -0.58).applyQuaternion(camera.quaternion).add(camera.position)
      const end = hit ? hit.point : raycaster.ray.at(range, new Vector3())
      const isBolt = choice === 'bolt'
      writeAimLine(0, [[tip.x, tip.y, tip.z], [end.x, end.y, end.z]], isBolt ? '#c084fc' : '#93c5fd', isBolt ? 0.85 : 0.55)
      clearAimLines(1)
      updateBlastReticleUniforms(isBolt, end.x, Math.max(0.05, end.y), end.z, 1.4, '#c084fc')
      setGroundReticle(false)
    } else if (isWeaponMode && isTechnique(choice)) {
      clearAimLines(0)
      const circle = ['frost', 'quake', 'cleanse', 'wall', 'barrier', 'defend'].includes(choice)
      updateBlastReticleUniforms(circle, syncedNext.x, syncedNext.y, syncedNext.z, techniques[choice][2], friendly(choice) ? '#86efac' : '#7dd3fc')
      setGroundReticle(false)
    } else if (isPriest && isWeaponMode && (choice === 'blessing' || choice === 'mercy')) {
      clearAimLines(0)
      const { x, y, z } = syncedNext
      updateBlastReticleUniforms(true, x, y, z, choice === 'mercy' ? spells.mercy.range : blessing.radius, '#fef08a')
      setGroundReticle(false)
    } else if (isPriest && isWeaponMode) {
      clearAimLines(0)
      raycaster.setFromCamera(CENTER_NDC, camera)
      const priestHit = raycaster.intersectObjects(scene.children, true).find(
        (hit) => hit.distance <= priestCast.range && !shouldIgnoreRaycastObject(hit.object),
      )
      let target: CatapultVec3
      if (priestHit) {
        target = { x: priestHit.point.x, y: Math.max(0, priestHit.point.y), z: priestHit.point.z }
      } else if (raycaster.ray.intersectPlane(GROUND_PLANE, tempGroundPoint)) {
        const dx = tempGroundPoint.x - syncedNext.x
        const dz = tempGroundPoint.z - syncedNext.z
        const dist = Math.hypot(dx, dz)
        if (dist <= priestCast.range) {
          target = { x: tempGroundPoint.x, y: 0, z: tempGroundPoint.z }
        } else {
          const inv = priestCast.range / Math.max(1e-4, dist)
          target = { x: syncedNext.x + dx * inv, y: 0, z: syncedNext.z + dz * inv }
        }
      } else {
        const horizLen = Math.hypot(forwardVec.x, forwardVec.z)
        const fx = horizLen > 1e-6 ? forwardVec.x / horizLen : Math.sin(syncedNext.rotationRadians)
        const fz = horizLen > 1e-6 ? forwardVec.z / horizLen : Math.cos(syncedNext.rotationRadians)
        target = {
          x: syncedNext.x + fx * priestCast.range,
          y: Math.max(0, syncedNext.y),
          z: syncedNext.z + fz * priestCast.range,
        }
      }
      priestTargetRef.current = target
      updateBlastReticleUniforms(true, target.x, target.y, target.z, priestCast.radius, priestCast.reticle[choice === 'revive' || choice === 'heal' ? choice : 'weapon'])
      setGroundReticle(true, target.x, target.y, target.z, priestCast.radius)
    } else {
      clearAimLines(0)
      updateBlastReticleUniforms(false)
      setGroundReticle(false)
    }
  }

  return {
    aimingLines,
    areaRef,
    groundReticleRef,
    priestTargetRef,
    updateAimPreview,
  }
}
