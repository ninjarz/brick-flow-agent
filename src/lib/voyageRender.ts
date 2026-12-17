import { Box3, Vector3 } from 'three'
import type { WorldVoyage } from '../types/world'
import type { PlacedBrick } from '../types/bricks'
import type { BrickBounds } from './ldrawBounds'
import { createWorldClearSegmentTest } from './worldSimulation'

export type VoyageLayers = { terrain: PlacedBrick[]; vessel: PlacedBrick[] }
const noVessel: PlacedBrick[] = []
const noIds: readonly string[] = []

/** Worker messages copy the manifest on each simulation tick. Compare its
 * contents, not its array identity. Reuse both render batches while either
 * the visible or the previous (still refining) scene is on screen. */
export function createVoyagePartitioner() {
  const snapshots = new WeakMap<PlacedBrick[], { ids: readonly string[]; layers: VoyageLayers }>()
  return (bricks: PlacedBrick[], ids: readonly string[] = noIds): VoyageLayers => {
    const cached = snapshots.get(bricks)
    if (cached && cached.ids.length === ids.length && ids.every((id, i) => id === cached.ids[i])) return cached.layers
    if (!ids.length) {
      const layers = { terrain: bricks, vessel: noVessel }
      snapshots.set(bricks, { ids, layers })
      return layers
    }
    const manifest = new Set(ids)
    const layers: VoyageLayers = { terrain: [], vessel: [] }
    for (const brick of bricks) (manifest.has(brick.id) ? layers.vessel : layers.terrain).push(brick)
    if (!layers.vessel.length) layers.terrain = bricks
    snapshots.set(bricks, { ids, layers })
    return layers
  }
}

/** Keep the two obstacle indices in their original spaces. Translating a ray
 * is cheaper than rebuilding either index (and leaves no wall at departure). */
export function createVoyageSightTest(layers: VoyageLayers, offset: Vector3, opaque: (brick: PlacedBrick) => boolean) {
  const shoreClear = createWorldClearSegmentTest(layers.terrain.filter(opaque))
  if (!layers.vessel.length) return shoreClear
  const hullClear = createWorldClearSegmentTest(layers.vessel.filter(opaque))
  const a = new Vector3(), b = new Vector3()
  const clear: typeof shoreClear = (from, to) => shoreClear(from, to)
    && hullClear(a.copy(from).sub(offset), b.copy(to).sub(offset))
  return clear
}

/** Orbit/zoom pick against world AABBs, not Three's raycaster. Only update
 * the vessel boxes as the hull moves; never translate the cached CAD bounds. */
export function createVoyageOrbitBounds({ terrain, vessel }: VoyageLayers, boundsFor: (brick: PlacedBrick) => BrickBounds | undefined) {
  const boxes = (bricks: PlacedBrick[]) => bricks.flatMap(brick => {
    const b = boundsFor(brick)
    return b ? [new Box3(new Vector3(b.minX, b.minY, b.minZ), new Vector3(b.maxX, b.maxY, b.maxZ))] : []
  })
  const bounds = boxes(terrain)
  const start = bounds.length
  const local = boxes(vessel)
  for (const box of local) bounds.push(box.clone())
  const last = new Vector3()
  return {
    bounds,
    move(offset: Vector3) {
      if (last.equals(offset)) return
      last.copy(offset)
      for (let i = 0; i < local.length; i++) bounds[start + i].copy(local[i]).translate(offset)
    },
  }
}

export type VoyageChannel = { minX: number; maxX: number; minZ: number; maxZ: number }

/** A render-only footprint. Cover the whole swept deck, including bends,
 * but never flood a custom map on the strength of a distant waypoint. */
export function getVoyageChannel(voyage?: WorldVoyage): VoyageChannel | undefined {
  if (!voyage || voyage.phase === 'idle') return
  const { deck, displacement, via } = voyage
  let minX = deck.minX, maxX = deck.maxX, minZ = deck.minZ, maxZ = deck.maxZ
  for (const point of [displacement, ...via ?? []]) {
    minX = Math.min(minX, deck.minX + point.x)
    maxX = Math.max(maxX, deck.maxX + point.x)
    minZ = Math.min(minZ, deck.minZ + point.z)
    maxZ = Math.max(maxZ, deck.maxZ + point.z)
  }
  if (!(maxX > minX && maxZ > minZ && maxX - minX < 96 && maxZ - minZ < 96)) return
  return { minX: minX - 8, maxX: maxX + 8, minZ: minZ - 7, maxZ: maxZ + 7 }
}
