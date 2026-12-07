import { useEffect, useLayoutEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import {
  CanvasTexture, CircleGeometry, Color, DynamicDrawUsage,
  InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial, Object3D, SRGBColorSpace, type Group,
} from 'three'
import { firstPersonHudStore } from '../../stores/firstPersonHudStore'

const MAX_SCORCH_MARKS = 48
const MIN_MARK_SPACING_SQ = 2.1 * 2.1

let cachedScorchTexture: CanvasTexture | undefined

const getScorchTexture = () => {
  if (cachedScorchTexture || typeof document === 'undefined') return cachedScorchTexture
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined

  // Smooth, painterly soft soot smudge with zero dots or speckles.
  const baseGrad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60)
  baseGrad.addColorStop(0, 'rgba(34, 29, 25, 0.44)')
  baseGrad.addColorStop(0.38, 'rgba(46, 40, 34, 0.30)')
  baseGrad.addColorStop(0.72, 'rgba(64, 56, 48, 0.11)')
  baseGrad.addColorStop(1, 'rgba(64, 56, 48, 0)')
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, 128, 128)

  // Soft overlapping smoky lobes for an organic, non-geometric edge.
  for (const [ox, oy, rx, ry, alpha] of [
    [-12, -8, 34, 28, 0.16],
    [14, -6, 30, 32, 0.14],
    [-8, 13, 32, 26, 0.14],
    [10, 11, 28, 30, 0.12],
  ] as const) {
    const g = ctx.createRadialGradient(64 + ox, 64 + oy, 2, 64 + ox, 64 + oy, Math.max(rx, ry))
    g.addColorStop(0, `rgba(28, 24, 20, ${alpha})`)
    g.addColorStop(1, 'rgba(28, 24, 20, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(64 + ox, 64 + oy, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  cachedScorchTexture = tex
  return tex
}

/**
 * Single-DrawCall persistent ground scorch/ash smudge batch for catapult
 * impacts and wall collapses. Deduplicates overlapping marks and clears on reset.
 */
export const GroundScorchBatch = () => {
  const root = useRef<Group>(null)
  const meshRef = useRef<InstancedMesh>()
  const countRef = useRef(0)
  const cursorRef = useRef(0)
  const positionsRef = useRef<Array<{ x: number; z: number }>>([])
  const dummyRef = useRef(new Object3D())
  const colorRef = useRef(new Color())
  const invalidate = useThree((state) => state.invalidate)

  useLayoutEffect(() => {
    const group = root.current
    const texture = getScorchTexture()
    if (!group || !texture) return
    const geometry = new CircleGeometry(1, 24)
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const mesh = new InstancedMesh(geometry, material, MAX_SCORCH_MARKS)
    mesh.name = 'battle-ground-scorch-batch'
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX_SCORCH_MARKS * 3), 3).setUsage(DynamicDrawUsage)
    mesh.count = 0
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    group.add(mesh)
    meshRef.current = mesh
    return () => {
      mesh.removeFromParent()
      mesh.dispose()
      geometry.dispose()
      material.dispose()
      meshRef.current = undefined
    }
  }, [])

  useEffect(() => {
    const addMark = (x: number, z: number, radius: number, tint: string) => {
      const mesh = meshRef.current
      if (!mesh) return
      // Skip if a scorch mark already covers this spot to keep the ground clean.
      for (const pos of positionsRef.current) {
        const dx = pos.x - x
        const dz = pos.z - z
        if (dx * dx + dz * dz < MIN_MARK_SPACING_SQ) return
      }
      const idx = cursorRef.current
      cursorRef.current = (cursorRef.current + 1) % MAX_SCORCH_MARKS
      countRef.current = Math.min(MAX_SCORCH_MARKS, countRef.current + 1)
      positionsRef.current[idx] = { x, z }
      const dummy = dummyRef.current
      dummy.position.set(x, 0.025 + (idx % 4) * 0.002, z)
      dummy.rotation.set(-Math.PI / 2, 0, (idx * 2.39996) % (Math.PI * 2))
      dummy.scale.set(radius, radius * (0.9 + (idx % 3) * 0.06), 1)
      dummy.updateMatrix()
      mesh.setMatrixAt(idx, dummy.matrix)
      mesh.setColorAt(idx, colorRef.current.set(tint))
      mesh.count = countRef.current
      mesh.visible = true
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      invalidate()
    }

    const unsubDebris = firstPersonHudStore.subscribeDebrisBurst((cue) => {
      if (cue.masonry) {
        const r = Math.min(4.2, 2.0 + Math.sqrt(cue.destroyedIds.size) * 0.36)
        addMark(cue.impact.x, cue.impact.z, r, '#ffffff')
      } else if (cue.collapse && cue.destroyedIds.size >= 4) {
        const r = Math.min(3.8, 1.7 + Math.sqrt(cue.destroyedIds.size) * 0.32)
        addMark(cue.impact.x, cue.impact.z, r, '#d6cfc7')
      }
    })
    const unsubReset = firstPersonHudStore.subscribeScorchReset(() => {
      const mesh = meshRef.current
      countRef.current = 0
      cursorRef.current = 0
      positionsRef.current = []
      if (mesh) {
        mesh.count = 0
        mesh.visible = false
        invalidate()
      }
    })
    return () => {
      unsubDebris()
      unsubReset()
    }
  }, [invalidate])

  return <group ref={root} userData={{ ignoreFirstPersonRaycast: true }} />
}
