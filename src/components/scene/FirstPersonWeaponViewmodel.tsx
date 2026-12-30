import { impactPulse } from '../../lib/worldMotion'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Mesh, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { skillKey, type SkillChoice } from '../../lib/firstPersonSkills'
import { createWorldEntityVisual, loadMinifigureMoulds } from '../../lib/worldEntityVisual'
import { firstPersonHudStore, useFirstPersonHudSelector } from '../../stores/firstPersonHudStore'

const disableRaycastRecursive = (obj: Object3D) => {
  obj.traverse((child) => {
    child.userData.ignoreFirstPersonRaycast = true
    if (child instanceof Mesh) {
      child.raycast = () => null
      child.castShadow = false
      child.receiveShadow = false
    }
  })
}

const cloneEquipment = (entityVisual: Group, name: string, yaw = Math.PI) => {
  const equipment = entityVisual.getObjectByName(name)?.clone(true)
  if (!equipment) return undefined
  equipment.position.set(0, 0, 0)
  equipment.rotation.y = yaw
  disableRaycastRecursive(equipment)
  return equipment
}

function makeLightningBolts(): Group {
  const group = new Group()
  const mat = new LineBasicMaterial({ color: '#e9d5ff', transparent: true, opacity: 0.95 })
  const matCore = new LineBasicMaterial({ color: '#c084fc', transparent: true, opacity: 0.85 })
  const arcs: Array<Array<[number, number, number]>> = [
    [[0, -0.5, 0], [0.22, -0.1, 0.14], [-0.18, 0.25, -0.12], [0.16, 0.62, 0.16], [0, 0.95, 0]],
    [[0.12, -0.4, -0.1], [-0.24, 0.05, 0.18], [0.2, 0.4, -0.18], [-0.1, 0.82, 0.12]],
    [[-0.14, -0.35, 0.12], [0.2, 0.12, -0.2], [-0.22, 0.48, 0.14], [0.08, 0.88, -0.08]],
  ]
  arcs.forEach((pts, idx) => {
    const geom = new BufferGeometry()
    const flat = pts.flatMap(p => p)
    geom.setAttribute('position', new Float32BufferAttribute(flat, 3))
    const line = new Line(geom, idx === 0 ? mat : matCore)
    line.raycast = () => null
    group.add(line)
  })
  return group
}

type IdleStyle = {
  kind: 'none' | 'lightning' | 'frost' | 'arrows3' | 'pierceArrow' | 'halo' | 'wind' | 'aura'
  color: string
  secondary: string
  anchor: [number, number, number]
  shieldGlow?: string
}

function resolveIdleStyle(roleId: string, skill: SkillChoice): IdleStyle {
  if (skill === 'weapon') return { kind: 'none', color: '#ffffff', secondary: '#ffffff', anchor: [0, 0, 0] }
  if (skill === 'bolt') return { kind: 'lightning', color: '#c084fc', secondary: '#fef08a', anchor: [0, 1.85, 0] }
  if (skill === 'frost') return { kind: 'frost', color: '#38bdf8', secondary: '#e0f2fe', anchor: [0, 1.85, 0] }
  if (skill === 'volley') return { kind: 'arrows3', color: '#fbbf24', secondary: '#fef3c7', anchor: [0.15, 0.25, 0] }
  if (skill === 'pierce') return { kind: 'pierceArrow', color: '#fb923c', secondary: '#fde047', anchor: [0.15, 0.25, 0] }
  if (skill === 'wind') return { kind: 'wind', color: '#34d399', secondary: '#a7f3d0', anchor: [0, 1.35, 0] }
  if (skill === 'heal') return { kind: 'halo', color: '#86efac', secondary: '#dcfce7', anchor: [0, 1.85, 0] }
  if (skill === 'revive') return { kind: 'halo', color: '#67e8f9', secondary: '#cffafe', anchor: [0, 1.85, 0] }
  if (skill === 'blessing' || skill === 'mercy') return { kind: 'halo', color: '#fde047', secondary: '#fef9c3', anchor: [0, 1.85, 0] }
  if (skill === 'barrier') return { kind: 'halo', color: '#facc15', secondary: '#ffffff', anchor: [0, 1.85, 0] }
  if (skill === 'cleanse') return { kind: 'halo', color: '#38bdf8', secondary: '#e0f2fe', anchor: [0, 1.85, 0] }
  if (skill === 'bash') return { kind: 'aura', color: '#93c5fd', secondary: '#dbeafe', anchor: [0, 1.1, 0], shieldGlow: '#60a5fa' }
  if (skill === 'wall') return { kind: 'aura', color: '#60a5fa', secondary: '#bfdbfe', anchor: [0, 1.1, 0], shieldGlow: '#93c5fd' }
  if (skill === 'staffSweep' || skill === 'cloud') return { kind: 'aura', color: '#facc15', secondary: '#fef08a', anchor: [0, 1.35, 0] }
  if (skill === 'rakeFan' || skill === 'quake' || skill === 'rush') return { kind: 'aura', color: '#fb923c', secondary: '#ef4444', anchor: [0, 1.25, 0] }
  if (skill === 'riverPierce' || skill === 'defend') return { kind: 'aura', color: '#38bdf8', secondary: '#bae6fd', anchor: [0, 1.35, 0] }
  return { kind: 'aura', color: '#e2e8f0', secondary: '#ffffff', anchor: [0, roleId === 'priest' || roleId === 'mage' ? 1.85 : 1.2, 0] }
}

const FROST_ANGLES = [0, 1, 2, 3, 4, 5].map(i => (i * Math.PI) / 3)
const VOLLEY_ANGLES = [-0.22, 0, 0.22]

export const FirstPersonWeaponViewmodel = ({
  actorId, blockedAt, hitAt, damage = 10, elapsedSeconds = 0, paused = false,
  roleId,
  factionId = 'blue',
  watching = false,
}: {
  actorId?: string
  blockedAt?: number
  hitAt?: number
  damage?: number
  elapsedSeconds?: number
  paused?: boolean
  roleId: string
  factionId?: string
  watching?: boolean
}) => {
  const rootRef = useRef<Group>(null)
  const rightMountRef = useRef<Group>(null)
  const leftMountRef = useRef<Group>(null)
  const fxGroupRef = useRef<Group>(null)
  const fxSpinRef = useRef<Group>(null)
  const shieldFxRef = useRef<Group>(null)
  const prevCamPosRef = useRef<Vector3>()
  const walkPhaseRef = useRef(0)
  const runBlend = useRef(0)
  const strideBlend = useRef(0)
  const hitClock = useRef(elapsedSeconds)
  const fxPhaseRef = useRef(0)
  const swingProgressRef = useRef(1)
  const isBlockingRef = useRef(false)
  const blockBlendRef = useRef(0)
  const [mouldsReady, setMouldsReady] = useState(false)
  const { camera, invalidate } = useThree()

  const equippedSkill = useFirstPersonHudSelector(hud => hud.equippedSkill)
  const skillReadyAt = useFirstPersonHudSelector(hud => hud.skillReadyAt)
  const activeSkill: SkillChoice = watching ? 'weapon' : equippedSkill
  const idleStyle = useMemo(() => resolveIdleStyle(roleId, activeSkill), [roleId, activeSkill])
  const lightningGroup = useMemo(() => makeLightningBolts(), [])

  useEffect(() => () => {
    lightningGroup.traverse((obj) => {
      if (obj instanceof Line) {
        obj.geometry.dispose()
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose())
        else obj.material.dispose()
      }
    })
  }, [lightningGroup])

  useEffect(() => {
    let canceled = false
    void loadMinifigureMoulds().then(() => {
      if (!canceled) {
        setMouldsReady(true)
      }
    }).catch(() => { /* Keep empty if moulds fail to load. */ })
    return () => { canceled = true }
  }, [roleId])

  const { rightVisual, leftVisual } = useMemo(() => {
    if (!mouldsReady) return { rightVisual: undefined, leftVisual: undefined }
    const entityVisual = createWorldEntityVisual(roleId, factionId, false)

    return {
      rightVisual: roleId === 'catapult'
        ? cloneEquipment(entityVisual, 'crew-handle')
        : cloneEquipment(entityVisual, 'weapon', roleId === 'archer' ? Math.PI / 2 : Math.PI),
      leftVisual: cloneEquipment(entityVisual, 'shield'),
    }
  }, [factionId, mouldsReady, roleId])

  useEffect(() => {
    // Spectators only inherit the actor’s equipment and locomotion bob.
    if (watching) return
    const onSwing = () => {
      swingProgressRef.current = 0
      invalidate()
    }
    const onBlock = (event: Event) => {
      isBlockingRef.current = Boolean((event as CustomEvent<{ blocking?: boolean }>).detail?.blocking)
      invalidate()
    }
    window.addEventListener('brick-flow-fp-hand-action', onSwing)
    window.addEventListener('brick-flow-fp-shield-block', onBlock)
    return () => {
      window.removeEventListener('brick-flow-fp-hand-action', onSwing)
      window.removeEventListener('brick-flow-fp-shield-block', onBlock)
    }
  }, [invalidate, watching])

  useEffect(() => {
    invalidate()
  }, [activeSkill, invalidate])

  const syncPose = useCallback((deltaSeconds: number) => {
    const root = rootRef.current
    const rightMount = rightMountRef.current
    if (!root || !rightMount) return

    root.position.copy(camera.position)
    root.quaternion.copy(camera.quaternion)

    const dt = Math.min(deltaSeconds, 0.05)
    let moveSpeed = 0
    if (prevCamPosRef.current) {
      const dx = camera.position.x - prevCamPosRef.current.x
      const dz = camera.position.z - prevCamPosRef.current.z
      moveSpeed = Math.hypot(dx, dz) / Math.max(dt, 1e-4)
      if (dt > 0) prevCamPosRef.current.copy(camera.position)
    } else {
      prevCamPosRef.current = camera.position.clone()
    }

    if (moveSpeed > 0.35) {
      walkPhaseRef.current += dt * Math.min(15, moveSpeed * 1.65)
    }
    const sprinting = !watching && firstPersonHudStore.getState().stamina?.running
    runBlend.current += (Number(!!sprinting) - runBlend.current) * (1 - Math.exp(-12 * dt))
    strideBlend.current += (Math.min(1, moveSpeed / 6) - strideBlend.current) * (1 - Math.exp(-16 * dt))
    const bobAmp = strideBlend.current * (.011 + .008 * runBlend.current)
    // React on the mounts only. Keep the camera, crosshair and aim ray fixed.
    hitClock.current = Math.max(elapsedSeconds, Math.min(elapsedSeconds + .1, hitClock.current + (paused ? 0 : dt)))
    const blocked = hitAt !== undefined && blockedAt === hitAt
    const pulse = impactPulse(hitClock.current - (hitAt ?? -Infinity), damage, blocked)
    const kick = blocked ? 0 : pulse * Math.min(1.5, Math.max(.5, damage / 14))
    const bobX = Math.cos(walkPhaseRef.current) * bobAmp
    const bobY = Math.abs(Math.sin(walkPhaseRef.current)) * bobAmp

    let swingArc = 0
    if (swingProgressRef.current < 1) {
      const heavy = roleId === 'rake-warrior' || roleId === 'bull-demon-king' || roleId === 'heavy-knight'
      swingProgressRef.current = Math.min(1, swingProgressRef.current + dt * (heavy ? 3.2 : 4.8))
      const progress = swingProgressRef.current
      // Heavy swings reach contact promptly, then take longer to settle.
      swingArc = heavy ? Math.sin(Math.PI * (progress < .32 ? progress / .64 : .5 + (progress - .32) / 1.36))
        : Math.sin(progress * Math.PI)
      invalidate()
    }

    // Camera-relative offsets keep equipment in the lower corners as the viewport changes.
    const viewHalfHeight = camera instanceof PerspectiveCamera ? Math.tan(camera.fov * Math.PI / 360) : 0.7
    const viewHalfWidth = viewHalfHeight * (camera instanceof PerspectiveCamera ? camera.aspect : 1)
    const sideOffset = (depth: number) => -depth * Math.max(0, Math.min(viewHalfWidth * 0.82, viewHalfWidth - 0.16))
    const bottomOffset = (depth: number, fraction: number) => depth * viewHalfHeight * fraction - bobY

    if (roleId === 'archer') {
      const depth = -0.76 + swingArc * 0.075
      rightMount.position.set(
        sideOffset(depth) + bobX + swingArc * 0.015,
        bottomOffset(depth, 0.76) + swingArc * 0.05,
        depth,
      )
      rightMount.rotation.set(0.08 + swingArc * 0.16, -0.18, 0.08 - swingArc * 0.06)
    } else if (roleId === 'priest' || roleId === 'mage') {
      const depth = -0.78 - swingArc * 0.04
      rightMount.position.set(
        sideOffset(depth) + bobX - swingArc * 0.025,
        bottomOffset(depth, 0.74) + swingArc * 0.1,
        depth,
      )
      rightMount.rotation.set(-0.18 - swingArc * 0.35, -0.2, 0.14)
    } else if (roleId === 'catapult') {
      const depth = -0.82 + swingArc * 0.05
      rightMount.position.set(
        sideOffset(depth) + bobX,
        bottomOffset(depth, 0.91) + swingArc * 0.08,
        depth,
      )
      rightMount.rotation.set(0.12 - swingArc * 0.65, -0.05, 0.015)
    } else {
      const depth = -0.76 - swingArc * 0.07
      rightMount.position.set(
        sideOffset(depth) + bobX - swingArc * 0.18,
        bottomOffset(depth, 0.91) + swingArc * 0.14,
        depth,
      )
      rightMount.rotation.set(-0.28 - swingArc * 0.72, -0.38 + swingArc * 0.95, 0.2 + swingArc * 0.55)
    }

    rightMount.position.y -= .035 * kick + .024 * runBlend.current
    rightMount.rotation.x += .16 * kick + .09 * runBlend.current
    const leftMount = leftMountRef.current
    if (leftMount) {
      const targetBlock = isBlockingRef.current ? 1 : 0
      if (Math.abs(blockBlendRef.current - targetBlock) > 0.002) {
        blockBlendRef.current += (targetBlock - blockBlendRef.current) * Math.min(1, dt * 14)
        invalidate()
      }
      const b = blockBlendRef.current
      const recoil = blocked ? pulse : 0
      const depth = -0.8 + b * 0.08 + swingArc * 0.02 + .065 * recoil
      leftMount.position.set(
        -sideOffset(depth) + b * 0.09 - bobX * (0.8 - b * 0.5) + swingArc * 0.03 * (1 - b),
        bottomOffset(depth, 0.87) + b * 0.18 + swingArc * 0.015 * (1 - b),
        depth,
      )
      leftMount.rotation.set(
        0.08 - b * 0.06 + .2 * recoil,
        0.65 - b * 0.48 - swingArc * 0.12 * (1 - b),
        -0.06 + b * 0.04,
      )
    }

    // Animate per-skill idle attachment (dimmed while on cooldown)
    if (idleStyle.kind !== 'none' && fxGroupRef.current) {
      const nowSec = performance.now() / 1000
      const onCooldown = Boolean(actorId && (skillReadyAt[skillKey(actorId, activeSkill)] ?? 0) > nowSec)
      fxPhaseRef.current += dt * (idleStyle.kind === 'lightning' ? 11 : idleStyle.kind === 'wind' ? 8 : 3.2)
      const pulse = onCooldown ? 0.55 : 0.92 + Math.sin(fxPhaseRef.current * 1.4) * 0.1
      fxGroupRef.current.scale.setScalar(pulse)
      if (fxSpinRef.current) {
        if (idleStyle.kind === 'lightning') {
          fxSpinRef.current.rotation.y = Math.floor(fxPhaseRef.current) * 1.37
          fxSpinRef.current.rotation.z = Math.sin(fxPhaseRef.current * 2.1) * 0.25
        } else if (idleStyle.kind === 'frost' || idleStyle.kind === 'wind' || idleStyle.kind === 'halo' || idleStyle.kind === 'aura') {
          fxSpinRef.current.rotation.y = fxPhaseRef.current * 0.7
        } else if (idleStyle.kind === 'pierceArrow') {
          fxSpinRef.current.rotation.z = fxPhaseRef.current * 1.4
        }
      }
      if (shieldFxRef.current) {
        shieldFxRef.current.scale.setScalar(onCooldown ? 0.6 : 0.96 + Math.sin(fxPhaseRef.current * 1.6) * 0.07)
      }
    }
  }, [activeSkill, actorId, camera, idleStyle.kind, invalidate, roleId, skillReadyAt, watching, blockedAt, hitAt, damage, elapsedSeconds, paused])

  // On a paused, demand-rendered scene the loader can finish after the
  // last frame. Position the new mounts before publishing the next frame.
  useLayoutEffect(() => {
    if (!rightVisual) return
    syncPose(0)
    invalidate()
  }, [rightVisual, syncPose, invalidate])
  useFrame((_, deltaSeconds) => syncPose(deltaSeconds))

  if (!rightVisual) return null
  const scale = roleId === 'catapult' ? 0.24 : roleId === 'priest' || roleId === 'mage' ? 0.135 : 0.155

  return (
    <group ref={rootRef} name="first-person-weapon" renderOrder={42} userData={{ ignoreFirstPersonRaycast: true }}>
      <group ref={rightMountRef} position={[0.25, -0.14, -0.58]} scale={[scale, scale, scale]}>
        <primitive object={rightVisual} dispose={null} />
        {idleStyle.kind !== 'none' && (
          <group
            ref={fxGroupRef}
            name="skill-idle-fx"
            position={idleStyle.anchor}
            userData={{ skill: activeSkill, kind: idleStyle.kind, ignoreFirstPersonRaycast: true }}
          >
            {idleStyle.kind === 'lightning' && (
              <group ref={fxSpinRef}>
                <primitive object={lightningGroup} dispose={null} />
                <mesh raycast={() => null}>
                  <octahedronGeometry args={[0.24, 0]} />
                  <meshBasicMaterial color={idleStyle.secondary} transparent opacity={0.85} depthWrite={false} />
                </mesh>
              </group>
            )}
            {idleStyle.kind === 'frost' && (
              <group ref={fxSpinRef}>
                <mesh raycast={() => null}>
                  <icosahedronGeometry args={[0.22, 0]} />
                  <meshBasicMaterial color={idleStyle.color} transparent opacity={0.78} depthWrite={false} />
                </mesh>
                {FROST_ANGLES.map((angle, i) => (
                  <mesh key={i} position={[Math.cos(angle) * 0.5, 0.06 * (i % 2 === 0 ? 1 : -1), Math.sin(angle) * 0.5]} raycast={() => null}>
                    <octahedronGeometry args={[0.11, 0]} />
                    <meshBasicMaterial color={idleStyle.secondary} transparent opacity={0.88} depthWrite={false} />
                  </mesh>
                ))}
              </group>
            )}
            {idleStyle.kind === 'arrows3' && (
              <group rotation={[0, -Math.PI / 2, 0]}>
                {VOLLEY_ANGLES.map((spread, i) => (
                  <group key={i} rotation={[0, spread, 0]} position={[0, (i - 1) * 0.07, 0]}>
                    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.35]} raycast={() => null}>
                      <cylinderGeometry args={[0.032, 0.032, 1.5, 6]} />
                      <meshBasicMaterial color="#92400e" />
                    </mesh>
                    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 1.18]} raycast={() => null}>
                      <coneGeometry args={[0.095, 0.28, 6]} />
                      <meshBasicMaterial color={idleStyle.color} />
                    </mesh>
                    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.35]} raycast={() => null}>
                      <coneGeometry args={[0.08, 0.22, 4]} />
                      <meshBasicMaterial color={idleStyle.secondary} />
                    </mesh>
                  </group>
                ))}
              </group>
            )}
            {idleStyle.kind === 'pierceArrow' && (
              <group rotation={[0, -Math.PI / 2, 0]}>
                <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.42]} raycast={() => null}>
                  <cylinderGeometry args={[0.045, 0.045, 1.85, 8]} />
                  <meshBasicMaterial color={idleStyle.color} />
                </mesh>
                <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 1.42]} raycast={() => null}>
                  <coneGeometry args={[0.13, 0.36, 6]} />
                  <meshBasicMaterial color={idleStyle.secondary} />
                </mesh>
                <group ref={fxSpinRef} position={[0, 0, 0.72]}>
                  <mesh raycast={() => null}>
                    <torusGeometry args={[0.24, 0.035, 6, 16]} />
                    <meshBasicMaterial color={idleStyle.color} transparent opacity={0.85} depthWrite={false} />
                  </mesh>
                </group>
              </group>
            )}
            {idleStyle.kind === 'halo' && (
              <group ref={fxSpinRef}>
                <mesh raycast={() => null}>
                  <sphereGeometry args={[0.22, 12, 10]} />
                  <meshBasicMaterial color={idleStyle.color} transparent opacity={0.76} depthWrite={false} />
                </mesh>
                <mesh rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
                  <torusGeometry args={[0.46, 0.045, 8, 24]} />
                  <meshBasicMaterial color={idleStyle.secondary} transparent opacity={0.88} depthWrite={false} />
                </mesh>
                <mesh rotation={[Math.PI / 3, 0, Math.PI / 4]} raycast={() => null}>
                  <torusGeometry args={[0.38, 0.03, 6, 20]} />
                  <meshBasicMaterial color={idleStyle.color} transparent opacity={0.65} depthWrite={false} />
                </mesh>
              </group>
            )}
            {idleStyle.kind === 'wind' && (
              <group ref={fxSpinRef}>
                <mesh rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
                  <torusGeometry args={[0.48, 0.05, 8, 24]} />
                  <meshBasicMaterial color={idleStyle.color} transparent opacity={0.82} depthWrite={false} />
                </mesh>
                <mesh rotation={[Math.PI / 2.6, 0.4, 0]} position={[0, 0.16, 0]} raycast={() => null}>
                  <torusGeometry args={[0.34, 0.04, 6, 20]} />
                  <meshBasicMaterial color={idleStyle.secondary} transparent opacity={0.75} depthWrite={false} />
                </mesh>
              </group>
            )}
            {idleStyle.kind === 'aura' && (
              <group ref={fxSpinRef}>
                <mesh rotation={[Math.PI / 2, 0, 0]} raycast={() => null}>
                  <torusGeometry args={[0.38, 0.045, 8, 22]} />
                  <meshBasicMaterial color={idleStyle.color} transparent opacity={0.84} depthWrite={false} />
                </mesh>
                <mesh raycast={() => null}>
                  <octahedronGeometry args={[0.17, 0]} />
                  <meshBasicMaterial color={idleStyle.secondary} transparent opacity={0.78} depthWrite={false} />
                </mesh>
              </group>
            )}
          </group>
        )}
      </group>
      {leftVisual && (
        <group ref={leftMountRef} position={[-0.29, -0.16, -0.62]} scale={[scale, scale, scale]}>
          <primitive object={leftVisual} dispose={null} />
          {idleStyle.shieldGlow && (
            <group ref={shieldFxRef} position={[0, 0.1, 0.25]} userData={{ ignoreFirstPersonRaycast: true }}>
              <mesh raycast={() => null}>
                <torusGeometry args={[0.72, 0.055, 8, 24]} />
                <meshBasicMaterial color={idleStyle.shieldGlow} transparent opacity={0.82} depthWrite={false} />
              </mesh>
            </group>
          )}
        </group>
      )}
    </group>
  )
}
