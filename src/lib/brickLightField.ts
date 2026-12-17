import type { BrickBounds } from './ldrawBounds'
import { brickById, colorOpacity } from '../data/basicBricks'
import { footprintToWorld, getBrickWorldFrame } from './brickUnits'
import type { PlacedBrick } from '../types/bricks'
import { sunDirection } from './sceneLighting'

// A world-aligned light probe per stud, not per polygon. Even a full-size
// level shares one <= 2 MiB RG8 texture. Large/sparse imports fall back to
// the existing sky and ground shadow rather than losing local resolution.
const padding = 2
const maxAxis = 256
const maxCells = 1024 * 1024

// The small round lights and flame cones use amber glass. Flat glazing,
// stained windows and ordinary orange plastic are not light sources.
export const isWarmLamp = ({ brickId, color }: Pick<PlacedBrick, 'brickId' | 'color'>) =>
  (color === 'trans-orange' || color === 'trans-yellow')
  && (brickId === 'cone-1x1-stop' || brickId === 'brick-round-1x1' || brickId === 'brick-round-2x2-axle')

type Lamp = { x: number; y: number; z: number }
const maxLamps = 32
const lampRadius = 4

// Blend neighbouring probes once when the model geometry changes, not once
// per shaded pixel. Same texture shape and same single GPU sample as before.
const softenProbes = (data: Uint8Array, width: number, depth: number, height: number) => {
  const scratch = new Uint8Array(data.length)
  const layer = width * depth
  const pass = (input: Uint8Array, output: Uint8Array, stride: number, axis: 0 | 1 | 2) => {
    const limit = (axis === 0 ? width : axis === 1 ? depth : height) - 1
    const offset = stride * 2
    for (let y = 0; y < height; y++) for (let z = 0; z < depth; z++) {
      let i = (y * layer + z * width) * 2
      for (let x = 0; x < width; x++, i += 2) {
        const coordinate = axis === 0 ? x : axis === 1 ? z : y
        const a = coordinate > 0 ? i - offset : i
        const b = coordinate < limit ? i + offset : i
        output[i] = (input[a] + 2 * input[i] + input[b] + 2) >> 2
        output[i + 1] = (input[a + 1] + 2 * input[i + 1] + input[b + 1] + 2) >> 2
      }
    }
  }
  pass(data, scratch, 1, 0)
  pass(scratch, data, width, 1)
  pass(data, scratch, layer, 2)
  data.set(scratch)
}

export const bakeBrickLightField = (bounds: BrickBounds[], directional: boolean, soft = false, lamps: Lamp[] = []) => {
  if (!bounds.length) return
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, top = 0
  for (const b of bounds) {
    minX = Math.min(minX, Math.floor(b.minX))
    minZ = Math.min(minZ, Math.floor(b.minZ))
    maxX = Math.max(maxX, Math.ceil(b.maxX))
    maxZ = Math.max(maxZ, Math.ceil(b.maxZ))
    top = Math.max(top, b.maxY)
  }
  const warm = !directional && lamps.length > 0 && lamps.length <= maxLamps
  const dimensions = () => {
    const width = maxX - minX + padding * 2
    const depth = maxZ - minZ + padding * 2
    const layer = width * depth
    const dy = (Math.ceil(top / .4) + padding * 2) * layer > maxCells ? .8 : .4
    const height = Math.ceil(top / dy) + padding * 2
    return { width, depth, layer, dy, height }
  }
  const world = dimensions()
  // Wide worlds can exceed the global contact-probe budget. Keep contact
  // disabled there; crop just the bounce to the occupied lamp region, so
  // adding one torch never changes the contrast of the rest of the map.
  const cropped = warm && (world.height * world.layer > maxCells ||
    Math.max(world.width, world.depth, world.height) > maxAxis)
  if (cropped) {
    minX = Math.floor(Math.min(...lamps.map(l => l.x))) - lampRadius
    minZ = Math.floor(Math.min(...lamps.map(l => l.z))) - lampRadius
    maxX = Math.ceil(Math.max(...lamps.map(l => l.x))) + lampRadius
    maxZ = Math.ceil(Math.max(...lamps.map(l => l.z))) + lampRadius
    top = Math.max(...lamps.map(l => l.y)) + lampRadius
  }
  const { width, depth, layer, dy, height } = cropped ? dimensions() : world
  if (!Number.isFinite(layer * height) || Math.max(width, depth, height) > maxAxis ||
      height * layer > maxCells || top <= 0) return

  const originX = minX - padding, originZ = minZ - padding
  const data = new Uint8Array(layer * height * 2)
  let writes = 0
  for (const b of bounds) {
    if (cropped && (b.maxX <= minX || b.minX >= maxX || b.maxZ <= minZ || b.minZ >= maxZ || b.minY >= top)) continue
    const x0 = Math.max(0, Math.round(b.minX - originX))
    const z0 = Math.max(0, Math.round(b.minZ - originZ))
    const y0 = Math.max(0, Math.round(b.minY / dy)) + padding
    const x1 = Math.min(width, Math.max(x0 + 1, Math.round(b.maxX - originX)))
    const z1 = Math.min(depth, Math.max(z0 + 1, Math.round(b.maxZ - originZ)))
    const y1 = Math.min(height, Math.max(y0 + 1, Math.round(b.maxY / dy) + padding))
    writes += (y1 - y0) * (z1 - z0) * (x1 - x0)
    if (writes > maxCells * 2) return
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
      const row = z * width + y * layer
      for (let x = x0; x < x1; x++) data[(row + x) * 2] = 255
    }
  }

  const field = { data, width, depth, height, originX, originZ, dy, originY: -padding * dy, warm }
  if (cropped) {
    for (const lamp of lamps) bakeLamp(field, lamp)
    // Occupancy is only used to stop the light, not as ambient occlusion.
    for (let i = 0; i < data.length; i += 2) data[i] = 0
    return field
  }

  // Go down one layer at a time. Channel R: contact with surrounding solids.
  // A single planar neighbour is unoccluded; 255 is reserved for solid cells.
  // G: west sun visibility, only for maps without real shadow maps. Use the
  // same oblique projection as the ground and let light through open doors.
  const shiftX = -dy * sunDirection.x / sunDirection.y
  const shiftZ = -dy * sunDirection.z / sunDirection.y
  const sunWidth = width + Math.ceil(shiftX * height)
  const sunlight = directional ? new Uint8Array(sunWidth * (depth - Math.floor(shiftZ * height))) : undefined
  for (let y = height - 2; y >= 1; y--) {
    const shift = Math.round(y * shiftX) + Math.round((y - height) * shiftZ) * sunWidth
    for (let z = 1; z < depth - 1; z++) {
      let i = (z * width + y * layer + 1) * 2
      let shadow = shift + z * sunWidth + 1
      for (let x = 1; x < width - 1; x++, i += 2, shadow++) {
        if (data[i] === 255) {
          if (sunlight) {
            // For the soft variant curved faces may sample inside their
            // nominal bounds. Let an occupied probe inherit the light above
            // it before stamping its own shadow, instead of leaking light.
            if (soft) data[i + 1] = sunlight[shadow]
            sunlight[shadow] = 255
          }
          continue
        }
        const faces = Number(data[i - 2] === 255) + Number(data[i + 2] === 255)
          + Number(data[i - 2 * width] === 255) + Number(data[i + 2 * width] === 255)
          + Number(data[i - 2 * layer] === 255) + Number(data[i + 2 * layer] === 255)
        if (faces > 1) data[i] = Math.min(245, (faces - 1) * 112)
        if (sunlight) data[i + 1] = sunlight[shadow]
      }
    }
  }
  if (warm) for (const lamp of lamps) bakeLamp(field, lamp)
  if (soft) softenProbes(data, width, depth, height)
  return field
}

// Real shadow maps leave G free. Bake a short, smoothly fading bounce into
// that channel once; the material still does a single trilinear lookup.
// Use the strongest contributor so touching coals do not blow out the stone.
function bakeLamp(field: NonNullable<ReturnType<typeof bakeBrickLightField>>, lamp: Lamp) {
  const { data, width, depth, height, originX, originY, originZ, dy } = field
  const lx = lamp.x - originX, ly = (lamp.y - originY) / dy, lz = lamp.z - originZ
  if (lx < 0 || lx >= width || ly < 0 || ly >= height || lz < 0 || lz >= depth) return
  const index = (x: number, y: number, z: number) => ((y * depth + z) * width + x) * 2
  const radius = lampRadius
  const yMax = Math.min(height, Math.ceil(ly + radius / dy))
  const xMax = Math.min(width, Math.ceil(lx + radius))
  const zMax = Math.min(depth, Math.ceil(lz + radius))
  for (let y = Math.max(0, Math.floor(ly - radius / dy)); y < yMax; y++) {
    const vy = y + .5 - ly
    for (let z = Math.max(0, Math.floor(lz - radius)); z < zMax; z++) {
      const vz = z + .5 - lz
      for (let x = Math.max(0, Math.floor(lx - radius)); x < xMax; x++) {
        const vx = x + .5 - lx
        const fade = 1 - (vx * vx + vz * vz + vy * vy * dy * dy) / (radius * radius)
        const i = index(x, y, z)
        if (fade <= 0 || data[i] === 255) continue
        const energy = Math.round(255 * fade * fade)
        if (energy <= data[i + 1]) continue
        // Keep the ember inside its chamber. Stop at occupied probes
        // between the source and this sample rather than lighting through walls.
        const steps = Math.ceil(Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vz)))
        let blocked = false
        for (let s = 1; s < steps; s++) {
          const t = s / steps
          if (data[index(Math.floor(lx + vx * t), Math.floor(ly + vy * t), Math.floor(lz + vz * t))] === 255) {
            blocked = true
            break
          }
        }
        if (!blocked) data[i + 1] = energy
      }
    }
  }
}

export const getBrickLightField = (bricks: PlacedBrick[], directional: boolean, soft = false) => {
  if (bricks.length > 16_384) return
  const opaque: BrickBounds[] = []
  const lamps: Lamp[] = []
  for (const brick of bricks) {
    const { brickId, color, pose } = brick
    const definition = brickById.get(brickId)
    if (!definition) continue
    if (colorOpacity[color] < 1) {
      if (!directional && lamps.length <= maxLamps && isWarmLamp(brick)) {
        lamps.push(getBrickWorldFrame(definition, pose))
      }
      continue
    }
    // Use nominal body dimensions: a row of studs is not a solid wall.
    const { width, height, depth } = footprintToWorld(definition, pose.rotationQuarterTurns,
      pose.verticalQuarterTurns, pose.rollQuarterTurns, pose.orientationMatrix)
    const { xStud: minX, yStud: minY, zStud: minZ } = pose
    opaque.push({ minX, minY, minZ, maxX: minX + width, maxY: minY + height, maxZ: minZ + depth })
  }
  return bakeBrickLightField(opaque, directional, soft, lamps)
}
