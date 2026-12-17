import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial, Vector3,
  type Camera,
} from 'three'
import type { ActiveBoulder } from '../../lib/catapultBallistics'
import type { WorldProjectileProfile } from '../../data/worldProjectileProfiles'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'
import { chargeSeconds, releaseSeconds } from './rangedSigils'

// One shared, finite stream for all shot styles. Overflow drops only decorative strokes.
const maxStrokes = 512

export class RangedStrokes {
  private readonly positions = new BufferAttribute(new Float32Array(maxStrokes * 4 * 3), 3).setUsage(DynamicDrawUsage)
  private readonly colors = new BufferAttribute(new Float32Array(maxStrokes * 4 * 4), 4).setUsage(DynamicDrawUsage)
  private readonly eye = new Vector3()
  private readonly normal = new Vector3()
  private readonly side = new Vector3()
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly axis = new Vector3()
  private count = 0
  readonly mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial({
    vertexColors: true, transparent: true, side: DoubleSide, depthWrite: false, toneMapped: false,
  }))

  constructor() {
    const { mesh } = this
    mesh.name = 'ranged-strokes'
    mesh.visible = false
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    mesh.material.forceSinglePass = true
    const indices = []
    for (let i = 0; i < maxStrokes * 4; i += 4) indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
    mesh.geometry.setAttribute('position', this.positions)
    mesh.geometry.setAttribute('color', this.colors)
    mesh.geometry.setIndex(indices)
  }

  begin(camera: Camera) {
    this.count = 0
    camera.getWorldPosition(this.eye)
    camera.getWorldDirection(this.normal)
    this.right.setFromMatrixColumn(camera.matrixWorld, 0)
    this.up.setFromMatrixColumn(camera.matrixWorld, 1)
  }

  // Keep first-person eyes clear; also softens a shot flying past an orbit camera.
  visibility(x: number, y: number, z: number) {
    const d2 = (x - this.eye.x) ** 2 + (y - this.eye.y) ** 2 + (z - this.eye.z) ** 2
    return Math.min(1, Math.max(0, (d2 - 2.25) / 12))
  }

  // Tapered, camera-facing kite. No face sorting or allocation per stroke.
  private stroke(x: number, y: number, z: number, dx: number, dy: number, dz: number,
    width: number, tint: Color, opacity: number, midpoint: number) {
    if (this.count === maxStrokes || opacity < .01) return
    const side = this.side.set(dx, dy, dz).cross(this.normal)
    if (side.lengthSq() < 1e-7) return
    side.setLength(width)
    const i = this.count++ * 4
    const cx = x + dx * midpoint, cy = y + dy * midpoint, cz = z + dz * midpoint
    this.positions.setXYZ(i, x, y, z)
    this.positions.setXYZ(i + 1, cx + side.x, cy + side.y, cz + side.z)
    this.positions.setXYZ(i + 2, x + dx, y + dy, z + dz)
    this.positions.setXYZ(i + 3, cx - side.x, cy - side.y, cz - side.z)
    this.colors.setXYZW(i, tint.r, tint.g, tint.b, opacity)
    this.colors.setXYZW(i + 1, tint.r, tint.g, tint.b, opacity * .85)
    this.colors.setXYZW(i + 2, tint.r, tint.g, tint.b, 0)
    this.colors.setXYZW(i + 3, tint.r, tint.g, tint.b, opacity * .85)
  }

  wake(p: ActiveBoulder, profile: WorldProjectileProfile, tint: Color) {
    const { x, y, z, vx, vy, vz } = p
    // Never paint a ribbon behind the launch point, including in first-person.
    const dt = Math.min(p.age, .12)
    const dx = -vx * dt, dy = -vy * dt, dz = -vz * dt
    const alpha = Math.min(this.visibility(x, y, z), this.visibility(x + dx, y + dy, z + dz))
    const style = profile.meshStyle
    const width = style === 'boulder' ? .34 : style === 'orb' ? .31 : style === 'bolt' ? .125 : .07
    this.stroke(x, y, z, dx, dy, dz, width * (profile.scale ?? 1), tint,
      alpha * (style === 'boulder' ? .37 : .82), .24)
  }

  private ray(fx: SkillVfxEvent, angle: number, from: number, to: number, width: number,
    color: Color, alpha: number) {
    const dir = this.axis.copy(this.right).multiplyScalar(Math.cos(angle)).addScaledVector(this.up, Math.sin(angle))
    this.stroke(fx.x + dir.x * from, fx.y + dir.y * from, fx.z + dir.z * from,
      dir.x * (to - from), dir.y * (to - from), dir.z * (to - from), width, color, alpha, .38)
  }

  sigil(fx: SkillVfxEvent, color: Color, accent: Color) {
    const shape = fx.sigil
    if (!shape || fx.age < 0) return
    const visibility = this.visibility(fx.x, fx.y, fx.z)
    if (!visibility) return
    if (fx.kind === 'ranged-windup') {
      const t = fx.age / chargeSeconds
      if (t >= 1) return
      const reach = fx.radius * (1 - .65 * t)
      const rays = shape === 'fletching' ? 2 : 4
      for (let i = 0; i < rays; i++) {
        this.ray(fx, i * Math.PI * 2 / rays + .5 + t, reach * .12, reach,
          .07 + .05 * t, i % 2 ? color : accent, visibility * t)
      }
      return
    }
    const t = fx.age / releaseSeconds
    if (t >= 1) return
    const fade = visibility * (1 - t * t)
    const expand = 1 - (1 - t) ** 3
    const reach = fx.radius * (.46 + .54 * expand)
    const gap = reach * .54 * expand
    const width = Math.min(.24, reach * .12) * (1 - .65 * t)
    if (shape === 'wings' || shape === 'fletching') {
      const rays = shape === 'wings' ? 3 : 2
      for (let i = 0; i < rays; i++) {
        const angle = .12 + .34 * i + t * .32
        const tip = reach * (1 - i * .14)
        const tint = i % 2 ? accent : color
        this.ray(fx, angle, gap, tip, width, tint, fade)
        this.ray(fx, Math.PI - angle, gap, tip, width, tint, fade)
      }
    } else if (shape === 'slash') {
      this.ray(fx, .78, -reach, reach, width, color, fade)
      this.ray(fx, .99, reach, -reach * .76, width * .6, accent, fade)
    } else if (shape === 'vortex' || shape === 'eclipse') {
      const radius = fx.radius * (1 - .6 * t)
      const rays = shape === 'vortex' ? 5 : 3
      for (let i = 0; i < rays; i++) {
        this.ray(fx, i * Math.PI * 2 / rays + 1.8 * t, radius, radius * .36, width, i % 2 ? accent : color, fade)
      }
    } else {
      const rays = shape === 'frost' ? 6 : shape === 'star' ? 8 : 4
      for (let i = 0; i < rays; i++) {
        const angle = i * Math.PI * 2 / rays + (shape === 'split' ? Math.PI / 4 : 0)
        this.ray(fx, angle, gap, reach * (i % 2 ? .76 : 1), width, i % 2 ? accent : color, fade)
      }
    }
  }

  finish() {
    this.mesh.visible = this.count > 0
    this.mesh.geometry.setDrawRange(0, this.count * 6)
    if (!this.count) return
    for (const attribute of [this.positions, this.colors]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, this.count * 4 * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
