import { useEffect, useMemo } from 'react'
import { Color, DoubleSide, Quaternion, ShaderMaterial, Vector3 } from 'three'
import { brickById } from '../../data/basicBricks'
import type { ActiveBoulder, DebrisFragment } from '../../lib/catapultBallistics'
import { createLoadedLDrawBodyGeometry } from '../../lib/ldrawVisualGeometry'

const SUBLIMATION_VERTEX_SHADER = /* glsl */ `
  uniform float uSublimation;
  uniform float uHalfHeight;
  varying vec3 vNormalDir;
  varying float vNormY;

  void main() {
    vNormalDir = normalize(normalMatrix * normal);
    float halfH = max(uHalfHeight, 0.15);
    vNormY = clamp(position.y / (halfH * 2.0) + 0.5, 0.0, 1.0);
    vec3 displaced = position;
    // Gently stretch and puff upward as the brick sublimates into grainy mist
    displaced.y += uSublimation * 0.28 * halfH * 2.0 * vNormY;
    displaced.xz *= 1.0 + uSublimation * 0.12;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`

const SUBLIMATION_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uSublimation;
  uniform float uSeed;
  varying vec3 vNormalDir;
  varying float vNormY;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  void main() {
    // Crisp screen-space + object-space grainy stipple noise ("颗粒感雾化")
    vec2 grainCoord = floor(gl_FragCoord.xy * 0.5) + vec2(uSeed * 17.3, floor(uSublimation * 24.0) * 11.7);
    float screenGrain = hash21(grainCoord);
    float fineGrain = hash21(gl_FragCoord.xy + vec2(uSeed * 31.1, uSublimation * 13.0));
    float grain = mix(screenGrain, fineGrain, 0.45);

    // Dissolve progressively from bottom to top with grainy mist edges
    float threshold = clamp(uSublimation * 1.28 - vNormY * 0.24, 0.0, 1.05);
    if (grain < threshold) discard;

    // Soft directional + hemisphere brick shading
    vec3 lightDir = normalize(vec3(0.45, 0.85, 0.55));
    float ndl = max(dot(normalize(vNormalDir), lightDir), 0.0);
    vec3 lit = uColor * (0.48 + ndl * 0.58);

    // Bright misty sublimation fringe near the grainy erosion edge
    float edgeBand = 1.0 - smoothstep(0.0, 0.24, grain - threshold);
    vec3 mistColor = mix(lit, vec3(0.92, 0.96, 1.0), clamp(uSublimation * 0.45 + edgeBand * 0.62, 0.0, 0.92));
    float alpha = clamp((1.0 - uSublimation * 0.72) * (1.0 - edgeBand * 0.25), 0.12, 1.0);
    gl_FragColor = vec4(mistColor, alpha);
  }
`

const SUBLIMATION_MOTE_OFFSETS: [number, number, number][] = [
  [0.34, 0.2, 0.26],
  [-0.32, 0.35, 0.22],
  [0.18, 0.48, -0.34],
  [-0.26, 0.15, -0.28],
  [0.04, 0.62, 0.06],
]

const SublimatingShaderMesh = ({
  fragment,
  ldrawGeometry,
  meshScale,
  progress,
}: {
  fragment: DebrisFragment
  ldrawGeometry?: ReturnType<typeof createLoadedLDrawBodyGeometry>
  meshScale: [number, number, number]
  progress: number
}) => {
  const halfHeight = useMemo(() => {
    if (!ldrawGeometry) return 0.5
    if (!ldrawGeometry.boundingBox) ldrawGeometry.computeBoundingBox()
    const box = ldrawGeometry.boundingBox
    return box ? Math.max(0.15, (box.max.y - box.min.y) * 0.5) : 0.5
  }, [ldrawGeometry])

  const material = useMemo(
    () => new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(fragment.color) },
        uSublimation: { value: progress },
        uHalfHeight: { value: halfHeight },
        uSeed: { value: (fragment.id * 0.6180339) % 10 },
      },
      vertexShader: SUBLIMATION_VERTEX_SHADER,
      fragmentShader: SUBLIMATION_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fragment.id],
  )

  useEffect(() => () => material.dispose(), [material])
  material.uniforms.uSublimation.value = progress
  material.uniforms.uHalfHeight.value = halfHeight

  return (
    <mesh
      rotation={[fragment.rx, fragment.ry, fragment.rz]}
      scale={meshScale}
      geometry={ldrawGeometry}
      material={material}
      raycast={() => null}
    >
      {!ldrawGeometry && <boxGeometry args={[1, 1, 1]} />}
    </mesh>
  )
}

const SublimatingDebrisPiece = ({ fragment }: { fragment: DebrisFragment }) => {
  const progress = Math.max(0, Math.min(1, fragment.sublimationProgress ?? 0))
  const ldrawGeometry = useMemo(() => {
    if (!fragment.brickId) return undefined
    const definition = brickById.get(fragment.brickId)
    if (!definition || definition.pack !== 'lego') return undefined
    return createLoadedLDrawBodyGeometry(definition.partNumber, definition.footprint)
  }, [fragment.brickId])

  const meshScale: [number, number, number] = ldrawGeometry ? [1, 1, 1] : [fragment.sx, fragment.sy, fragment.sz]

  if (progress <= 0.001) {
    return (
      <mesh
        position={[fragment.x, fragment.y, fragment.z]}
        rotation={[fragment.rx, fragment.ry, fragment.rz]}
        scale={meshScale}
        geometry={ldrawGeometry}
        raycast={() => null}
      >
        {!ldrawGeometry && <boxGeometry args={[1, 1, 1]} />}
        <meshStandardMaterial color={fragment.color} roughness={0.48} metalness={0.02} />
      </mesh>
    )
  }

  const moteAlpha = Math.sin(progress * Math.PI) * 0.78
  const baseRadius = Math.max(fragment.sx, fragment.sz) * 0.65

  return (
    <group position={[fragment.x, fragment.y, fragment.z]}>
      <SublimatingShaderMesh
        fragment={fragment}
        ldrawGeometry={ldrawGeometry}
        meshScale={meshScale}
        progress={progress}
      />
      {/* Rising grainy mist granules during sublimation */}
      {moteAlpha > 0.03 && SUBLIMATION_MOTE_OFFSETS.map(([ox, oy, oz], idx) => {
        const swirl = progress * 2.2 + idx * 1.3
        const size = (0.11 + (idx % 2) * 0.05) * (1 - progress * 0.55)
        return (
          <mesh
            key={idx}
            position={[
              ox * baseRadius + Math.cos(swirl) * 0.14 * progress,
              oy * 0.6 + progress * (1.15 + idx * 0.22),
              oz * baseRadius + Math.sin(swirl) * 0.14 * progress,
            ]}
            rotation={[swirl, swirl * 0.7, 0]}
            scale={[size, size, size]}
            raycast={() => null}
          >
            <octahedronGeometry args={[1, 0]} />
            <meshBasicMaterial
              color={idx % 2 === 0 ? fragment.color : '#e2e8f0'}
              transparent
              opacity={moteAlpha}
              depthWrite={false}
            />
          </mesh>
        )
      })}
    </group>
  )
}

export type SkillVfxEvent = {
  id: number
  kind: 'blast' | 'cleave' | 'arrow-hit' | 'heal' | 'ping-move' | 'ping-attack'
  x: number
  y: number
  z: number
  yaw: number
  pitch?: number
  radius: number
  age: number
}

const UP_AXIS = new Vector3(0, 1, 0)
const tempDir = new Vector3()
const tempQuat = new Quaternion()

const getArrowQuaternion = (vx: number, vy: number, vz: number): [number, number, number, number] => {
  tempDir.set(vx, vy, vz)
  if (tempDir.lengthSq() < 1e-6) return [0, 0, 0, 1]
  tempDir.normalize()
  tempQuat.setFromUnitVectors(UP_AXIS, tempDir)
  return [tempQuat.x, tempQuat.y, tempQuat.z, tempQuat.w]
}

const SMOKE_DIRECTIONS: [number, number, number][] = [
  [1, 0.55, 0],
  [-1, 0.5, 0.2],
  [0.2, 0.6, 1],
  [-0.2, 0.55, -1],
  [0.75, 0.85, 0.7],
  [-0.75, 0.8, 0.7],
  [0.7, 0.75, -0.75],
  [-0.7, 0.9, -0.7],
]

const SPARK_OFFSETS: [number, number, number][] = [
  [0.9, 0.2, 0.4],
  [-0.85, 0.5, 0.6],
  [0.5, 0.8, -0.8],
  [-0.6, 0.3, -0.75],
  [1.1, 0.65, -0.2],
  [-1.05, 0.75, 0.15],
  [0.15, 0.95, 0.95],
  [-0.2, 0.4, -1.05],
]

export const ThirdPersonSkillVfx = ({
  projectiles,
  effects,
  debris,
}: {
  projectiles: ActiveBoulder[]
  effects: SkillVfxEvent[]
  debris: DebrisFragment[]
}) => {
  const trailSteps = useMemo(() => [0.025, 0.055, 0.09, 0.13], [])

  return (
    <group>
      {/* Projectiles with velocity-aligned arrows and smoky boulder wakes */}
      {projectiles.map((proj) => {
        if (proj.kind === 'arrow') {
          const quat = getArrowQuaternion(proj.vx, proj.vy, proj.vz)
          return (
            <group key={proj.id}>
              <group position={[proj.x, proj.y, proj.z]} quaternion={quat}>
                {/* Wooden arrow shaft */}
                <mesh raycast={() => null}>
                  <cylinderGeometry args={[0.032, 0.032, 1.15, 8]} />
                  <meshStandardMaterial color="#92400e" roughness={0.65} />
                </mesh>
                {/* Metallic arrowhead */}
                <mesh position={[0, 0.64, 0]} raycast={() => null}>
                  <coneGeometry args={[0.085, 0.24, 6]} />
                  <meshStandardMaterial color="#e2e8f0" metalness={0.6} roughness={0.25} />
                </mesh>
                {/* Glowing emerald fletching */}
                <mesh position={[0, -0.46, 0]} raycast={() => null}>
                  <coneGeometry args={[0.12, 0.26, 4]} />
                  <meshBasicMaterial color="#34d399" transparent opacity={0.9} />
                </mesh>
              </group>
              {/* Emerald wind trail behind arrow */}
              {trailSteps.map((dt, idx) => (
                <mesh
                  key={idx}
                  position={[proj.x - proj.vx * dt, proj.y - proj.vy * dt, proj.z - proj.vz * dt]}
                  raycast={() => null}
                >
                  <sphereGeometry args={[0.09 - idx * 0.016, 8, 6]} />
                  <meshBasicMaterial color="#6ee7b7" transparent opacity={0.55 - idx * 0.12} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        // Catapult spinning boulder with fiery/smoky wake
        return (
          <group key={proj.id}>
            <mesh
              position={[proj.x, proj.y, proj.z]}
              rotation={[proj.age * 7, proj.age * 5, proj.age * 3]}
              castShadow
              raycast={() => null}
            >
              <dodecahedronGeometry args={[0.62, 1]} />
              <meshStandardMaterial color="#57534e" roughness={0.9} metalness={0.05} />
            </mesh>
            {trailSteps.map((dt, idx) => (
              <mesh
                key={idx}
                position={[
                  proj.x - proj.vx * dt,
                  proj.y - proj.vy * dt + dt * dt * 12,
                  proj.z - proj.vz * dt,
                ]}
                raycast={() => null}
              >
                <sphereGeometry args={[0.42 - idx * 0.07, 8, 6]} />
                <meshBasicMaterial
                  color={idx === 0 ? '#fb923c' : '#94a3b8'}
                  transparent
                  opacity={0.42 - idx * 0.09}
                  depthWrite={false}
                />
              </mesh>
            ))}
          </group>
        )
      })}

      {/* Multi-layered class skill impact effects */}
      {effects.map((fx) => {
        if (fx.kind === 'cleave') {
          // Knight sweeping crescent sword slash arc tilted along 3D look pitch + flying cyan sparks
          const duration = 0.34
          const t = Math.min(1, fx.age / duration)
          const sweepOffset = -0.95 + t * 1.9
          const alpha = Math.pow(1 - t, 1.3)
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]} rotation={[0, fx.yaw, 0]}>
              <group rotation={[-(fx.pitch ?? 0), 0, 0]}>
                <group rotation={[0, sweepOffset, 0]}>
                  <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
                    <ringGeometry args={[1.05, 2.35, 24, 1, -Math.PI * 0.44, Math.PI * 0.88]} />
                    <meshBasicMaterial color="#38bdf8" transparent opacity={alpha * 0.82} side={DoubleSide} depthWrite={false} />
                  </mesh>
                  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]} raycast={() => null}>
                    <ringGeometry args={[1.55, 2.15, 24, 1, -Math.PI * 0.36, Math.PI * 0.72]} />
                    <meshBasicMaterial color="#f0f9ff" transparent opacity={alpha * 0.95} side={DoubleSide} depthWrite={false} />
                  </mesh>
                </group>
                {SPARK_OFFSETS.slice(0, 6).map(([sx, sy, sz], idx) => (
                  <mesh
                    key={idx}
                    position={[sx * (0.6 + t * 1.7), sy * (0.4 + t * 1.1), Math.abs(sz) * (0.6 + t * 1.7)]}
                    scale={[0.14 * (1 - t), 0.14 * (1 - t), 0.14 * (1 - t)]}
                    raycast={() => null}
                  >
                    <octahedronGeometry args={[1, 0]} />
                    <meshBasicMaterial color="#bae6fd" transparent opacity={alpha} depthWrite={false} />
                  </mesh>
                ))}
              </group>
            </group>
          )
        }

        if (fx.kind === 'heal') {
          // Priest golden light pillar + expanding rune ring + rising light motes
          const duration = 0.85
          const t = Math.min(1, fx.age / duration)
          const fade = Math.sin(Math.min(1, t) * Math.PI)
          const ringScale = 0.5 + t * fx.radius
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
              {/* Vertical translucent golden light pillar */}
              <mesh position={[0, 2.6, 0]} scale={[1.15 - t * 0.35, 1, 1.15 - t * 0.35]} raycast={() => null}>
                <cylinderGeometry args={[1.25, 1.45, 5.2, 20, 1, true]} />
                <meshBasicMaterial color="#fde047" transparent opacity={fade * 0.32} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Expanding ground halo ring */}
              <mesh rotation={[-Math.PI / 2, 0, t * 2]} position={[0, 0.12, 0]} scale={[ringScale, ringScale, 1]} raycast={() => null}>
                <ringGeometry args={[0.78, 1.0, 32]} />
                <meshBasicMaterial color="#facc15" transparent opacity={(1 - t) * 0.88} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Rising golden motes */}
              {SPARK_OFFSETS.map(([sx, sy, sz], idx) => (
                <mesh
                  key={idx}
                  position={[sx * (0.8 + t * 1.2), 0.3 + sy * 1.5 + t * 3.8, sz * (0.8 + t * 1.2)]}
                  scale={[0.15 * (1 - t * 0.5), 0.15 * (1 - t * 0.5), 0.15 * (1 - t * 0.5)]}
                  raycast={() => null}
                >
                  <octahedronGeometry args={[1, 0]} />
                  <meshBasicMaterial color="#fef08a" transparent opacity={(1 - t) * 0.95} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        if (fx.kind === 'arrow-hit') {
          // Crisp emerald impact ring + sparks
          const duration = 0.36
          const t = Math.min(1, fx.age / duration)
          const alpha = 1 - t
          const scale = 0.35 + t * 1.4
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} scale={[scale, scale, 1]} raycast={() => null}>
                <ringGeometry args={[0.6, 0.95, 20]} />
                <meshBasicMaterial color="#34d399" transparent opacity={alpha * 0.85} side={DoubleSide} depthWrite={false} />
              </mesh>
              {SPARK_OFFSETS.slice(0, 5).map(([sx, sy, sz], idx) => (
                <mesh
                  key={idx}
                  position={[sx * t * 1.5, sy * t * 1.4, sz * t * 1.5]}
                  scale={[0.11 * alpha, 0.11 * alpha, 0.11 * alpha]}
                  raycast={() => null}
                >
                  <octahedronGeometry args={[1, 0]} />
                  <meshBasicMaterial color="#a7f3d0" transparent opacity={alpha} depthWrite={false} />
                </mesh>
              ))}
            </group>
          )
        }

        if (fx.kind === 'ping-move' || fx.kind === 'ping-attack') {
          const duration = 3.2
          const t = Math.min(1, fx.age / duration)
          const alpha = t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.12) / 0.88)
          const pulse = 1 + Math.sin(fx.age * 7) * 0.12
          const color = fx.kind === 'ping-attack' ? '#ef4444' : '#38bdf8'
          const accent = fx.kind === 'ping-attack' ? '#fecaca' : '#bae6fd'
          return (
            <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
              {/* Vertical tactical light beam */}
              <mesh position={[0, 4.5, 0]} raycast={() => null}>
                <cylinderGeometry args={[0.14, 0.28, 9, 12, 1, true]} />
                <meshBasicMaterial color={color} transparent opacity={alpha * 0.42} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Pulsing ground ring */}
              <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[pulse, pulse, 1]} raycast={() => null}>
                <ringGeometry args={[0.9, 1.32, 28]} />
                <meshBasicMaterial color={color} transparent opacity={alpha * 0.9} side={DoubleSide} depthWrite={false} />
              </mesh>
              {/* Floating diamond beacon */}
              <mesh position={[0, 3.2 + Math.sin(fx.age * 5) * 0.35, 0]} rotation={[0, fx.age * 2.4, 0]} raycast={() => null}>
                <octahedronGeometry args={[0.45, 0]} />
                <meshBasicMaterial color={accent} transparent opacity={alpha * 0.95} depthWrite={false} />
              </mesh>
            </group>
          )
        }

        // Catapult boulder impact: white-hot core flash + expanding orange shockwave ring + billowing smoke puffs
        const duration = 0.68
        const t = Math.min(1, fx.age / duration)
        const flashAlpha = t < 0.25 ? 1 - t / 0.25 : 0
        const ringScale = 0.6 + t * (fx.radius * 1.35)
        const smokeAlpha = Math.max(0, 1 - t) * 0.52
        return (
          <group key={fx.id} position={[fx.x, fx.y, fx.z]}>
            {flashAlpha > 0.01 && (
              <mesh scale={[0.9 + t * 4.5, 0.9 + t * 4.5, 0.9 + t * 4.5]} raycast={() => null}>
                <icosahedronGeometry args={[0.7, 1]} />
                <meshBasicMaterial color="#fef08a" transparent opacity={flashAlpha * 0.9} depthWrite={false} />
              </mesh>
            )}
            {/* Shockwave torus ring */}
            <mesh rotation={[Math.PI / 2, 0, 0]} scale={[ringScale, ringScale, Math.max(0.2, 1 - t)]} raycast={() => null}>
              <torusGeometry args={[1, 0.11, 8, 28]} />
              <meshBasicMaterial color="#f97316" transparent opacity={(1 - t) * 0.85} depthWrite={false} />
            </mesh>
            {/* Billowing rising smoke & dust puffs */}
            {SMOKE_DIRECTIONS.map(([dx, dy, dz], idx) => {
              const dist = t * fx.radius * 0.95
              const puffSize = (0.45 + t * 0.95) * (idx % 2 === 0 ? 1 : 0.78)
              return (
                <mesh
                  key={idx}
                  position={[dx * dist, dy * dist + t * 1.2, dz * dist]}
                  scale={[puffSize, puffSize, puffSize]}
                  raycast={() => null}
                >
                  <dodecahedronGeometry args={[0.65, 0]} />
                  <meshStandardMaterial
                    color={t < 0.3 ? '#fb923c' : '#94a3b8'}
                    roughness={1}
                    transparent
                    opacity={smokeAlpha}
                    depthWrite={false}
                  />
                </mesh>
              )
            })}
          </group>
        )
      })}

      {/* Tumbling colored LEGO brick debris with grainy mist sublimation */}
      {debris.map((fragment) => (
        <SublimatingDebrisPiece key={fragment.id} fragment={fragment} />
      ))}
    </group>
  )
}
