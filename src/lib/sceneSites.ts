import { parseSceneArchitectureSpec, prepareSceneArchitecture, sceneCompileSchema, scenePlotLimits } from './sceneArchitecture'
import { placeModule } from './semanticArchitecture/placeInScene'

const { additions, ...sceneFields } = sceneCompileSchema.properties
const { id, intent, scale, palette, rotation, x, z } = additions.items.properties
const buildingFields = {
  id: { ...id, description: 'Unique ID for this addition. Omit to allocate an unused ID.' },
  intent, scale, palette,
  rotation: { type: 'integer', enum: rotation.enum, description: 'Quarter turns from +Z. Omit to orient toward the target.' },
}
export const sceneSitesSchema = {
  type: 'object',
  properties: {
    ...sceneFields, additions: { ...additions, maxItems: additions.maxItems - 1 },
    building: { type: 'object', properties: buildingFields, required: ['intent'], additionalProperties: false },
    maxDistanceStuds: {
      type: 'number', exclusiveMinimum: 0, maximum: 512,
      description: 'Optional straight-line limit from the target to the center of the front edge, not a path length.',
    },
    near: {
      description: 'Exact structure, protected point or route checkpoint ID, or {x,z} in studs. Defaults to the map center.',
      anyOf: [
        { type: 'string', minLength: 1, maxLength: 128 },
        { type: 'object', properties: { x: { ...x, type: 'number' }, z: { ...z, type: 'number' } },
          required: ['x', 'z'], additionalProperties: false },
      ],
    },
  },
  required: ['scene', 'building'], additionalProperties: false,
} as const

type Prepared = ReturnType<typeof prepareSceneArchitecture>
type Point = { x: number; z: number }
type Rect = { minX: number; minZ: number; maxX: number; maxZ: number }
type Rotation = typeof rotation.enum[number]
const center = (b: Rect) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 })
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function locate(near: unknown, base: Prepared): Point & { id?: string } {
  if (near === undefined) return center(base.originalBounds)
  if (typeof near === 'string' && near.length && near.length <= 128) {
    const { report } = base.compiled
    const structure = report.structures.find(item => item.id === near)
    if (structure?.bounds) return { id: near, ...center(structure.bounds) }
    const points = [...report.protectedPoints, ...report.routes.flatMap(route => route.checkpoints)]
      .filter(p => p.id === near)
    const first = points[0]
    if (first && points.every(p => p.x === first.x && p.z === first.z)) {
      return { id: near, x: first.x, z: first.z }
    }
    throw new Error('Unknown or ambiguous landmark. Choose an exact ID from inspect_scene_architecture for this edition.')
  }
  if (isObject(near) && Object.keys(near).every(key => key === 'x' || key === 'z')
      && typeof near.x === 'number' && near.x >= x.minimum && near.x <= x.maximum
      && typeof near.z === 'number' && near.z >= z.minimum && near.z <= z.maximum) {
    return { x: near.x, z: near.z }
  }
  throw new Error('near must be a landmark ID or a bounded {x,z} point in studs.')
}

/**
 * Conservative horizontal prefilter, not an alternative validator. Rasterize
 * once, including hidden parts, whole prior additions, trigger envelopes and
 * route lanes. The summed-area table answers each rectangle query in O(1).
 */
function freeSpace(base: Prepared, target: Point) {
  const { report } = base.compiled
  const x0 = x.minimum - 2, z0 = z.minimum - 2
  const stride = x.maximum + 3 - x0, rows = z.maximum + 3 - z0
  const sums = new Int32Array(stride * rows)
  const index = (u: number, v: number) => (v - z0) * stride + u - x0
  function reserve({ minX, maxX, minZ, maxZ }: Rect) {
    const left = Math.max(x0, Math.floor(minX)), right = Math.min(x.maximum + 2, Math.ceil(maxX))
    if (left >= right) return
    const bottom = Math.min(z.maximum + 2, Math.ceil(maxZ))
    for (let v = Math.max(z0, Math.floor(minZ)); v < bottom; v++) {
      sums.fill(1, index(left + 1, v + 1), index(right + 1, v + 1))
    }
  }
  const surround = (p: Point, radius: number) => reserve({
    minX: p.x - radius, maxX: p.x + radius, minZ: p.z - radius, maxZ: p.z + radius,
  })
  for (const item of base.reservations) reserve(item.bounds)
  for (const p of [...report.protectedPoints, target]) surround(p, scenePlotLimits.plotClearance)
  for (const { shape } of report.protectedAreas) {
    if (shape.kind === 'box') reserve(shape)
    if (shape.kind === 'circle') surround(shape, shape.radius)
    if (shape.kind === 'structure') {
      const b = report.structures.find(item => item.id === shape.structureId)?.bounds
      const pad = Math.max(0, shape.padding ?? 0)
      if (b) reserve({ minX: b.minX - pad, maxX: b.maxX + pad, minZ: b.minZ - pad, maxZ: b.maxZ + pad })
    }
  }
  for (const { checkpoints } of report.routes) {
    for (let i = 1; i < checkpoints.length; i++) {
      const a = checkpoints[i - 1], b = checkpoints[i]
      reserve({ minX: Math.min(a.x, b.x) - 1, maxX: Math.max(a.x, b.x) + 1,
        minZ: Math.min(a.z, b.z) - 1, maxZ: Math.max(a.z, b.z) + 1 })
    }
  }
  for (let row = 1; row < rows; row++) {
    for (let col = 1; col < stride; col++) {
      const i = row * stride + col
      sums[i] += sums[i - 1] + sums[i - stride] - sums[i - stride - 1]
    }
  }
  return (left: number, top: number, right: number, bottom: number) =>
    sums[index(right, bottom)] + sums[index(left, top)] === sums[index(left, bottom)] + sums[index(right, top)]
}

const facings = [
  { dx: 0, dz: 1, label: '+Z' }, { dx: -1, dz: 0, label: '-X' },
  { dx: 0, dz: -1, label: '-Z' }, { dx: 1, dz: 0, label: '+X' },
] as const
type Candidate = Rect & { rotation: Rotation; distance: number; score: number; space: boolean }

function shortlist(base: Prepared, building: Parameters<typeof placeModule>[0], target: Point, autoRotate: boolean, maxDistance: number) {
  const free = freeSpace(base, target)
  const b = placeModule({ ...building, rotation: 0 }).bounds
  const w = Math.ceil(b.maxX - b.minX), d = Math.ceil(b.maxZ - b.minZ)
  const { outerMargin } = scenePlotLimits, bounds = base.originalBounds
  const left = Math.max(x.minimum, Math.ceil(bounds.minX - outerMargin))
  const right = Math.min(x.maximum, Math.floor(bounds.maxX + outerMargin))
  const top = Math.max(z.minimum, Math.ceil(bounds.minZ - outerMargin))
  const bottom = Math.min(z.maximum, Math.floor(bounds.maxZ + outerMargin))
  const best = new Map<string, Candidate>()
  for (const turn of rotation.enum) {
    if (!autoRotate && turn !== building.rotation) continue
    const { dx, dz } = facings[turn]
    const width = turn % 2 ? d : w, depth = turn % 2 ? w : d
    // Reserve a two-stud landing at the entrance, and at both ends of a gate.
    const clearDoor = (cx: number, cz: number, side: number) => {
      const px = cx + side * dx * (width / 2 + 1), pz = cz + side * dz * (depth / 2 + 1)
      return free(Math.floor(px) - 1, Math.floor(pz) - 1, Math.ceil(px) + 1, Math.ceil(pz) + 1)
    }
    for (let u = left; u + width <= right; u++) {
      for (let v = top; v + depth <= bottom; v++) {
        if (!free(u, v, u + width, v + depth)) continue
        const cx = u + width / 2, cz = v + depth / 2
        if (!clearDoor(cx, cz, 1) || (building.intent === 'gate' && !clearDoor(cx, cz, -1))) continue
        const doorX = cx + dx * width / 2, doorZ = cz + dz * depth / 2
        const distance = Math.hypot(target.x - doorX, target.z - doorZ)
        if (distance > maxDistance) continue
        const alignment = (target.x - doorX) * dx + (target.z - doorZ) * dz
        const space = free(u - 1, v - 1, u + width + 1, v + depth + 1)
        const score = distance + (distance - alignment) / 4 + (space ? 0 : 3)
        // Keep one facing per small neighborhood instead of sorting the whole map.
        const key = `${Math.floor(cx / 6)}:${Math.floor(cz / 6)}`
        if (score >= (best.get(key)?.score ?? Infinity)) continue
        best.set(key, { minX: u, minZ: v, maxX: u + width, maxZ: v + depth, rotation: turn, distance, score, space })
      }
    }
  }
  return [...best.values()].sort((a, b) => a.score - b.score || a.minX - b.minX || a.minZ - b.minZ)
}

export function suggestSceneSites(input: unknown) {
  if (!isObject(input)) throw new Error('Expected a scene recipe and building.')
  const { maximum } = sceneSitesSchema.properties.maxDistanceStuds
  const { building, near, maxDistanceStuds = maximum, ...recipe } = input
  if (typeof maxDistanceStuds !== 'number' || !(maxDistanceStuds > 0 && maxDistanceStuds <= maximum)) {
    throw new Error(`Set maxDistanceStuds to a positive number up to ${maximum}, or omit it.`)
  }
  if (!isObject(building) || Object.keys(building).some(key => !Object.hasOwn(buildingFields, key))) {
    throw new Error('Supply building.intent, optionally id, scale, palette and rotation. Do not supply placement coordinates.')
  }
  if (Array.isArray(recipe.additions) && recipe.additions.length >= additions.maxItems) {
    throw new Error('No addition slots left. Remove an existing addition first.')
  }
  const current = parseSceneArchitectureSpec(recipe)
  let next = 1
  while (current.additions.some(a => a.id === `site-${next}`)) next++
  const template = parseSceneArchitectureSpec({
    ...current, additions: [...current.additions, { id: `site-${next}`, ...building, x: 0, z: 0 }],
  }).additions.at(-1)!
  const base = prepareSceneArchitecture(current)
  const target = locate(near, base)
  const alternatives = shortlist(base, template, target, building.rotation === undefined, maxDistanceStuds)
  const tried: Candidate[] = []
  const suggestions = []
  for (const site of alternatives) {
    if (tried.length >= 6 || suggestions.length >= 3) break
    if (tried.some(other => other.minX < site.maxX && site.minX < other.maxX &&
        other.minZ < site.maxZ && site.minZ < other.maxZ)) continue
    tried.push(site)
    const spec = base.tryAddition({ ...template, x: site.minX, z: site.minZ, rotation: site.rotation })
    if (!spec) continue
    suggestions.push({
      addition: spec.additions.at(-1)!, spec, distanceStuds: Number(site.distance.toFixed(1)),
      facing: facings[site.rotation].label,
      reason: template.intent === 'gate' ? 'Clear landings on both sides of the gate.'
        : site.space ? 'Clear entry and at least one stud of space on every side.' : 'Two-stud landing at the entrance.',
    })
  }
  return {
    target, suggestions, routeChecksPerSite: base.compiled.report.routes.length,
    guidance: suggestions.length
      ? 'Alternatives, not cumulative. Pass ONE spec to preview_scene_architecture. Distance is from the front edge center, not a walking path.'
      : 'No site passed this bounded search. Widen or remove maxDistanceStuds, try compact scale or omit rotation.',
  }
}
