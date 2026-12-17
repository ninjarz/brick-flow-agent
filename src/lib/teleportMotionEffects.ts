import {
  BufferAttribute, BufferGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedMesh, MathUtils, Object3D, Points, ShaderMaterial, Vector3,
} from 'three'
import { sampleTeleportPath } from './teleportAnimation'
import type { TeleportPlayback } from './teleportPlayback'

const routeSteps = 64
const tailSteps = 24
const bolts = 3
const boltSteps = 8
const clouds = 13
const sparks = 18
const up = new Vector3(0, 1, 0)

/** At most two small draws for all three phases. No textures, timers, or
 * geometry proportional to the distance between two map districts. */
export function buildTeleportMotionEffects(frame: TeleportPlayback) {
  const { animation, instant, cue: { from, to } } = frame
  const root = new Group()
  root.name = 'world-teleport-motion'
  root.userData = { entityId: frame.entityId, path: animation.path }
  const linear = { ...animation, easing: 'linear' as const }
  // A fixed distance LUT, not a per-frame arc-length solve for every mote.
  const route = instant ? [] : Array.from({ length: routeSteps + 1 }, (_, i) =>
    new Vector3().copy(sampleTeleportPath(from, to, linear, i / routeSteps)))
  const trail = Math.min(.55, 18 / Math.max(1, frame.position.distanceTo(to)))
  const along = (out: Vector3, t: number) => {
    const step = MathUtils.clamp(t, 0, 1) * routeSteps
    const index = Math.min(routeSteps - 1, Math.floor(step))
    return out.lerpVectors(route[index], route[index + 1], step - index)
  }
  const stages = [
    { origin: from, effects: animation.departureEffects, phase: 'out' },
    { origin: frame.position, effects: animation.travelEffects, phase: 'move' },
    { origin: to, effects: animation.arrivalEffects, phase: 'in' },
  ] as const
  const maxStrokes = tailSteps + 3 * bolts * boltSteps
  const strokes = new InstancedMesh(new CylinderGeometry(1, 1, 1, 6), new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec3 tint;
      void main() {
        tint = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 tint;
      void main() {
        gl_FragColor = vec4(mix(vec3(.54,.88,1.), vec3(.99,.83,.40), tint.y), tint.x);
      }`,
  }), maxStrokes)
  strokes.instanceMatrix.setUsage(DynamicDrawUsage)
  strokes.instanceColor = new InstancedBufferAttribute(new Float32Array(maxStrokes * 3), 3).setUsage(DynamicDrawUsage)
  strokes.name = 'world-teleport-strokes'
  const attributes = () => new BufferAttribute(new Float32Array((clouds + sparks) * 3 * 3), 3).setUsage(DynamicDrawUsage)
  const positions = attributes(), styles = attributes()
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('style', styles)
  const motes = new Points(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { pixelHeight: { value: 1 } },
    vertexShader: `
      uniform float pixelHeight;
      attribute vec3 style;
      varying vec2 tint;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * eye;
        float size = pixelHeight * .5 * projectionMatrix[1][1] * style.x / max(-eye.z, .01);
        gl_PointSize = clamp(size, 2., style.y < .5 ? 180. : 16.);
        tint = style.yz;
      }`,
    fragmentShader: `
      varying vec2 tint;
      void main() {
        vec2 uv = gl_PointCoord - .5;
        float d = length(uv);
        if (tint.x < .5) {
          float soft = 1. - smoothstep(.18, .5, d);
          vec3 cloud = mix(vec3(1.,.986,.93), vec3(.66,.83,.97), smoothstep(.31,.86,gl_PointCoord.y));
          gl_FragColor = vec4(cloud, soft * tint.y);
        } else {
          float star = min(abs(uv.x), abs(uv.y)) * 3. + d;
          float alpha = 1. - smoothstep(.17, .5, min(star, d * 1.6));
          gl_FragColor = vec4(mix(vec3(1.,.74,.23),vec3(1.,1.,.94),1.-smoothstep(.06,.24,d)), alpha * tint.y);
        }
      }`,
  }))
  motes.name = 'world-teleport-motes'
  for (const object of [strokes, motes]) {
    object.frustumCulled = false
    object.visible = false
    object.raycast = () => {}
    object.userData.ignoreFirstPersonRaycast = true
    root.add(object)
  }
  const part = new Object3D()
  const start = new Vector3(), end = new Vector3(), direction = new Vector3()
  let lines = 0, dots = 0
  const segment = (width: number, opacity: number, warm: number) => {
    direction.subVectors(end, start)
    const length = direction.length()
    if (length < .001) return
    part.position.lerpVectors(start, end, .5)
    part.scale.set(width, length + .015, width)
    part.quaternion.setFromUnitVectors(up, direction.divideScalar(length))
    part.updateMatrix()
    strokes.setMatrixAt(lines, part.matrix)
    strokes.instanceColor!.setXYZ(lines++, opacity, warm, 0)
  }
  return {
    root,
    update(pixelHeight: number) {
      const t = frame.eased
      root.userData.progress = frame.progress
      root.userData.opacity = frame.opacity
      lines = dots = 0
      const length = Math.min(t, trail)
      const travel = instant ? 0 : MathUtils.smoothstep(Math.min(t, 1 - t), 0, .12)
      if (travel > 0 && animation.travelEffects.includes('spark')) {
        along(start, t - length).y += .32
        for (let i = 1; i <= tailSteps; i++) {
          const u = i / tailSteps
          along(end, t - (1 - u) * length).y += .32
          segment(.023 + .05 * u, u * .78 * travel, 1 - u)
          start.copy(end)
        }
      }
      for (const { effects, phase, origin } of stages) {
        const moving = phase === 'move'
        if (!effects.length || (instant && (moving || (phase === 'out' && t >= .5)))) continue
        const age = moving ? t : (phase === 'out' ? t : 1 - t) / (instant ? .5 : .34)
        if (age < 0 || age > 1) continue
        // Single smooth pulse at each endpoint; no repeated screen flashes.
        const alpha = moving ? travel : instant ? MathUtils.smoothstep(age, 0, .74) : Math.sin(age * Math.PI)
        if (alpha < .001) continue
        if (effects.includes('lightning')) {
          for (let j = 0; j < bolts; j++) {
            const angle = 2 * Math.PI * j / bolts + age * 1.6
            start.copy(origin).y += .1
            for (let i = 1; i <= boltSteps; i++) {
              const u = i / boltSteps
              const bend = Math.sin(Math.PI * u) * (1.08 + .47 * Math.sin(i * 8 + j + age * 3))
              const twist = angle + u * 1.9 + .42 * (i % 2)
              end.set(origin.x + Math.cos(twist) * bend, origin.y + .1 + u * 5.8, origin.z + Math.sin(twist) * bend)
              segment(.059, .94 * alpha, 0)
              start.copy(end)
            }
          }
        }
        for (let i = 0; i < clouds + sparks; i++) {
          const mist = i < clouds
          if (!effects.includes(mist ? 'mist' : 'spark')) continue
          const angle = i * 2.4 + age * 2.1
          const u = (i * .618 + (moving ? age * 1.3 : 0)) % 1
          // Keep a bright cloud under the rider; the remaining wisps and
          // sparks taper back along the exact same route as the leading rig.
          const billow = moving && mist && i < 7
          const behind = moving ? (billow ? u * .06 : u) : 0
          if (moving) along(start, t - behind * length)
          else start.copy(origin)
          const radius = billow ? .68 + .94 * u : moving ? .54 + .68 * u : (.38 + age) * (mist ? 1.35 : 2.1)
          const rise = moving ? (mist ? .18 + .36 * u : .32 + 1.32 * (1 - u)) : .14 + u * (mist ? 3.2 : 4.5) * age
          positions.setXYZ(dots, start.x + Math.cos(angle) * radius, start.y + rise, start.z + Math.sin(angle) * radius)
          styles.setXYZ(dots++, billow ? 2.25 + .95 * u : mist ? 1.68 + .88 * (1 - u) : .24 + .16 * u, mist ? 0 : 1,
            alpha * (1 - behind) * (billow ? .84 : mist ? .64 : .95))
        }
      }
      motes.visible = dots > 0
      if (dots) {
        motes.material.uniforms.pixelHeight.value = pixelHeight
        geometry.setDrawRange(0, dots)
        positions.needsUpdate = styles.needsUpdate = true
      }
      strokes.visible = lines > 0
      strokes.count = lines
      if (lines) strokes.instanceMatrix.needsUpdate = strokes.instanceColor!.needsUpdate = true
    },
    dispose() {
      root.removeFromParent()
      strokes.dispose()
      for (const obj of [motes, strokes]) { obj.geometry.dispose(); obj.material.dispose() }
    },
  }
}
