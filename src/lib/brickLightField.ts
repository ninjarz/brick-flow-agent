import type { BrickBounds } from './ldrawBounds'
import { brickById, colorOpacity } from '../data/basicBricks'
import { footprintToWorld } from './brickUnits'
import type { PlacedBrick } from '../types/bricks'
import { sunDirection } from './sceneLighting'

// A world-aligned light probe per stud, not per polygon. Even a full-size
// level shares one <= 2 MiB RG8 texture. Large/sparse imports fall back to
// the existing sky and ground shadow rather than losing local resolution.
const padding = 2
const maxAxis = 256
const maxCells = 1024 * 1024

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

export const bakeBrickLightField = (bounds: BrickBounds[], directional: boolean, soft = false) => {
  if (!bounds.length) return
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, top = 0
  for (const b of bounds) {
    minX = Math.min(minX, Math.floor(b.minX))
    minZ = Math.min(minZ, Math.floor(b.minZ))
    maxX = Math.max(maxX, Math.ceil(b.maxX))
    maxZ = Math.max(maxZ, Math.ceil(b.maxZ))
    top = Math.max(top, b.maxY)
  }
  const width = maxX - minX + padding * 2
  const depth = maxZ - minZ + padding * 2
  const layer = width * depth
  const dy = (Math.ceil(top / .4) + padding * 2) * layer > maxCells ? .8 : .4
  const height = Math.ceil(top / dy) + padding * 2
  if (!Number.isFinite(layer * height) || Math.max(width, depth, height) > maxAxis ||
      height * layer > maxCells || top <= 0) return

  const originX = minX - padding, originZ = minZ - padding
  const data = new Uint8Array(layer * height * 2)
  let writes = 0
  for (const b of bounds) {
    const x0 = Math.round(b.minX - originX), x1 = Math.max(x0 + 1, Math.round(b.maxX - originX))
    const z0 = Math.round(b.minZ - originZ), z1 = Math.max(z0 + 1, Math.round(b.maxZ - originZ))
    const y0 = Math.max(0, Math.round(b.minY / dy)) + padding
    const y1 = Math.max(y0 + 1, Math.round(b.maxY / dy) + padding)
    writes += (y1 - y0) * (z1 - z0) * (x1 - x0)
    if (writes > maxCells * 2) return
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
      const row = z * width + y * layer
      for (let x = x0; x < x1; x++) data[(row + x) * 2] = 255
    }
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
  if (soft) softenProbes(data, width, depth, height)
  return { data, width, depth, height, originX, originZ, dy, originY: -padding * dy }
}

export const getBrickLightField = (bricks: PlacedBrick[], directional: boolean, soft = false) => {
  if (bricks.length > 16_384) return
  const opaque: BrickBounds[] = []
  for (const { brickId, color, pose } of bricks) {
    const definition = brickById.get(brickId)
    if (!definition || colorOpacity[color] < 1) continue
    // Use nominal body dimensions: a row of studs is not a solid wall.
    const { width, height, depth } = footprintToWorld(definition, pose.rotationQuarterTurns,
      pose.verticalQuarterTurns, pose.rollQuarterTurns, pose.orientationMatrix)
    const { xStud: minX, yStud: minY, zStud: minZ } = pose
    opaque.push({ minX, minY, minZ, maxX: minX + width, maxY: minY + height, maxZ: minZ + depth })
  }
  return bakeBrickLightField(opaque, directional, soft)
}
