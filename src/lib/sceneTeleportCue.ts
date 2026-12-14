import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial } from 'three'
import type { WorldTeleportCue } from '../types/world'

export const teleportCueSeconds = .68
export const teleportCueDotsPerEnd = 18

/** One small point batch for both endpoints; no particles along the intervening line. */
export function buildTeleportCue(cue: WorldTeleportCue) {
  const positions: number[] = [], offsets: number[] = [], sides: number[] = [], phases: number[] = []
  for (const [side, point] of [cue.from, cue.to].entries()) {
    for (let i = 0; i < teleportCueDotsPerEnd; i++) {
      const angle = (i + side * .37) * Math.PI * 2 / teleportCueDotsPerEnd
      positions.push(point.x, point.y + .14, point.z)
      offsets.push(Math.cos(angle), .42 + (i % 5) * .13, Math.sin(angle))
      sides.push(side)
      phases.push((i % 3) * .035 + side * .07)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('offset', new Float32BufferAttribute(offsets, 3))
  geometry.setAttribute('sideId', new Float32BufferAttribute(sides, 1))
  geometry.setAttribute('phase', new Float32BufferAttribute(phases, 1))
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    uniforms: { progress: { value: 0 }, pixels: { value: 1 } },
    vertexShader: `
      uniform float progress;
      uniform float pixels;
      attribute vec3 offset;
      attribute float sideId;
      attribute float phase;
      varying vec4 tint;
      void main() {
        float t = clamp((progress - phase) / (1. - phase), 0., 1.);
        float wave = 1. - (1. - t) * (1. - t);
        float radial = mix(.22 + 1.85 * wave, 1.75 - 1.25 * wave + .52 * t * t, sideId);
        vec3 motion = vec3(offset.x * radial, offset.y * wave * (1. + sideId), offset.z * radial);
        vec4 eye = modelViewMatrix * vec4(position + motion, 1.);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = pixels * clamp(150. / max(-eye.z, 1.), 2., 9.) * (.64 + .36 * (1. - t));
        float opacity = smoothstep(phase, phase + .075, progress) * (1. - smoothstep(.28, 1., t));
        tint = vec4(mix(vec3(1., .62, .20), vec3(.44, .87, 1.), sideId), opacity * .74);
      }`,
    fragmentShader: `
      varying vec4 tint;
      void main() {
        float spark = 1. - smoothstep(.16, .5, length(gl_PointCoord - .5));
        gl_FragColor = vec4(tint.rgb, spark * tint.a);
      }`,
  })
  const spark = new Points(geometry, material)
  spark.name = 'world-teleport-cue'
  spark.frustumCulled = false
  spark.raycast = () => {}
  return { spark, material, dispose() { spark.removeFromParent(); geometry.dispose(); material.dispose() } }
}
