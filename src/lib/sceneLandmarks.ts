import type { BrickStructure, BuildPlan, PlacedBrick } from '../types/bricks'
import type { WorldEntityCommand } from '../types/world'
import { getBrickBounds } from './planUtils'
import type { BattleFocusShot } from './worldBattleFocus'

const journeyTour = [
  'struct-ancient-temple', 'struct-xy-lotus-court', 'struct-xy-sutra-hall',
  'struct-baihu-ridge', 'struct-bowl-cave', 'struct-xy-moonwell', 'struct-huaguo-mountain',
  'struct-banana-cave', 'struct-moyun-cave', 'struct-xumi-mountain', 'struct-flaming-mountain-north',
] as const

const arthurSceneId = 'scenario-arthur-holy-grail'

/** Canonical IDs; a linked scene remaps them when installed in the workspace. */
const featured = new Map<string, readonly string[]>([
  [arthurSceneId, ['struct-camelot', 'struct-sword-square', 'struct-lady-lake']],
  ['scenario-border-tavern', ['scenario-border-tavern-structure', 'scenario-border-tavern-ledger-gallery', 'scenario-border-tavern-courtyard']],
  ['scenario-harry-potter-philosophers-stone', ['struct-great-hall', 'struct-library-tower', 'struct-potions-dungeon', 'struct-hagrid-hut', 'struct-quidditch-pitch']],
  ['scenario-journey-west-flaming-mountain', journeyTour],
  ['scenario-journey-west-long-road', [
    'struct-xy-atlas-market-bell', 'struct-xy-atlas-market-hostel', 'struct-xy-atlas-canal-bridge', 'struct-xy-atlas-script-library', 'struct-xy-courier-guesthouse', 'struct-xy-atlas-wetland-marker', ...journeyTour,
    'struct-xy-temple-hall', 'struct-xy-temple-gallery', 'struct-xy-temple-tea', 'struct-xy-jade-vault',
    'struct-xy-meru-ascent', 'struct-xy-atlas-lantern-bridge', 'struct-xy-reed-north-bridge',
    'struct-xy-refuge-tea', 'struct-xy-refuge-source', 'struct-xy-stone-river', 'struct-xy-pass-beacon', 'struct-xy-atlas-sunset-stars',
    'struct-xy-cloud-gatehouse', 'struct-xy-atlas-terminus-rain', 'struct-xy-atlas-terminus-overlook',
  ]],
  ['scenario-odyssey-nostos', [
    'struct-troy-shore', 'struct-cyclops-island', 'struct-aeolia', 'struct-aeaea', 'struct-siren-reef',
    'struct-ithaca-shore', 'struct-ithaca-agora', 'struct-ithaca-court', 'struct-ithaca-palace', 'struct-ithaca-stoa', 'struct-ithaca-port',
  ]],
])

export const getFeaturedLandmarkIds = (assetId: string) => featured.get(assetId)

// Stand on the approach side, not behind the stage set. Angles follow the
// renderer's orbit convention: 0 is south, -90 west, +90 east.
const approachAzimuth = new Map<string, number>([
  ['struct-lady-lake', 77],
  ['scenario-border-tavern-structure', 23],
  ['scenario-border-tavern-ledger-gallery', -142],
  ['scenario-border-tavern-courtyard', 37],
  ['struct-hagrid-hut', 47],
  ['struct-library-tower', 44],
  ['struct-potions-dungeon', 38],
  ['struct-xy-atlas-canal-bridge', 42],
  ['struct-xy-atlas-script-library', 18],
  ['struct-xy-stone-river', 35],
  ['struct-xy-atlas-lantern-bridge', 28],
  ['struct-xy-reed-north-bridge', 40],
  ['struct-xy-cloud-gatehouse', 46],
  ['struct-xy-atlas-terminus-rain', 36],
  ['struct-xy-atlas-terminus-overlook', 62],
  ['struct-troy-shore', 35],
  ['struct-cyclops-island', -66],
  ['struct-aeolia', -31],
  ['struct-aeaea', -56],
  ['struct-siren-reef', -39],
  ['struct-ancient-temple', 52],
  ['struct-xy-temple-hall', 20],
  ['struct-xy-temple-gallery', 24],
  ['struct-xy-temple-tea', -30],
  ['struct-baihu-ridge', -43],
  ['struct-bowl-cave', 166],
  ['struct-xy-moonwell', 135],
  ['struct-huaguo-mountain', 24],
  ['struct-moyun-cave', 16],
  ['struct-xy-jade-vault', -38],
  ['struct-xumi-mountain', 24],
  ['struct-xy-meru-ascent', 36],
  ['struct-ithaca-shore', 38],
  ['struct-flaming-mountain-north', 67],
  ['struct-ithaca-palace', -27],
  ['struct-ithaca-agora', -32],
])
export type SceneLandmark = Pick<BrickStructure, 'id' | 'name'> & { canonicalId: string; azimuthDegrees?: number; manualOnly?: true }

export function getSceneLandmarks(
  assetId: string | undefined,
  installed: readonly BrickStructure[] | undefined,
  canonical: readonly Pick<BrickStructure, 'id' | 'name'>[] | undefined,
  hidden: ReadonlySet<string>,
): SceneLandmark[] {
  const order = assetId && featured.get(assetId)
  if (!order || !installed?.length) return []
  return order.flatMap(id => {
    let match = installed.find(structure => structure.id === id)
    if (!match) {
      // Import remaps IDs but keeps the original localized name. If another
      // scene has since introduced ambiguity, do not move the camera to a guess.
      const sourceName = canonical?.find(structure => structure.id === id)?.name
      const matches = sourceName ? installed.filter(structure => structure.name === sourceName) : []
      if (matches.length === 1) match = matches[0]
    }
    return match?.brickIds.length && !hidden.has(match.id)
      ? [{ id: match.id, name: match.name, canonicalId: id, azimuthDegrees: approachAzimuth.get(id),
        ...(assetId === arthurSceneId ? { manualOnly: true as const } : {}) }] : []
  })
}

const frame = (bricks: readonly PlacedBrick[], hiddenBricks: ReadonlySet<string>, ids?: ReadonlySet<string>, landmarkId?: string, wideOverview = false): BattleFocusShot | undefined => {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity
  let x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
  for (const brick of bricks) {
    if ((ids && !ids.has(brick.id)) || hiddenBricks.has(brick.id)) continue
    const b = getBrickBounds(brick)
    if (!b) continue
    x0 = Math.min(x0, b.minX); x1 = Math.max(x1, b.maxX)
    y0 = Math.min(y0, b.minY); y1 = Math.max(y1, b.maxY)
    z0 = Math.min(z0, b.minZ); z1 = Math.max(z1, b.maxZ)
  }
  if (!Number.isFinite(x0 + x1 + y0 + y1 + z0 + z1)) return undefined
  if (wideOverview) {
    const x = (x1 - x0) / 2, y = (y1 - y0) / 2, z = (z1 - z0) / 2
    return {
      x: x0 + x, y: y0 + y, z: z0 + z, radius: Math.max(4, Math.hypot(x, y, z)),
      // View across the short axis so the long road remains readable. For
      // Long Road, west (the finale) is left and east (the start) is right.
      azimuthDegrees: x >= z ? 0 : 90, elevationDegrees: 58,
      overviewHalfExtents: { x, y, z },
    }
  }
  if (landmarkId === 'struct-lady-lake') return {
    x: (x0 + x1) / 2, y: y0 + 3.5, z: (z0 + z1) / 2,
    radius: Math.max(15, .64 * Math.hypot(x1 - x0, z1 - z0)), elevationDegrees: 52,
  }
  // A low angle keeps the gate, eaves and altar visible below the high ridge.
  if (landmarkId === 'struct-xy-temple-hall') return {
    x: (x0 + x1) / 2 - 2, y: y0 + 12, z: (z0 + z1) / 2, radius: 24, elevationDegrees: 23,
  }
  if (landmarkId === 'struct-xy-temple-tea' || landmarkId === 'struct-xy-temple-gallery') return {
    x: (x0 + x1) / 2, y: y0 + 6, z: (z0 + z1) / 2, radius: 18, elevationDegrees: 27,
  }
  // The pass lies just beyond the north ridge's southern edge. Deriving the
  // shot from this always-visible ridge works before and after the fire falls,
  // even when scene import moves the canonical geometry to new coordinates.
  if (landmarkId === 'struct-flaming-mountain-north') return { x: (x0 + x1) / 2, y: y0 + 6, z: z1 + 6, radius: 17, elevationDegrees: 47 }
  // Look above the eastern approach so the moon and the pool lip share
  // the view instead of hiding the clue behind the Moon-Wave Cave wall.
  if (landmarkId === 'struct-xy-moonwell') return {
    x: (x0 + x1) / 2, y: y0 + 6.4, z: (z0 + z1) / 2 + 1,
    radius: 14, elevationDegrees: 58,
  }
  // Keep the tall entrance and its approach framed even when Play peels the roof.
  if (landmarkId === 'struct-moyun-cave') return {
    x: (x0 + x1) / 2 - 1, y: y0 + 5.6, z: (z0 + z1) / 2, radius: 12, elevationDegrees: 37,
  }
  // Look from the southwest, clear of the Moon-Wave Cave on the approach.
  // Keep the inn threshold and grotto mouth in the same shot.
  if (landmarkId === 'struct-baihu-ridge') return {
    x: (x0 + x1) / 2, y: y0 + 4.6, z: (z0 + z1) / 2 - 3,
    radius: Math.max(15, .46 * Math.hypot(x1 - x0, z1 - z0)), elevationDegrees: 37,
  }
  // See into the reading room above the walls, not just the tower silhouette.
  if (landmarkId === 'struct-library-tower') return {
    x: (x0 + x1) / 2 + 1, y: y0 + 5.6, z: (z0 + z1) / 2,
    radius: 14, elevationDegrees: 58,
  }
  // Look from above the south-east approach: both doors and the new,
  // lower preparation roof stay visible without the Great Hall in front.
  if (landmarkId === 'struct-potions-dungeon') return {
    x: (x0 + x1) / 2, y: y0 + 5.6, z: (z0 + z1) / 2 + 1,
    radius: 14, elevationDegrees: 45,
  }
  // Frame the gate route from the south-west, with the higher roofline and
  // lookout sharing the same composition. Remapped models use the same bounds.
  if (landmarkId === 'struct-aeolia') return {
    x: (x0 + x1) / 2, y: y0 + 5, z: (z0 + z1) / 2 + 2,
    radius: Math.max(12, .52 * Math.hypot(x1 - x0, z1 - z0)), elevationDegrees: 33,
  }
  // Look down over the outer gunwale to show the deck and singers together.
  if (landmarkId === 'struct-siren-reef') return {
    x: (x0 + x1) / 2, y: y0 + 3.5, z: (z0 + z1) / 2 + 1,
    radius: Math.max(17, .64 * Math.hypot(x1 - x0, z1 - z0)), elevationDegrees: 44,
  }
  if (landmarkId === 'struct-troy-shore') return {
    x: (x0 + x1) / 2, y: y0 + 7, z: (z0 + z1) / 2, radius: 20, elevationDegrees: 36,
  }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2,
    radius: Math.max(4, Math.hypot(x1 - x0, y1 - y0, z1 - z0) * .5) }
}

export function frameSceneLandmark(
  plan: Pick<BuildPlan, 'structures' | 'bricks'>,
  id: string,
  hiddenBricks: ReadonlySet<string>,
  canonicalId = id,
  wideOverview = false,
): BattleFocusShot | undefined {
  if (id === 'overview') return frame(plan.bricks, hiddenBricks, undefined, undefined, wideOverview)
  const structure = plan.structures?.find(item => item.id === id)
  return structure ? frame(plan.bricks, hiddenBricks, new Set(structure.brickIds), canonicalId) : undefined
}

/** Reveal the stage of an explicitly chosen travel action, never a live follow. */
export function frameStoryTravel(
  plan: Pick<BuildPlan, 'structures' | 'bricks'>,
  command: WorldEntityCommand,
  actor: Pick<BattleFocusShot, 'x' | 'z'>,
  landmarks: readonly SceneLandmark[],
  hiddenBricks: ReadonlySet<string>,
): BattleFocusShot | undefined {
  if (command.type !== 'move' || (landmarks.length > 0 && landmarks.every(item => item.manualOnly))) return undefined
  const { kind, id } = command.target
  let shot: BattleFocusShot | undefined
  if (kind === 'structure') {
    const landmark = landmarks.find(item => item.id === id && !item.manualOnly)
    if (!landmark) return undefined
    const frame = frameSceneLandmark(plan, id, hiddenBricks, landmark.canonicalId)
    if (frame) shot = { ...frame, azimuthDegrees: landmark.azimuthDegrees }
  } else if (kind === 'waypoint' && id.startsWith('point:')) {
    const [x, y, z, ...rest] = id.slice(6).split(',').map(value => value.trim() ? Number(value) : NaN)
    if (!rest.length && [x, y, z].every(Number.isFinite)) shot = { x, y: y + 1.5, z, radius: 10 }
  }
  return shot && Math.hypot(shot.x - actor.x, shot.z - actor.z) >= 12 ? shot : undefined
}
