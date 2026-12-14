import { BoxGeometry, CylinderGeometry, OctahedronGeometry, SphereGeometry, type BufferGeometry, type Mesh } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { WorldEntity } from '../types/world'

// Presentation only. Both imported actors and saved games retain the authored
// decision key even when their instance ID, display name or faction changes.
const costumes = [
  {
    id: 'ginger-student', actor: 'hp-ron', base: 'gryffindor-wizard',
    shirt: '#853039', cape: '#211f2f', trousers: '#202334', brow: '#9b411a',
  },
  {
    id: 'earth-god', actor: 'xy-earth-god-flame', base: 'priest',
    shirt: '#177764', cape: '#12463f', trousers: '#264d42', brow: '#fff7de',
  },
  {
    id: 'pilgrim-monk', actor: 'xy-tang', base: 'priest',
    shirt: '#eda63d', cape: '#b52721', trousers: '#913627', brow: '#483229',
  },
] as const
type Costume = typeof costumes[number]

export function resolveWorldEntityVisualRole(entity: Pick<WorldEntity, 'autonomy' | 'id' | 'definitionId'>) {
  const key = entity.autonomy.decisionKey ?? entity.id
  // A transformed character should wear the new form, not the old costume.
  return costumes.find(c => c.actor === key && c.base === entity.definitionId)?.id ?? entity.definitionId
}

export const getMinifigureCostume = (role: string) => costumes.find(c => c.id === role)

type Piece = (geometry: BufferGeometry, color: string, x: number, y: number, z: number) => Mesh

// Both levels of detail merge these pieces into the existing static body.
// Keep the large, distinctive shapes visible from above and from behind too.
export function addMinifigureCostume(costume: Costume, piece: Piece, distant: boolean) {
  const gold = '#f6bf50'
  const sides = [-1, 1]
  const segments = distant ? 8 : 20
  const box = (w: number, h: number, d: number, color: string, x: number, y: number, z: number) =>
    piece(distant ? new BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, .045), color, x, y, z)

  if (costume.id === 'ginger-student') {
    // Short, copper-coloured mop with a swept fringe rather than the
    // swept-back black hair and long scarf of the other student.
    const copper = '#d85a17'
    const cap = piece(new SphereGeometry(.78, segments, distant ? 4 : 10, 0, Math.PI * 2, 0, Math.PI * .58), copper, 0, 4.49, -.035)
    cap.scale.set(1.03, .74, 1.05)
    if (distant) {
      box(1.24, .74, .44, '#ad4015', 0, 4.23, -.51)
      for (const sign of sides) box(.24, .5, .68, copper, sign * .65, 4.32, -.04)
      box(.93, .26, .26, copper, -.16, 4.59, .56).rotation.z = .24
    } else {
      const lock = (x: number, y: number, z: number, w: number, h: number, d: number, tilt: number, color = copper) => {
        const tuft = piece(new SphereGeometry(1, 12, 8), color, x, y, z)
        tuft.scale.set(w, h, d)
        tuft.rotation.z = tilt
      }
      lock(0, 4.29, -.36, .735, .51, .51, 0, '#bd4814')
      for (const sign of sides) {
        lock(sign * .62, 4.38, -.04, .2, .43, .44, -.16 * sign)
        lock(sign * .38, 4.34, -.49, .26, .46, .29, .42 * sign)
      }
      lock(-.19, 4.65, .52, .59, .19, .245, .31)
      lock(.39, 4.63, .49, .38, .18, .225, -.49, '#e56921')
      lock(-.08, 4.9, .23, .48, .19, .36, .17, '#e56921')
    }
  } else if (costume.id === 'earth-god') {
    // Wide winged official's cap, pale sideburns and a split, tapered beard.
    const ink = '#15373a'
    const ivory = '#fff7de'
    piece(new CylinderGeometry(.57, .76, .49, segments), ink, 0, 4.77, -.025)
    piece(new CylinderGeometry(.775, .79, .1, segments), gold, 0, 4.59, 0)
    for (const sign of sides) {
      box(.62, .17, .22, ink, sign * .96, 4.71, -.1).rotation.z = sign * .18
      box(.15, .19, .23, gold, sign * 1.2, 4.75, -.1).rotation.z = sign * .18
      box(.2, .82, .38, ivory, sign * .6, 4.02, .14).rotation.z = -sign * .1
    }
    box(.88, .42, .29, ivory, 0, 3.59, .565)
    if (distant) {
      box(.59, .77, .25, ivory, 0, 3.06, .6)
    } else {
      box(.42, .31, .14, gold, 0, 4.71, .695)
      piece(new OctahedronGeometry(.135), '#b33022', 0, 4.72, .77)
      piece(new CylinderGeometry(.24, .045, .85, 10), '#f6eed8', 0, 3.12, .59)
      for (const sign of sides) {
        const lock = piece(new CylinderGeometry(.21, .075, .84, 10), sign === 1 ? ivory : '#efe6cd', sign * .16, 3.06, .62)
        lock.rotation.z = sign * .09
        lock.rotation.x = -.13
        box(.18, .5, .23, ivory, sign * .424, 3.76, .49).rotation.z = sign * .16
      }
    }
  } else {
    // Five graduated leaves on a red-and-gold pilgrim crown. The centre
    // stays below the same 5.5-stud doorway clearance as the original cast.
    piece(new CylinderGeometry(.69, .74, .32, segments), costume.cape, 0, 4.73, 0)
    piece(new CylinderGeometry(.76, .77, .12, segments), gold, 0, 4.57, 0)
    for (let n = -2; n <= 2; n++) {
      const a = n * .58
      const height = .69 - Math.abs(n) * .1
      const leaf = piece(new OctahedronGeometry(1), gold, .69 * Math.sin(a), 4.65 + height / 2, .69 * Math.cos(a))
      leaf.scale.set(.24, height / 2, .105)
      leaf.rotation.y = a
      if (!distant) {
        const inset = piece(new OctahedronGeometry(1), costume.cape, .77 * Math.sin(a), leaf.position.y, .77 * Math.cos(a))
        inset.scale.set(.115, height / 4, .05)
        inset.rotation.y = a
      }
    }
    for (const sign of sides) {
      box(.18, 1.17, .22, costume.cape, sign * .685, 4.05, -.07)
      if (!distant) box(.19, .14, .23, gold, sign * .685, 3.54, -.07)
    }
    if (distant) box(1.62, .54, .12, costume.cape, 0, 2.78, .49).rotation.z = .55
  }
}
