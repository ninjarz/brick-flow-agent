import { BufferGeometry, Float32BufferAttribute, type Euler, type Object3D } from 'three'
import { meleeStyles, type MeleeStroke } from '../../lib/worldMeleePresentation'
import type { SkillVfxEvent } from './ThirdPersonSkillVfx'

// One double-ended, tapered ribbon. It bends back towards the source, with
// its midpoint at the contact. All stroke layers share this geometry.
export function createMeleeRibbon() {
  const positions: number[] = []
  const indices: number[] = []
  const segments = 16
  for (let i = 0; i <= segments; i++) {
    const u = i / segments
    const angle = (u - .5) * 2.06
    const x = Math.sin(angle)
    const z = Math.cos(angle) - 1
    const halfWidth = Math.sin(Math.PI * u) ** .72 * .5
    positions.push(x, -halfWidth, z, x, halfWidth, z)
    const k = i * 2
    if (i > 0) indices.push(k - 2, k, k + 1, k - 2, k + 1, k - 1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  return geometry
}

export function sampleMeleeRibbon(
  fx: SkillVfxEvent, stroke: MeleeStroke, layer: number, transform: Object3D, euler: Euler,
) {
  const t = fx.age / meleeStyles[stroke.style].trailSeconds
  const travel = 1 - (1 - t) ** 3
  const sin = Math.sin(fx.yaw), cos = Math.cos(fx.yaw)
  // The event lies inside a minifigure. Paint along the front of the
  // shoulders, fanning out past the arms; keep depth testing against walls.
  const surface = Math.min(1.06, fx.radius * .42)
  let across: number, lift: number, depth: number
  if (stroke.style === 'staff') {
    const length = (.8 + fx.radius) * (1 - t * .38)
    across = (travel - .24) * fx.radius * .55
    lift = .77 + travel * .21 + layer * .065
    depth = -surface - layer * .045
    if (stroke.firstPerson) {
      // The reticle is already at eye level. Offset in the camera plane, not world Y.
      const pitch = fx.pitch ?? 0
      const below = .27 - travel * .14 - layer * .045
      const back = Math.min(.38, surface)
      lift = -below * Math.cos(pitch) - back * Math.sin(pitch)
      depth = below * Math.sin(pitch) - back * Math.cos(pitch)
      euler.set(-pitch, fx.yaw + travel * .16, .09, 'YXZ')
    } else {
      euler.set(.58, fx.yaw + travel * .39, .18)
    }
    transform.scale.set(length, (.36 - layer * .22) * (1 - t), length * .61)
  } else {
    across = (layer - 1) * (1.12 - travel * .43)
    lift = 1.01 - travel * 1.62
    depth = -surface - Math.abs(layer - 1) * .08
    euler.set(.09, fx.yaw, -1.32)
    transform.scale.set((layer === 1 ? 2.1 : 1.84) * (1 - t * .48), .215 * (1 - t), .96)
  }
  transform.position.set(fx.x + cos * across + sin * depth, fx.y + lift, fx.z - sin * across + cos * depth)
  transform.quaternion.setFromEuler(euler)
  transform.updateMatrix()
  return (layer === 1 ? .98 : .76) * (1 - t ** 1.3)
}
