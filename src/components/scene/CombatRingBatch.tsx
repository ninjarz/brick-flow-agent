import { useCallback, useLayoutEffect, useRef, type MutableRefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler, PlaneGeometry,
  InstancedBufferAttribute, InstancedMesh, Object3D, RingGeometry, ShaderMaterial, type BufferGeometry, type Group,
} from 'three'
import { uploadVfxInstances, uploadVfxPrefix } from './vfxUpload'
import { meleeStyles } from '../../lib/worldMeleePresentation'
import { createMeleeRibbon, sampleMeleeRibbon } from './meleeTrail'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

const VERTEX_SHADER = /* glsl */ `
  attribute float instanceOpacity;
  varying vec4 vTint;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    vTint = vec4(instanceColor, instanceOpacity);
    #ifdef FLASH
      // Face the camera, preserving the flatter aspect of a ground strike.
      vec4 center = modelViewMatrix * instanceMatrix[3];
      center.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
      gl_Position = projectionMatrix * center;
    #else
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    #endif
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  varying vec4 vTint;
  varying vec3 vLocal;
  void main() {
    vec4 color = vTint;
    #ifdef WAVE
      float r = length(vLocal.xy);
      float crest = smoothstep(.86, .97, r);
      color.rgb = mix(color.rgb, vec3(1.), .4 * crest);
      color.a *= smoothstep(.71, .93, r);
    #elif defined(BLADE)
      float edge = smoothstep(.65, .98, length(vLocal.xy));
      color.rgb = mix(color.rgb, vec3(1.), .38 * edge);
      color.a *= .12 + .88 * edge;
    #elif defined(PILLAR)
      float h = vLocal.y / 5.8 + .5;
      float shaft = abs(vLocal.x * vLocal.z);
      color.a *= (1. - smoothstep(.24, 1., h)) * (.36 + .64 * smoothstep(.45, .56, shaft));
      color.rgb = mix(color.rgb, vec3(1.), .55 * (1. - h));
    #elif defined(FLASH)
      vec2 d = abs(vLocal.xy);
      float falloff = max(0., 1. - dot(d, d));
      float rays = max(0., 1. - 12. * min(d.x, d.y));
      float hot = falloff * falloff * falloff;
      color.rgb = mix(color.rgb, vec3(1., .94, .67), hot);
      color.a *= falloff * (.28 + .9 * hot + rays * rays * .62);
    #endif
    gl_FragColor = color;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

type RingLayer = {
  geometry: BufferGeometry
  material: ShaderMaterial
  mesh?: InstancedMesh
}

const makeLayer = (geometry: BufferGeometry, style?: 'WAVE' | 'BLADE' | 'PILLAR' | 'FLASH'): RingLayer => ({
  geometry,
  material: new ShaderMaterial({
    defines: style ? { [style]: 1 } : {},
    forceSinglePass: true,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  }),
})

const ensureCapacity = (root: Group, layer: RingLayer, count: number, name: string) => {
  if (count > 0 && (!layer.mesh || layer.mesh.instanceMatrix.count < count)) {
    layer.mesh?.removeFromParent()
    layer.mesh?.geometry.dispose()
    layer.mesh?.dispose()
    const capacity = 2 ** Math.ceil(Math.log2(Math.max(8, count)))
    const geometry = layer.geometry.clone()
    geometry.setAttribute('instanceOpacity', new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage))
    const mesh = new InstancedMesh(geometry, layer.material, capacity)
    mesh.name = name
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    root.add(mesh)
    layer.mesh = mesh
  }
  if (!layer.mesh) return undefined
  layer.mesh.count = count
  layer.mesh.visible = count > 0
  return layer.mesh
}

const commitLayer = (mesh: InstancedMesh | undefined, count: number) => {
  if (!mesh || count === 0) return
  uploadVfxInstances(mesh)
  uploadVfxPrefix(mesh.geometry.getAttribute('instanceOpacity'), mesh.count)
}

const COLORS = {
  cleaveOuter: new Color('#38bdf8'),
  cleaveInner: new Color('#f0f9ff'),
  necroOuter: new Color('#10b981'),
  necroInner: new Color('#a7f3d0'),
  pikeBeam: new Color('#e2e8f0'),
  pikeTip: new Color('#fde047'),
  quakeOuter: new Color('#f59e0b'),
  quakeInner: new Color('#fef08a'),
  fireOuter: new Color('#ef4444'),
  fireInner: new Color('#fde047'),
  fireFlash: new Color('#fb923c'),
  heal: new Color('#34d399'),
  revive: new Color('#facc15'),
  reviveBeam: new Color('#fde047'),
  shieldBlock: new Color('#fef08a'),
  arrowHit: new Color('#94a3b8'),
  blastRing: new Color('#f97316'),
  blastFlash: new Color('#fef08a'),
}

const dynamicRingColorCache = new Map<string, Color>()
const ringTint = (hex: string | undefined, fallback: Color) => {
  if (!hex) return fallback
  let cached = dynamicRingColorCache.get(hex)
  if (!cached) {
    cached = new Color(hex)
    dynamicRingColorCache.set(hex, cached)
  }
  return cached
}

const createResources = () => ({
  // Full flat ring (shared by heal, revive, shield-block, arrow-hit, blast shockwave)
  ring: makeLayer(new RingGeometry(0.72, 1.0, 32), 'WAVE'),
  // Crescent arc (shared by knight cleave outer & inner arcs)
  crescent: makeLayer(new RingGeometry(0.55, 1.0, 20, 1, -Math.PI * 0.42, Math.PI * 0.84), 'BLADE'),
  ribbon: makeLayer(createMeleeRibbon()),
  // Vertical cylinder beam (revive light pillar)
  beam: makeLayer(new CylinderGeometry(1.05, 1.45, 5.8, 16, 1, true), 'PILLAR'),
  // Blast flash core
  flash: makeLayer(new PlaneGeometry(2, 2), 'FLASH'),
  transform: new Object3D(),
  euler: new Euler(0, 0, 0, 'YXZ'),
})

const emptyEffects: readonly SkillVfxEvent[] = []

/**
 * Batches all combat rings, cleave arcs, revive beams, and blast flashes into
 * shared InstancedMesh layers driven via ref in useFrame (0 React re-renders per frame).
 */
export const CombatRingBatch = ({ effects = emptyEffects, effectsRef }: {
  effects?: readonly SkillVfxEvent[]
  effectsRef?: MutableRefObject<SkillVfxEvent[]>
}) => {
  const root = useRef<Group>(null)
  const resources = useRef<ReturnType<typeof createResources>>()
  const wasEmptyRef = useRef(true)

  useLayoutEffect(() => {
    const cache = createResources()
    cache.ribbon.material.forceSinglePass = true
    resources.current = cache
    return () => {
      for (const layer of [cache.ring, cache.crescent, cache.ribbon, cache.beam, cache.flash]) {
        if (layer.mesh) {
          layer.mesh.removeFromParent()
          layer.mesh.geometry.dispose()
          layer.mesh.dispose()
        }
        layer.geometry.dispose()
        layer.material.dispose()
      }
      resources.current = undefined
    }
  }, [])

  const sync = useCallback((list: readonly SkillVfxEvent[]) => {
    const group = root.current
    const cache = resources.current
    if (!group || !cache) return
    if (list.length === 0 && wasEmptyRef.current) return
    wasEmptyRef.current = list.length === 0

    let ringCount = 0
    let crescentCount = 0
    let ribbonCount = 0
    let beamCount = 0
    let flashCount = 0

    for (const fx of list) {
      if (fx.age < 0) continue
      if (fx.melee) {
        const style = meleeStyles[fx.melee.style]
        if (fx.age < style.trailSeconds) ribbonCount += style.ribbons
      } else if (fx.kind === 'cleave' && fx.age < 0.34) crescentCount += 2
      else if (fx.kind === 'necro-slash' && fx.age < 0.38) { crescentCount += 2; ringCount += 1 }
      else if (fx.kind === 'pike-thrust' && fx.age < 0.3) { beamCount += 1; ringCount += 1 }
      else if (fx.kind === 'quake-slam' && fx.age < 0.62) {
        ringCount += 2
        if (fx.age < 0.24) flashCount += 1
      }
      else if (fx.kind === 'fire-blast' && fx.age < 0.72) {
        ringCount += 2
        if (fx.age < 0.26) flashCount += 1
      }
      else if (fx.kind === 'heal' && fx.age < 0.85) ringCount += 1
      else if (fx.kind === 'revive' && fx.age < 1.2) { ringCount += 1; beamCount += 1 }
      else if (fx.kind === 'shield-block' && fx.age < 0.2) ringCount += 1
      else if (fx.kind === 'arrow-hit' && fx.age < 0.36) ringCount += 1
      else if (fx.kind === 'blast' && fx.age < 0.68) {
        ringCount += 1
        if (fx.age < 0.68 * 0.25) flashCount += 1
      }
    }

    const ringMesh = ensureCapacity(group, cache.ring, ringCount, 'combat-ring-instances')
    const crescentMesh = ensureCapacity(group, cache.crescent, crescentCount, 'combat-cleave-instances')
    const ribbonMesh = ensureCapacity(group, cache.ribbon, ribbonCount, 'combat-melee-ribbons')
    const beamMesh = ensureCapacity(group, cache.beam, beamCount, 'combat-beam-instances')
    const flashMesh = ensureCapacity(group, cache.flash, flashCount, 'combat-flash-instances')

    const ringOp = ringMesh?.geometry.getAttribute('instanceOpacity')
    const crescentOp = crescentMesh?.geometry.getAttribute('instanceOpacity')
    const ribbonOp = ribbonMesh?.geometry.getAttribute('instanceOpacity')
    const beamOp = beamMesh?.geometry.getAttribute('instanceOpacity')
    const flashOp = flashMesh?.geometry.getAttribute('instanceOpacity')

    let ti = 0; let ri = 0; let ci = 0; let bi = 0; let fi = 0
    const { transform, euler } = cache

    for (const fx of list) {
      if (fx.age < 0) continue

      if (fx.melee) {
        const style = meleeStyles[fx.melee.style]
        if (!ribbonMesh || !ribbonOp || fx.age >= style.trailSeconds) continue
        for (let lane = 0; lane < style.ribbons; lane++) {
          const alpha = sampleMeleeRibbon(fx, fx.melee, lane, transform, euler)
          ribbonMesh.setMatrixAt(ti, transform.matrix)
          ribbonMesh.setColorAt(ti, ringTint(lane === 1 ? fx.accentColor : fx.color, COLORS.cleaveInner))
          ribbonOp.setX(ti++, alpha)
        }
      } else if (fx.kind === 'cleave' && fx.age < 0.34 && crescentMesh && crescentOp) {
        const t = fx.age / 0.34
        const sweepOffset = -0.95 + t * 1.9
        const alpha = Math.pow(1 - t, 1.3)
        euler.set(-(fx.pitch ?? 0), fx.yaw + sweepOffset, 0)
        // Outer blue arc
        transform.position.set(fx.x, fx.y, fx.z)
        transform.quaternion.setFromEuler(euler)
        transform.rotateX(-Math.PI / 2)
        transform.scale.set(2.35, 2.35, 1)
        transform.updateMatrix()
        crescentMesh.setMatrixAt(ci, transform.matrix)
        crescentMesh.setColorAt(ci, ringTint(fx.color, COLORS.cleaveOuter))
        crescentOp.setX(ci++, alpha * 0.82)
        // Inner bright arc
        transform.position.set(fx.x, fx.y + 0.04, fx.z)
        transform.scale.set(2.1, 2.1, 1)
        transform.updateMatrix()
        crescentMesh.setMatrixAt(ci, transform.matrix)
        crescentMesh.setColorAt(ci, ringTint(fx.accentColor, COLORS.cleaveInner))
        crescentOp.setX(ci++, alpha * 0.95)
      } else if (fx.kind === 'necro-slash' && fx.age < 0.38 && crescentMesh && crescentOp) {
        const t = fx.age / 0.38
        const sweepOffset = -1.05 + t * 2.1
        const alpha = Math.pow(1 - t, 1.25)
        euler.set(-(fx.pitch ?? 0), fx.yaw + sweepOffset, 0)
        // Outer eerie arc
        transform.position.set(fx.x, fx.y, fx.z)
        transform.quaternion.setFromEuler(euler)
        transform.rotateX(-Math.PI / 2)
        transform.scale.set(2.4, 2.4, 1)
        transform.updateMatrix()
        crescentMesh.setMatrixAt(ci, transform.matrix)
        crescentMesh.setColorAt(ci, ringTint(fx.color, COLORS.necroOuter))
        crescentOp.setX(ci++, alpha * 0.86)
        // Inner ghostly arc
        transform.position.set(fx.x, fx.y + 0.05, fx.z)
        transform.scale.set(2.05, 2.05, 1)
        transform.updateMatrix()
        crescentMesh.setMatrixAt(ci, transform.matrix)
        crescentMesh.setColorAt(ci, ringTint(fx.accentColor, COLORS.necroInner))
        crescentOp.setX(ci++, alpha * 0.96)
        // Soul drain pulse ring around the strike
        if (ringMesh && ringOp) {
          const rs = 0.55 + t * 1.45
          transform.position.set(fx.x, fx.y - 0.3, fx.z)
          transform.rotation.set(-Math.PI / 2, 0, t * 3)
          transform.scale.set(rs, rs, 1)
          transform.updateMatrix()
          ringMesh.setMatrixAt(ri, transform.matrix)
          ringMesh.setColorAt(ri, ringTint(fx.color, COLORS.necroOuter))
          ringOp.setX(ri++, (1 - t) * 0.72)
        }
      } else if (fx.kind === 'pike-thrust' && fx.age < 0.3 && beamMesh && beamOp) {
        const t = fx.age / 0.3
        const alpha = Math.pow(1 - t, 1.2)
        const thrustForward = 0.8 + t * 1.75
        const sinY = Math.sin(fx.yaw)
        const cosY = Math.cos(fx.yaw)
        // Razor-sharp horizontal lance streak shooting forward along yaw
        transform.position.set(fx.x + sinY * thrustForward, fx.y, fx.z + cosY * thrustForward)
        euler.set(Math.PI / 2, fx.yaw, 0)
        transform.quaternion.setFromEuler(euler)
        transform.scale.set(0.16 * (1.2 - t * 0.6), 0.52 + t * 0.25, 0.16 * (1.2 - t * 0.6))
        transform.updateMatrix()
        beamMesh.setMatrixAt(bi, transform.matrix)
        beamMesh.setColorAt(bi, ringTint(fx.color, COLORS.pikeBeam))
        beamOp.setX(bi++, alpha * 0.92)
        if (ringMesh && ringOp) {
          const tipDist = 1.9 + t * 1.4
          const rs = 0.24 + t * 0.85
          transform.position.set(fx.x + sinY * tipDist, fx.y, fx.z + cosY * tipDist)
          transform.rotation.set(0, fx.yaw, 0)
          transform.scale.set(rs, rs, 1)
          transform.updateMatrix()
          ringMesh.setMatrixAt(ri, transform.matrix)
          ringMesh.setColorAt(ri, ringTint(fx.accentColor, COLORS.pikeTip))
          ringOp.setX(ri++, alpha * 0.85)
        }
      } else if (fx.kind === 'quake-slam' && fx.age < 0.62 && ringMesh && ringOp) {
        const t = fx.age / 0.62
        const ease = 1 - (1 - t) * (1 - t)
        // Outer seismic shockwave
        const outerS = 0.65 + ease * (fx.radius * 1.28)
        transform.position.set(fx.x, fx.y + 0.08, fx.z)
        transform.rotation.set(-Math.PI / 2, 0, 0)
        transform.scale.set(outerS, outerS, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.color, COLORS.quakeOuter))
        ringOp.setX(ri++, (1 - t) * 0.92)
        // Inner secondary shockwave
        const innerS = 0.35 + ease * (fx.radius * 0.82)
        transform.position.set(fx.x, fx.y + 0.14, fx.z)
        transform.scale.set(innerS, innerS, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.accentColor, COLORS.quakeInner))
        ringOp.setX(ri++, (1 - t) * 0.82)
        if (fx.age < 0.24 && flashMesh && flashOp) {
          const ft = fx.age / 0.24
          const fs = 0.85 + ft * 2.8
          transform.position.set(fx.x, fx.y + 0.2, fx.z)
          transform.rotation.set(0, 0, 0)
          transform.scale.set(fs, fs * 0.55, fs)
          transform.updateMatrix()
          flashMesh.setMatrixAt(fi, transform.matrix)
          flashMesh.setColorAt(fi, ringTint(fx.accentColor, COLORS.quakeInner))
          flashOp.setX(fi++, (1 - ft) * 0.88)
        }
      } else if (fx.kind === 'fire-blast' && fx.age < 0.72 && ringMesh && ringOp) {
        const t = fx.age / 0.72
        const ease = 1 - (1 - t) * (1 - t)
        // Outer blast shockwave
        const outerS = 0.6 + ease * (fx.radius * 1.38)
        transform.position.set(fx.x, fx.y + 0.1, fx.z)
        transform.rotation.set(-Math.PI / 2, 0, t * 1.5)
        transform.scale.set(outerS, outerS, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.color, COLORS.fireOuter))
        ringOp.setX(ri++, (1 - t) * 0.9)
        // Inner core ring
        const innerS = 0.4 + ease * (fx.radius * 0.9)
        transform.position.set(fx.x, fx.y + 0.16, fx.z)
        transform.scale.set(innerS, innerS, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.accentColor, COLORS.fireInner))
        ringOp.setX(ri++, (1 - t) * 0.92)
        if (fx.age < 0.26 && flashMesh && flashOp) {
          const ft = fx.age / 0.26
          const fs = 1.0 + ft * 3.8
          transform.position.set(fx.x, fx.y + 0.35, fx.z)
          transform.rotation.set(0, 0, 0)
          transform.scale.set(fs, fs, fs)
          transform.updateMatrix()
          flashMesh.setMatrixAt(fi, transform.matrix)
          flashMesh.setColorAt(fi, ringTint(fx.color, COLORS.fireFlash))
          flashOp.setX(fi++, (1 - ft) * 0.95)
        }
      } else if ((fx.kind === 'heal' || fx.kind === 'revive') && ringMesh && ringOp) {
        const revive = fx.kind === 'revive'
        const dur = revive ? 1.2 : 0.85
        if (fx.age >= dur) continue
        const t = fx.age / dur
        const ringScale = 0.5 + t * (2 - t) * fx.radius
        transform.position.set(fx.x, fx.y + 0.12, fx.z)
        transform.rotation.set(-Math.PI / 2, 0, t * 2)
        transform.scale.set(ringScale, ringScale, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.color, revive ? COLORS.revive : COLORS.heal))
        ringOp.setX(ri++, (1 - t) * 0.88)
        if (revive && beamMesh && beamOp) {
          const fade = Math.sin(t * Math.PI)
          const bScale = 1.15 - t * 0.35
          transform.position.set(fx.x, fx.y + 2.9, fx.z)
          transform.rotation.set(0, 0, 0)
          transform.scale.set(bScale, 1, bScale)
          transform.updateMatrix()
          beamMesh.setMatrixAt(bi, transform.matrix)
          beamMesh.setColorAt(bi, ringTint(fx.accentColor, COLORS.reviveBeam))
          beamOp.setX(bi++, fade * 0.55)
        }
      } else if (fx.kind === 'shield-block' && fx.age < 0.2 && ringMesh && ringOp) {
        const t = fx.age / 0.2
        const alpha = (1 - t) * (1 - t)
        const s = 0.18 + t * 0.46
        transform.position.set(fx.x, fx.y, fx.z)
        transform.rotation.set(0, fx.yaw, 0)
        transform.scale.set(s, s, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.color, COLORS.shieldBlock))
        ringOp.setX(ri++, alpha * 0.65)
      } else if (fx.kind === 'arrow-hit' && fx.age < 0.36 && ringMesh && ringOp) {
        const t = fx.age / 0.36
        const s = 0.35 + t * 1.4
        transform.position.set(fx.x, fx.y, fx.z)
        transform.rotation.set(-Math.PI / 2, 0, 0)
        transform.scale.set(s, s, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.color, COLORS.arrowHit))
        ringOp.setX(ri++, (1 - t) * 0.6)
      } else if (fx.kind === 'blast' && fx.age < 0.68 && ringMesh && ringOp) {
        const t = fx.age / 0.68
        const s = 0.6 + t * (fx.radius * 1.35)
        transform.position.set(fx.x, fx.y + 0.08, fx.z)
        transform.rotation.set(-Math.PI / 2, 0, 0)
        transform.scale.set(s, s, 1)
        transform.updateMatrix()
        ringMesh.setMatrixAt(ri, transform.matrix)
        ringMesh.setColorAt(ri, ringTint(fx.color, COLORS.blastRing))
        ringOp.setX(ri++, (1 - t) * 0.85)
        if (t < 0.25 && flashMesh && flashOp) {
          const flashAlpha = 1 - t / 0.25
          const fs = 0.9 + t * 4.5
          transform.position.set(fx.x, fx.y, fx.z)
          transform.rotation.set(0, 0, 0)
          transform.scale.set(fs, fs, fs)
          transform.updateMatrix()
          flashMesh.setMatrixAt(fi, transform.matrix)
          flashMesh.setColorAt(fi, ringTint(fx.accentColor, COLORS.blastFlash))
          flashOp.setX(fi++, flashAlpha * 0.9)
        }
      }
    }

    commitLayer(ringMesh, ri)
    commitLayer(crescentMesh, ci)
    commitLayer(ribbonMesh, ti)
    commitLayer(beamMesh, bi)
    commitLayer(flashMesh, fi)
  }, [])

  useLayoutEffect(() => {
    if (!effectsRef) sync(effects)
  }, [effects, effectsRef, sync])

  useFrame(() => {
    if (effectsRef) sync(effectsRef.current)
  })

  return <group ref={root} name="combat-ring-batch" userData={{ ignoreFirstPersonRaycast: true }} />
}
