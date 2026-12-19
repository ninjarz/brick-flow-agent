import { BufferAttribute, BufferGeometry, type Matrix4 } from 'three'

const shells = new WeakMap<BufferGeometry, BufferGeometry>()
export const shellCounts = new WeakMap<BufferGeometry, number>()

// Only conventional rectangular moulds have a closed top above a hollow
// underside. Only skip studs when the original top already covers the rectangle.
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
  const order = src.slice()
  let head = 0, tail = src.length
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i], b = src[i + 1], c = src[i + 2]
    if (flat(a) && flat(b) && flat(c)) {
      area += ((p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
        (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))) / 2
    }
    let offset = head
    const stud = Math.max(p.getY(a), p.getY(b), p.getY(c)) > lid + .001
    if (stud || (inside(a) && inside(b) && inside(c))) {
      tail -= 3
      offset = tail
    }
    else head += 3
    order[offset] = a
    order[offset + 1] = b
    order[offset + 2] = c
  }
  if (!head || head === src.length || Math.abs(area - (max.x - min.x) * (max.z - min.z)) > .001) {
    shells.set(body, body)
    return body
  }
  const shell = new BufferGeometry()
  for (const [key, attr] of Object.entries(body.attributes)) shell.setAttribute(key, attr)
  shell.setIndex(new BufferAttribute(order, 1))
  shellCounts.set(shell, head)
  shells.set(body, shell)
  return shell
}

export function upright(matrix: Matrix4) {
  const m = matrix.elements
  return m[5] === 1 && !m[1] && !m[9] && !m[4] && !m[6]
}
