import { brickById } from '../data/basicBricks'
import type { PlacedBrick } from '../types/bricks'
import { getBrickBounds } from './planUtils'

export type BrickClipboardPayload = {
  anchorBrickId: string
  bricks: PlacedBrick[]
}

let clipboardInstanceCounter = 0

const defaultCreateBrickId = () => {
  clipboardInstanceCounter += 1
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `piece-${crypto.randomUUID().slice(0, 8)}-${clipboardInstanceCounter}`
  }
  return `piece-paste-${Date.now().toString(36)}-${clipboardInstanceCounter}`
}

const clonePlacedBrick = (brick: PlacedBrick, id = brick.id): PlacedBrick => ({
  ...brick,
  id,
  pose: {
    ...brick.pose,
    ...(brick.pose.orientationMatrix ? { orientationMatrix: [...brick.pose.orientationMatrix] } : {}),
  },
  ...(brick.voxelState ? { voxelState: { ...brick.voxelState } } : {}),
})

/**
 * Picks an anchor brick near the horizontal center (preferring the lowest layer)
 * so pasted multi-brick groups track naturally under the pointer.
 */
const pickClipboardAnchorId = (bricks: readonly PlacedBrick[], primarySelectedId?: string) => {
  if (bricks.length === 1) return bricks[0].id
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  const centers: Array<{ brick: PlacedBrick; cx: number; cz: number; minY: number }> = []
  for (const brick of bricks) {
    const bounds = getBrickBounds(brick)
    if (!bounds) continue
    if (bounds.minX < minX) minX = bounds.minX
    if (bounds.maxX > maxX) maxX = bounds.maxX
    if (bounds.minZ < minZ) minZ = bounds.minZ
    if (bounds.maxZ > maxZ) maxZ = bounds.maxZ
    centers.push({
      brick,
      cx: (bounds.minX + bounds.maxX) * 0.5,
      cz: (bounds.minZ + bounds.maxZ) * 0.5,
      minY: bounds.minY,
    })
  }
  if (centers.length === 0) {
    if (primarySelectedId && bricks.some((brick) => brick.id === primarySelectedId)) return primarySelectedId
    return bricks[0].id
  }
  const midX = (minX + maxX) * 0.5
  const midZ = (minZ + maxZ) * 0.5
  let best = centers[0]
  let bestScore = Infinity
  for (const item of centers) {
    const distSq = (item.cx - midX) ** 2 + (item.cz - midZ) ** 2
    // Prefer lower bricks near the center so stacking onto floors/walls feels natural.
    const score = distSq + item.minY * 0.25
    if (score < bestScore) {
      bestScore = score
      best = item
    }
  }
  return best.brick.id
}

export const copyBrickGroupToClipboard = (
  planBricks: readonly PlacedBrick[],
  selectedIds: readonly string[],
  primarySelectedId?: string,
): BrickClipboardPayload | undefined => {
  if (selectedIds.length === 0) return undefined
  const selectedIdSet = new Set(selectedIds)
  const selectedBricks = planBricks
    .filter((brick) => selectedIdSet.has(brick.id))
    .map((brick) => clonePlacedBrick(brick))
  if (selectedBricks.length === 0) return undefined
  return {
    anchorBrickId: pickClipboardAnchorId(selectedBricks, primarySelectedId),
    bricks: selectedBricks,
  }
}

export const instantiateBrickClipboard = (
  payload: BrickClipboardPayload,
  createId: () => string = defaultCreateBrickId,
): BrickClipboardPayload => {
  let anchorBrickId = ''
  const bricks = payload.bricks.map((brick) => {
    const nextId = createId()
    if (brick.id === payload.anchorBrickId) anchorBrickId = nextId
    return clonePlacedBrick(brick, nextId)
  })
  return {
    anchorBrickId: anchorBrickId || bricks[0]?.id || '',
    bricks,
  }
}

export const findClipboardInventoryViolation = (
  payload: BrickClipboardPayload,
  currentCounts: Readonly<Record<string, number>>,
  getInventoryLimit: (brickId: string) => number,
): { brickId: string; name: string; inventory: number } | undefined => {
  const neededById = new Map<string, number>()
  for (const brick of payload.bricks) {
    neededById.set(brick.brickId, (neededById.get(brick.brickId) ?? 0) + 1)
  }
  for (const [brickId, needed] of neededById) {
    const limit = getInventoryLimit(brickId)
    if (Number.isFinite(limit) && (currentCounts[brickId] ?? 0) + needed > limit) {
      return {
        brickId,
        name: brickById.get(brickId)?.name ?? brickId,
        inventory: limit,
      }
    }
  }
  return undefined
}
