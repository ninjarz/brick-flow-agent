import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { AdditiveBlending, DoubleSide, PlaneGeometry, ShaderMaterial, type Mesh } from 'three'
import { getBrickBounds } from '../../lib/planUtils'
import type { PlacedBrick } from '../../types/bricks'

const PULSE_DURATION_SECONDS = 0.42

const pulseVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const pulseFragment = `
  uniform float uProgress;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float radius = mix(0.28, 0.96, 1.0 - pow(1.0 - uProgress, 2.2));
    float ring = exp(-pow((d - radius) * 11.0, 2.0));
    float sparkle = 0.78 + 0.22 * sin(atan(p.y, p.x) * 8.0 + uProgress * 6.0);
    float fade = smoothstep(0.0, 0.12, uProgress) * pow(1.0 - uProgress, 1.6);
    float alpha = ring * sparkle * fade * 0.65;
    if (alpha < 0.005) discard;
    vec3 col = mix(vec3(1.0, 0.95, 0.78), vec3(0.96, 0.86, 0.64), uProgress);
    gl_FragColor = vec4(col, alpha);
  }
`

/**
 * Tactile 0.42s landing dust/shimmer ring when the user places a single new brick in the editor.
 * Completely dormant (0 GPU frames) during bulk scene loads or idle viewing.
 */
export const BrickPlacePulse = memo(function BrickPlacePulse({ bricks }: { bricks: readonly PlacedBrick[] }) {
  const invalidate = useThree(state => state.invalidate)
  const prevIdsRef = useRef<Set<string> | null>(null)
  const pulseRef = useRef<{ x: number; y: number; z: number; size: number; startedAt: number } | null>(null)
  const meshRef = useRef<Mesh>(null)

  const geometry = useMemo(() => {
    const g = new PlaneGeometry(1, 1)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const material = useMemo(() => new ShaderMaterial({
    vertexShader: pulseVertex,
    fragmentShader: pulseFragment,
    uniforms: { uProgress: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
  }), [])

  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])

  useEffect(() => {
    const prev = prevIdsRef.current
    const next = new Set(bricks.map(b => b.id))
    prevIdsRef.current = next
    if (!prev || bricks.length <= prev.size || bricks.length - prev.size > 4) return
    // Find the newest added brick (small delta = interactive placement, not full-scene load).
    for (let i = bricks.length - 1; i >= 0; i -= 1) {
      const b = bricks[i]
      if (prev.has(b.id)) continue
      const bounds = getBrickBounds(b)
      if (!bounds) break
      const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ)
      pulseRef.current = {
        x: (bounds.minX + bounds.maxX) * 0.5,
        y: bounds.minY + 0.06,
        z: (bounds.minZ + bounds.maxZ) * 0.5,
        size: Math.max(2.4, span * 2.1),
        startedAt: performance.now() * 0.001,
      }
      invalidate()
      break
    }
  }, [bricks, invalidate])

  useFrame(() => {
    const mesh = meshRef.current
    const pulse = pulseRef.current
    if (!mesh) return
    if (!pulse) {
      mesh.visible = false
      return
    }
    const elapsed = performance.now() * 0.001 - pulse.startedAt
    if (elapsed >= PULSE_DURATION_SECONDS) {
      pulseRef.current = null
      mesh.visible = false
      return
    }
    mesh.visible = true
    mesh.position.set(pulse.x, pulse.y, pulse.z)
    mesh.scale.set(pulse.size, 1, pulse.size)
    material.uniforms.uProgress.value = Math.max(0, elapsed / PULSE_DURATION_SECONDS)
    if (typeof document === 'undefined' || !document.hidden) invalidate()
  })

  return <mesh ref={meshRef} geometry={geometry} material={material} visible={false} renderOrder={7} raycast={() => null} />
})
