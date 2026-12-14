import type { PlacedBrick } from '../types/bricks'
import { isWorldCoordinate, worldWalkingStepStuds } from './worldCoordinates'
import { THIRD_PERSON_RADIUS as playerRadius } from './worldPlayerDimensions'
import { createWorldObstacleIndex, queryWorldObstacleBounds } from './worldObstacleIndex'

export type SceneCheckpoint = {
  id: string
  x: number
  z: number
  /** Omit to follow the floor. Specify a height to require this exact landing. */
  y?: number
  nameZh?: string
  nameEn?: string
}
export type SceneRouteOptions = { width?: number; height?: number }
type Location = { x: number; y: number; z: number; brickId?: string }
type Failure = Location & {
  from: string
  to: string
  reason: 'invalid-route' | 'invalid-checkpoint' | 'diagonal' | 'too-long' | 'blocked' | 'headroom' | 'drop' | 'floor-mismatch'
}
export type SceneRouteReport = {
  valid: boolean
  lengthStuds: number
  maxStepStuds: number
  /** Null on open ground. The bottleneck is the lowest clearance along the corridor. */
  minHeadroomStuds: number | null
  bottleneck?: Location
  failure?: Failure
  checkpoints: (SceneCheckpoint & { y: number })[]
}

const EPS = 1e-4
const rounded = (n: number) => Math.round(n * 10000) / 10000
const validPoint = (p: SceneCheckpoint) => (
  p && typeof p.id === 'string' && p.id.length > 0 && p.id.length <= 128 &&
  Number.isInteger(p.x) && isWorldCoordinate(p.x) && Number.isInteger(p.z) && isWorldCoordinate(p.z) &&
  (p.y === undefined || (isWorldCoordinate(p.y) && p.y >= 0))
)

/**
 * Check the authored corridor, not an alternate path around a locked gate.
 * Build once per visible brick set. This uses the world's obstacle bounds,
 * including open voxel doors and the stud-free top of a LEGO floor. Angled
 * parts are treated conservatively as boxes. No jumping or one-way drops.
 */
export const createSceneRouteValidator = (bricks: PlacedBrick[]) => {
  const index = createWorldObstacleIndex(bricks)
  return (points: readonly SceneCheckpoint[], { width = 2, height = 5.5 }: SceneRouteOptions = {}): SceneRouteReport => {
    const report: SceneRouteReport = {
      valid: false, lengthStuds: 0, maxStepStuds: 0, minHeadroomStuds: null, checkpoints: [],
    }
    const fail = (reason: Failure['reason'], i: number, { x = 0, y = 0, z = 0, brickId }: Partial<Location> = {}) => ({
      ...report,
      failure: { reason, from: points[i - 1]?.id ?? '', to: points[i]?.id ?? '', x, y, z, ...(brickId ? { brickId } : {}) },
    })
    if (points.length < 2 || points.length > 128 || !Number.isFinite(width) || !Number.isFinite(height)
      || width < 1 || width > 12 || height < 1 || height > 16) {
      return fail('invalid-route', 0)
    }
    for (const [i, point] of points.entries()) {
      if (!validPoint(point)) return fail('invalid-checkpoint', i)
      if (i === 0) continue
      const dx = point.x - points[i - 1].x
      const dz = point.z - points[i - 1].z
      if (dx && dz) return fail('diagonal', i, point)
      if (!dx && !dz) return fail('invalid-checkpoint', i, point)
      report.lengthStuds += Math.abs(dx) + Math.abs(dz)
      if (report.lengthStuds > 4096) return fail('too-long', i, point)
    }

    let y = points[0].y ?? 0
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]
      const b = points[i]
      const dx = Math.sign(b.x - a.x)
      const dz = Math.sign(b.z - a.z)
      const steps = (Math.abs(b.x - a.x) + Math.abs(b.z - a.z)) * 2
      // Probe on edges AND between studs, including both faces of each turn.
      // The transverse span is the requested clear lane; the longitudinal
      // span uses player radius so stairs aren't treated as a single tall wall.
      const rx = dx ? playerRadius : width / 2
      const rz = dz ? playerRadius : width / 2
      for (let n = 0; n <= steps; n++) {
        const x = a.x + dx * n / 2
        const z = a.z + dz * n / 2
        const nearby = queryWorldObstacleBounds(index, {
          minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz,
        }).filter(box => box.minX < x + rx - EPS && box.maxX > x - rx + EPS &&
          box.minZ < z + rz - EPS && box.maxZ > z - rz + EPS)

        // Nearest reachable surface from the current floor, never the roof
        // above it. Ground is always at zero, as in third-person movement.
        let floor = 0
        let highest = 0
        for (const box of nearby) {
          if (box.maxY > y + worldWalkingStepStuds + EPS) continue
          highest = Math.max(highest, box.maxY)
          if (box.minX < x + playerRadius && box.maxX > x - playerRadius &&
              box.minZ < z + playerRadius && box.maxZ > z - playerRadius) {
            floor = Math.max(floor, box.maxY)
          }
        }
        if (y - floor > worldWalkingStepStuds + EPS || highest - floor > worldWalkingStepStuds + EPS) {
          return fail('drop', i, { x, y, z })
        }
        // Above a single step, ground cannot support a walker at the sides.
        // Check the union of tread spans so a one-stud beam cannot pass as
        // a wider bridge just because the centreline happens to be supported.
        if (highest > worldWalkingStepStuds + EPS) {
          const low = dx ? 'minZ' : 'minX'
          const high = dx ? 'maxZ' : 'maxX'
          const center = dx ? z : x
          let edge = center - width / 2
          const treads = nearby.filter(box => box.maxY >= highest - worldWalkingStepStuds - EPS && box.maxY <= highest)
          for (const box of treads.sort((a, b) => a[low] - b[low])) {
            if (box[low] > edge + EPS) break
            edge = Math.max(edge, box[high])
          }
          if (edge < center + width / 2 - EPS) return fail('drop', i, { x, y: floor, z })
        }
        if (i !== 1 || n !== 0) report.maxStepStuds = Math.max(report.maxStepStuds, rounded(Math.abs(floor - y)))
        y = rounded(floor)

        for (const box of nearby) {
          if (box.maxY <= highest + EPS) continue
          const clearance = rounded(Math.max(0, box.minY - highest))
          if (report.minHeadroomStuds === null || clearance < report.minHeadroomStuds) {
            report.minHeadroomStuds = clearance
            report.bottleneck = { x, y, z, brickId: box.brickId }
          }
          if (clearance < height - EPS) {
            return fail(clearance === 0 ? 'blocked' : 'headroom', i, { x, y, z, brickId: box.brickId })
          }
        }
        if (n === 0 || n === steps) {
          const point = n === 0 ? a : b
          if (point.y !== undefined && Math.abs(point.y - y) > EPS) return fail('floor-mismatch', i, { x, y, z })
          if (n !== 0 || i === 1) report.checkpoints.push({ ...point, y })
        }
      }
    }
    return { ...report, valid: true }
  }
}

export const validateSceneRoute = (bricks: PlacedBrick[], points: readonly SceneCheckpoint[], options?: SceneRouteOptions) =>
  createSceneRouteValidator(bricks)(points, options)
