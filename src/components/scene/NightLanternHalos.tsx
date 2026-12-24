import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  NearestFilter,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
} from 'three'
import { buildNightLightGrid, type NightLightSource } from '../../lib/sceneNightLights'
import { resetLanternLightRigGrid, type LanternLightRigUniforms } from './useBrickLighting'

const MAX_HALO_INSTANCES = 2048
const FIREFLY_COUNT = 56

const haloVertex = `
  attribute vec3 aCenter;
  attribute vec3 aMeta;
  uniform float uTime;
  varying vec2 vUv;
  varying float vFlicker;
  varying float vTint;
  void main() {
    vUv = uv;
    vTint = aMeta.z;
    float pulse = 0.93 + 0.07 * sin(uTime * 2.4 + aMeta.y) * cos(uTime * 1.15 + aMeta.y * 1.7);
    vFlicker = pulse;
    float size = aMeta.x * pulse;
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = aCenter + (camRight * position.x + camUp * position.y) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`

const haloFragment = `
  uniform float uStrength;
  varying vec2 vUv;
  varying float vFlicker;
  varying float vTint;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 8.0);
    float outer = exp(-r2 * 2.5) * 0.52;
    float alpha = (core * 0.62 + outer) * uStrength * vFlicker;
    vec3 warmCore = mix(vec3(1.0, 0.78, 0.42), vec3(1.0, 0.62, 0.24), vTint);
    vec3 warmOuter = vec3(0.98, 0.48, 0.14);
    vec3 color = mix(warmOuter, warmCore, smoothstep(0.55, 0.0, sqrt(r2)));
    gl_FragColor = vec4(color * alpha, alpha);
  }
`

const fireflyVertex = `
  attribute vec3 aSeed;
  uniform vec3 uFocus;
  uniform float uTime;
  uniform float uStrength;
  varying float vAlpha;
  void main() {
    float t = uTime * (0.28 + aSeed.z * 0.24) + aSeed.x * 19.3;
    vec3 offset = vec3(
      sin(t + aSeed.y * 6.28) * 18.0 + (aSeed.x - 0.5) * 32.0,
      1.6 + (0.5 + 0.5 * sin(t * 1.3 + aSeed.z * 9.1)) * 7.5,
      cos(t * 0.85 + aSeed.x * 6.28) * 18.0 + (aSeed.y - 0.5) * 32.0
    );
    vec3 worldPos = vec3(uFocus.x + offset.x, max(1.2, offset.y), uFocus.z + offset.z);
    vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    float blink = pow(0.5 + 0.5 * sin(uTime * (1.1 + aSeed.y * 1.4) + aSeed.x * 41.0), 3.0);
    vAlpha = blink * smoothstep(0.55, 1.3, uStrength) * 0.78;
    gl_PointSize = clamp(34.0 / max(4.0, -mvPos.z), 2.0, 6.5);
  }
`

const fireflyFragment = `
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float glow = exp(-r2 * 4.5);
    vec3 col = vec3(1.0, 0.86, 0.42);
    gl_FragColor = vec4(col * glow * vAlpha, glow * vAlpha);
  }
`

const tempForward = new Vector3()
const tempFocus = new Vector3()

export function NightLanternHalos({
  lamps,
  glowStrength,
  rig,
}: {
  lamps: readonly NightLightSource[]
  glowStrength: number
  rig: LanternLightRigUniforms
}) {
  const { camera, invalidate } = useThree()

  const tiledGrid = useMemo(() => {
    if (lamps.length === 0) return undefined
    const grid = buildNightLightGrid(lamps)
    const lampDataTex = new DataTexture(grid.lampData, Math.max(1, grid.lampCount), 1, RGBAFormat, FloatType)
    lampDataTex.minFilter = NearestFilter
    lampDataTex.magFilter = NearestFilter
    lampDataTex.flipY = false
    lampDataTex.needsUpdate = true

    const lampGridTex = new DataTexture(grid.gridData, grid.gridWidth * 2, grid.gridHeight, RGBAFormat, FloatType)
    lampGridTex.minFilter = NearestFilter
    lampGridTex.magFilter = NearestFilter
    lampGridTex.flipY = false
    lampGridTex.needsUpdate = true

    return { grid, lampDataTex, lampGridTex }
  }, [lamps])

  useEffect(() => () => {
    tiledGrid?.lampDataTex.dispose()
    tiledGrid?.lampGridTex.dispose()
  }, [tiledGrid])

  const haloGeometry = useMemo(() => {
    const base = new PlaneGeometry(1, 1)
    const geo = new InstancedBufferGeometry()
    geo.index = base.index
    geo.attributes.position = base.attributes.position
    geo.attributes.uv = base.attributes.uv
    const count = Math.min(lamps.length, MAX_HALO_INSTANCES)
    const centers = new Float32Array(count * 3)
    const metas = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      const l = lamps[i]
      centers[i * 3] = l.x
      centers[i * 3 + 1] = l.y
      centers[i * 3 + 2] = l.z
      metas[i * 3] = l.haloSize
      metas[i * 3 + 1] = (i * 1.6180339) * 6.28318
      metas[i * 3 + 2] = l.kind === 'hearth' ? 0.85 : l.kind === 'window' ? 0.25 : 0.5
    }
    geo.setAttribute('aCenter', new InstancedBufferAttribute(centers, 3))
    geo.setAttribute('aMeta', new InstancedBufferAttribute(metas, 3))
    geo.instanceCount = count
    base.dispose()
    return geo
  }, [lamps])

  const haloMaterial = useMemo(() => new ShaderMaterial({
    vertexShader: haloVertex,
    fragmentShader: haloFragment,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
    toneMapped: false,
  }), [])

  const fireflyGeometry = useMemo(() => {
    const geo = new BufferGeometry()
    const positions = new Float32Array(FIREFLY_COUNT * 3)
    const seeds = new Float32Array(FIREFLY_COUNT * 3)
    for (let i = 0; i < FIREFLY_COUNT; i += 1) {
      // Deterministic Halton-like spread so particles feel organic without jitter across re-mounts
      seeds[i * 3] = ((i * 0.6180339) % 1)
      seeds[i * 3 + 1] = ((i * 0.3819660 + 0.17) % 1)
      seeds[i * 3 + 2] = ((i * 0.7548776 + 0.31) % 1)
    }
    geo.setAttribute('position', new BufferAttribute(positions, 3))
    geo.setAttribute('aSeed', new BufferAttribute(seeds, 3))
    return geo
  }, [])

  const fireflyMaterial = useMemo(() => new ShaderMaterial({
    vertexShader: fireflyVertex,
    fragmentShader: fireflyFragment,
    uniforms: {
      uFocus: { value: new Vector3() },
      uTime: { value: 0 },
      uStrength: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: AdditiveBlending,
    toneMapped: false,
  }), [])

  useEffect(() => () => {
    haloGeometry.dispose()
  }, [haloGeometry])

  useEffect(() => () => {
    haloMaterial.dispose()
    fireflyGeometry.dispose()
    fireflyMaterial.dispose()
  }, [haloMaterial, fireflyGeometry, fireflyMaterial])

  useLayoutEffect(() => {
    haloMaterial.uniforms.uStrength.value = Math.min(1.0, glowStrength * 0.72)
    fireflyMaterial.uniforms.uStrength.value = glowStrength
    if (glowStrength <= 0.001 || !tiledGrid || tiledGrid.grid.lampCount === 0) {
      resetLanternLightRigGrid(rig)
      invalidate()
      return
    }
    const { grid, lampDataTex, lampGridTex } = tiledGrid
    rig.uLampCount.value = grid.lampCount
    rig.uLampDataTex.value = lampDataTex
    rig.uLampGridTex.value = lampGridTex
    rig.uLampGridOrigin.value.set(grid.originX, grid.originZ)
    rig.uLampGridSize.value.set(grid.gridWidth, grid.gridHeight)
    rig.uLampGridInvCell.value = 1 / grid.cellSize

    camera.getWorldDirection(tempForward)
    const dropT = tempForward.y < -0.05
      ? Math.min(85, Math.max(8, (4 - camera.position.y) / tempForward.y))
      : 28
    tempFocus.copy(camera.position).addScaledVector(tempForward, dropT)
    fireflyMaterial.uniforms.uFocus.value.copy(tempFocus)
    invalidate()
  }, [camera, fireflyMaterial, glowStrength, haloMaterial, invalidate, rig, tiledGrid])

  useFrame(({ camera: activeCamera, clock }) => {
    const t = clock.getElapsedTime()
    haloMaterial.uniforms.uTime.value = t
    haloMaterial.uniforms.uStrength.value = Math.min(1.0, glowStrength * 0.72)
    fireflyMaterial.uniforms.uTime.value = t
    fireflyMaterial.uniforms.uStrength.value = glowStrength

    if (glowStrength <= 0.001 || lamps.length === 0) return

    activeCamera.getWorldDirection(tempForward)
    const dropT = tempForward.y < -0.05
      ? Math.min(85, Math.max(8, (4 - activeCamera.position.y) / tempForward.y))
      : 28
    tempFocus.copy(activeCamera.position).addScaledVector(tempForward, dropT)
    fireflyMaterial.uniforms.uFocus.value.copy(tempFocus)
  })

  if (glowStrength <= 0.001) return null

  return (
    <group renderOrder={4}>
      {lamps.length > 0 && (
        <mesh geometry={haloGeometry} material={haloMaterial} frustumCulled={false} raycast={() => null} />
      )}
      {glowStrength >= 0.55 && (
        <points geometry={fireflyGeometry} material={fireflyMaterial} frustumCulled={false} raycast={() => null} />
      )}
    </group>
  )
}
