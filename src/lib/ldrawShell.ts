import { BufferAttribute, BufferGeometry, type Matrix4 } from 'three'

const shells = new WeakMap<BufferGeometry, BufferGeometry>()
export const shellCounts = new WeakMap<BufferGeometry, number>()
/** Outer shell + top studs (omitting only hollow underside tubes & internal cavities). */
export const shellVisibleTopCounts = new WeakMap<BufferGeometry, number>()

// Only conventional rectangular moulds have a closed top above a hollow
// underside. Partition indices into three contiguous spans inside one buffer:
//   [0 .. outer)        outer walls + flat top lid
//   [outer .. top)      top studs only
//   [top .. total)      hollow underside tubes & internal walls
export function shellFirst(body: BufferGeometry) {
  if (!body.index || body.groups.length || body.drawRange.start || body.drawRange.count !== Infinity) return body
  const cached = shells.get(body)
  if (cached) return cached
  if (!body.boundingBox) body.computeBoundingBox()
  const { min, max } = body.boundingBox!
  const p = body.attributes.position
  const lid = max.y - .2
  let area = 0
  const flat = (i: number) => Math.abs(p.getY(i) - lid) < 1e-5
  const inside = (i: number) =>
    p.getY(i) < max.y - .26 && p.getX(i) > min.x + .01 && p.getX(i) < max.x - .01 &&
    p.getZ(i) > min.z + .01 && p.getZ(i) < max.z - .01
  const src = body.index.array
  const outerTris: number[] = []
  const studTris: number[] = []
  const insideTris: number[] = []
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i], b = src[i + 1], c = src[i + 2]
    if (flat(a) && flat(b) && flat(c)) {
      area += ((p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
        (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))) / 2
    }
    const stud = Math.max(p.getY(a), p.getY(b), p.getY(c)) > lid + .001
    if (stud) studTris.push(a, b, c)
    else if (inside(a) && inside(b) && inside(c)) insideTris.push(a, b, c)
    else outerTris.push(a, b, c)
  }
  const head = outerTris.length
  if (!head || head === src.length || Math.abs(area - (max.x - min.x) * (max.z - min.z)) > .001) {
    shells.set(body, body)
    return body
  }
  const order = new (src.constructor as typeof Uint16Array | typeof Uint32Array)(src.length)
  order.set(outerTris, 0)
  order.set(studTris, head)
  order.set(insideTris, head + studTris.length)
  const shell = new BufferGeometry()
  for (const [key, attr] of Object.entries(body.attributes)) shell.setAttribute(key, attr)
  shell.setIndex(new BufferAttribute(order, 1))
  shellCounts.set(shell, head)
  if (insideTris.length > 0) shellVisibleTopCounts.set(shell, head + studTris.length)
  shells.set(body, shell)
  return shell
}

export function upright(matrix: Matrix4) {
  const m = matrix.elements
  return m[5] === 1 && !m[1] && !m[9] && !m[4] && !m[6]
}
