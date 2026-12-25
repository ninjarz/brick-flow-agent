import { getBrickBounds } from './planUtils'
import type { NightLightSource } from './sceneNightLights'
import type { PlacedBrick } from '../types/bricks'

export type SceneWeatherMode = 'clear' | 'rain' | 'petals' | 'snow'
export const sceneWeatherModes: readonly SceneWeatherMode[] = ['clear', 'rain', 'petals', 'snow']

export type SmokeAnchor = {
  x: number
  y: number
  z: number
  scale: number
  phase: number
}

export type FishAnchor = {
  x: number
  y: number
  z: number
  radius: number
  speed: number
  phase: number
  tintIndex: number
}

export type BirdAnchor = {
  centerX: number
  centerZ: number
  altitude: number
  orbitRadius: number
  speed: number
  phase: number
  scale: number
  direction: 1 | -1
}

export type EaveAnchor = {
  x: number
  y: number
  z: number
  phase: number
}

export type AmbientLifeAnchors = {
  smoke: SmokeAnchor[]
  fish: FishAnchor[]
  birds: BirdAnchor[]
  eaves: EaveAnchor[]
}

const MAX_SMOKE_ANCHORS = 14
const MAX_FISH_ANCHORS = 26
const MAX_BIRD_ANCHORS = 20
const MAX_EAVE_ANCHORS = 48

const WATER_COLORS = new Set(['blue', 'trans-blue', 'light-blue'])

const hash01 = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return s - Math.floor(s)
}

/**
 * Extracts deterministic, scene-adaptive anchors for subtle ambient wildlife:
 * - Chimney / incense smoke plumes above tall structures & hearths
 * - Koi fish swimming strictly inside clustered low water tiles
 * - High-altitude gliding bird flocks circling the diorama
 */
export function extractAmbientLifeAnchors(
  bricks: readonly PlacedBrick[],
  nightLights: readonly NightLightSource[] = [],
  boundsCenter: { x: number; z: number; span: number } = { x: 0, z: 0, span: 60 },
): AmbientLifeAnchors {
  const smoke: SmokeAnchor[] = []
  const fish: FishAnchor[] = []
  const birds: BirdAnchor[] = []
  const eaves: EaveAnchor[] = []

  if (bricks.length === 0) {
    return { smoke, fish, birds, eaves }
  }

  // 1. Collect chimney / hearth / temple roof smoke points spaced >= 22 studs apart.
  const smokeCandidates: Array<{ x: number; y: number; z: number; priority: number }> = []
  for (const lamp of nightLights) {
    if (lamp.kind === 'hearth') {
      smokeCandidates.push({ x: lamp.x, y: lamp.y + 1.8, z: lamp.z, priority: 3 })
    }
  }

  // Also sample tall roof peaks / courtyard chimneys from coarse 16x16 XZ cells,
  // plus gather low horizontal blue water tiles for fish pools in the same single pass.
  const roofGrid = new Map<string, { x: number; y: number; z: number }>()
  const eaveGrid = new Map<string, { x: number; y: number; z: number }>()
  const waterCells = new Map<string, { sumX: number; sumZ: number; maxY: number; area: number; count: number }>()

  for (let i = 0; i < bricks.length; i += 1) {
    const brick = bricks[i]
    const b = getBrickBounds(brick)
    if (!b) continue
    const cx = (b.minX + b.maxX) * 0.5
    const cz = (b.minZ + b.maxZ) * 0.5

    if (b.maxY >= 6.5) {
      const gx = Math.floor(cx / 20)
      const gz = Math.floor(cz / 20)
      const key = `${gx}:${gz}`
      const prev = roofGrid.get(key)
      if (!prev || b.maxY > prev.y) {
        roofGrid.set(key, { x: cx, y: b.maxY, z: cz })
      }
    }

    if (b.minY >= 3.2 && b.maxY <= 16 && (brick.brickId.includes('slope') || brick.brickId.includes('roof') || brick.brickId.includes('plate'))) {
      const ex = Math.floor(cx / 10)
      const ez = Math.floor(cz / 10)
      const eKey = `${ex}:${ez}`
      const prevEave = eaveGrid.get(eKey)
      if (!prevEave || b.minY > prevEave.y) {
        eaveGrid.set(eKey, { x: cx, y: b.minY, z: cz })
      }
    }

    if (WATER_COLORS.has(brick.color) && b.maxY <= 2.4 && b.maxY >= -0.2) {
      const area = Math.max(1, (b.maxX - b.minX) * (b.maxZ - b.minZ))
      const wx = Math.floor(cx / 6)
      const wz = Math.floor(cz / 6)
      const key = `${wx}:${wz}`
      const cell = waterCells.get(key)
      if (cell) {
        cell.sumX += cx * area
        cell.sumZ += cz * area
        if (b.maxY > cell.maxY) cell.maxY = b.maxY
        cell.area += area
        cell.count += 1
      } else {
        waterCells.set(key, { sumX: cx * area, sumZ: cz * area, maxY: b.maxY, area, count: 1 })
      }
    }
  }

  for (const peak of roofGrid.values()) {
    smokeCandidates.push({ x: peak.x, y: peak.y + 0.6, z: peak.z, priority: 1 + Math.min(1.5, peak.y / 20) })
  }
  smokeCandidates.sort((a, b) => b.priority - a.priority || a.x - b.x || a.z - b.z)

  const minSmokeSpacingSq = 24 * 24
  for (let i = 0; i < smokeCandidates.length && smoke.length < MAX_SMOKE_ANCHORS; i += 1) {
    const cand = smokeCandidates[i]
    let tooClose = false
    for (let j = 0; j < smoke.length; j += 1) {
      const dx = cand.x - smoke[j].x
      const dz = cand.z - smoke[j].z
      if (dx * dx + dz * dz < minSmokeSpacingSq) {
        tooClose = true
        break
      }
    }
    if (!tooClose) {
      const idx = smoke.length
      smoke.push({
        x: cand.x,
        y: cand.y,
        z: cand.z,
        scale: 0.85 + hash01(idx * 7.3 + cand.x) * 0.45,
        phase: hash01(idx * 13.7 + cand.z) * Math.PI * 2,
      })
    }
  }

  // 2. Place koi fish only in clustered water tiles (ponds/canals with >= 10 sq studs in 6x6 cell).
  const densePools: Array<{ x: number; y: number; z: number; area: number; neighbors: number }> = []
  for (const [key, cell] of waterCells) {
    if (cell.area < 10) continue
    const [wx, wz] = key.split(':').map(Number)
    let neighbors = 0
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        if (dx === 0 && dz === 0) continue
        if ((waterCells.get(`${wx + dx}:${wz + dz}`)?.area ?? 0) >= 6) neighbors += 1
      }
    }
    densePools.push({
      x: cell.sumX / cell.area,
      y: cell.maxY,
      z: cell.sumZ / cell.area,
      area: cell.area,
      neighbors,
    })
  }
  densePools.sort((a, b) => (b.neighbors * 12 + b.area) - (a.neighbors * 12 + a.area) || a.x - b.x)

  const minFishSpacingSq = 4.5 * 4.5
  for (let i = 0; i < densePools.length && fish.length < MAX_FISH_ANCHORS; i += 1) {
    const pool = densePools[i]
    let nearCount = 0
    for (let j = 0; j < fish.length; j += 1) {
      const dx = pool.x - fish[j].x
      const dz = pool.z - fish[j].z
      if (dx * dx + dz * dz < minFishSpacingSq) nearCount += 1
    }
    if (nearCount >= 2) continue
    const fishPerPool = pool.neighbors >= 3 ? 2 : 1
    for (let f = 0; f < fishPerPool && fish.length < MAX_FISH_ANCHORS; f += 1) {
      const idx = fish.length
      fish.push({
        x: pool.x + (hash01(idx * 3.1 + 1.2) - 0.5) * 1.1,
        y: pool.y + 0.035,
        z: pool.z + (hash01(idx * 5.7 + 2.4) - 0.5) * 1.1,
        radius: 0.9 + Math.min(1.6, pool.neighbors * 0.24) + hash01(idx * 9.1) * 0.45,
        speed: (0.28 + hash01(idx * 11.3) * 0.22) * (idx % 2 === 0 ? 1 : -1),
        phase: hash01(idx * 17.9) * Math.PI * 2,
        tintIndex: idx % 3,
      })
    }
  }

  // 3. Create 3-4 graceful high-altitude gliding bird flocks around the scene skyline.
  const span = Math.max(36, boundsCenter.span)
  const flockCount = span > 100 ? 4 : 3
  const birdsPerFlock = Math.floor(MAX_BIRD_ANCHORS / flockCount)
  for (let fl = 0; fl < flockCount; fl += 1) {
    const angle = (fl / flockCount) * Math.PI * 2 + 0.45
    const offsetDist = span * (0.14 + hash01(fl * 6.7) * 0.22)
    const flockCenterX = boundsCenter.x + Math.cos(angle) * offsetDist
    const flockCenterZ = boundsCenter.z + Math.sin(angle) * offsetDist
    const baseAltitude = 24 + hash01(fl * 9.3 + 4.1) * 18
    const baseRadius = Math.min(68, Math.max(16, span * (0.18 + hash01(fl * 4.3) * 0.14)))
    const baseSpeed = 0.095 + hash01(fl * 8.1) * 0.045
    const direction: 1 | -1 = fl % 2 === 0 ? 1 : -1
    const basePhase = hash01(fl * 15.2) * Math.PI * 2
    for (let bIdx = 0; bIdx < birdsPerFlock && birds.length < MAX_BIRD_ANCHORS; bIdx += 1) {
      const s = fl * 10 + bIdx
      birds.push({
        centerX: flockCenterX + (hash01(s * 2.3) - 0.5) * 6,
        centerZ: flockCenterZ + (hash01(s * 4.7) - 0.5) * 6,
        altitude: baseAltitude + (hash01(s * 6.1) - 0.5) * 3.8,
        orbitRadius: baseRadius + (hash01(s * 7.9) - 0.5) * 4.5,
        speed: baseSpeed * (0.94 + hash01(s * 3.7) * 0.12),
        phase: basePhase + bIdx * 0.14 + hash01(s * 5.3) * 0.08,
        scale: 0.78 + hash01(s * 11.1) * 0.42,
        direction,
      })
    }
  }

  const eaveCandidates = Array.from(eaveGrid.values())
  const eaveStride = Math.max(1, Math.floor(eaveCandidates.length / MAX_EAVE_ANCHORS))
  for (let i = 0; i < eaveCandidates.length && eaves.length < MAX_EAVE_ANCHORS; i += eaveStride) {
    const cand = eaveCandidates[i]
    eaves.push({
      x: cand.x,
      y: cand.y,
      z: cand.z,
      phase: hash01(i * 11.7 + cand.x * 0.37) * 10,
    })
  }

  return { smoke, fish, birds, eaves }
}
