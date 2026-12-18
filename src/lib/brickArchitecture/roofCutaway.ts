import type { BrickStructure, PlacedBrick } from '../../types/bricks'
import type { WorldState } from '../../types/world'
import { getBrickBounds } from '../planUtils'

type FootprintBox = { minX: number; maxX: number; minZ: number; maxZ: number }

type PlacementGroup = FootprintBox & { origin: PlacedBrick }

const createFootprintIndex = (bricks: readonly PlacedBrick[]) => {
  const byId = new Map<string, PlacedBrick>()
  for (const brick of bricks) byId.set(brick.id, brick)
  const origins = new Map<string, PlacedBrick>()
  const groupsByMembers = new WeakMap<readonly string[], PlacementGroup[]>()

  // getBrickWorldBounds translates the mould's oriented bounds as its final
  // step. Group equal mould/rotation placements, caching only their authored
  // positions. Never retain bounds derived from fallback geometry across calls:
  // streamed triangles and seeded collision hulls can arrive independently.
  const groupsFor = (ids: readonly string[]) => {
    const previous = groupsByMembers.get(ids)
    if (previous) return previous
    const groups = new Map<string, PlacementGroup>()
    for (const id of ids) {
      const brick = byId.get(id)
      if (!brick) continue
      const { xStud: x, zStud: z, rotationQuarterTurns, verticalQuarterTurns, rollQuarterTurns, orientationMatrix } = brick.pose
      const key = JSON.stringify([brick.brickId, rotationQuarterTurns, verticalQuarterTurns ?? 0, rollQuarterTurns ?? 0, orientationMatrix])
      const group = groups.get(key)
      if (group) {
        group.minX = Math.min(group.minX, x); group.maxX = Math.max(group.maxX, x)
        group.minZ = Math.min(group.minZ, z); group.maxZ = Math.max(group.maxZ, z)
      } else {
        let origin = origins.get(key)
        if (!origin) {
          origin = { ...brick, pose: { ...brick.pose, xStud: 0, yStud: 0, zStud: 0 } }
          origins.set(key, origin)
        }
        groups.set(key, { minX: x, maxX: x, minZ: z, maxZ: z, origin })
      }
    }
    const compiled = [...groups.values()]
    groupsByMembers.set(ids, compiled)
    return compiled
  }
  return { byId, groupsFor }
}

const computeFootprint = (groups: readonly PlacementGroup[], boundsByOrigin: Map<PlacedBrick, ReturnType<typeof getBrickBounds>>) => {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const group of groups) {
    if (!boundsByOrigin.has(group.origin)) boundsByOrigin.set(group.origin, getBrickBounds(group.origin))
    const bounds = boundsByOrigin.get(group.origin)
    if (!bounds) continue
    minX = Math.min(minX, group.minX + bounds.minX)
    maxX = Math.max(maxX, group.maxX + bounds.maxX)
    minZ = Math.min(minZ, group.minZ + bounds.minZ)
    maxZ = Math.max(maxZ, group.maxZ + bounds.maxZ)
  }
  return Number.isFinite(minX) ? { minX, maxX, minZ, maxZ } : undefined
}

export type AutoRoofCutawayOptions = {
  /** Whether top-down view should also auto-hide roofs for `controller === 'player'` heroes (true in Play mode, false in Edit mode). */
  includePlayerHero?: boolean
  /** When a character is explicitly selected, also hide upper wall/roof bricks above head height inside their building. */
  cutawaySelectedBuilding?: boolean
}

/**
 * Returns roof (and optional upper-story) brick IDs to visually hide in top-down view
 * when the player hero (in play mode) or a selected character (in edit OR play mode)
 * stands inside a building.
 *
 * In third-person mode (`activeThirdPersonEntityId` is non-empty), returns `[]`
 * so the player experiences the full vaulted ceiling, beams, and hanging lanterns.
 */
const makeRoofCutawayQuery = (getFootprintIndex: typeof createFootprintIndex) => (
  structures: readonly BrickStructure[] | undefined,
  bricks: readonly PlacedBrick[],
  world: Pick<WorldState, 'entities' | 'hiddenTargets'>,
  activeThirdPersonEntityId?: string,
  selectedEntityId?: string,
  options: AutoRoofCutawayOptions = {},
): string[] => {
  if (activeThirdPersonEntityId) return []
  if (!structures || structures.length === 0) return []

  const includePlayerHero = options.includePlayerHero ?? true
  const cutawaySelectedBuilding = options.cutawaySelectedBuilding ?? true

  const hiddenEntityIds = new Set(
    world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id),
  )
  const livingVisible = world.entities.filter((entity) => entity.health > 0 && !hiddenEntityIds.has(entity.id))
  const selectedEntity = selectedEntityId
    ? livingVisible.find((entity) => entity.id === selectedEntityId)
    : undefined
  const playerEntities = includePlayerHero
    ? livingVisible.filter((entity) => entity.controller === 'player')
    : []

  if (!selectedEntity && playerEntities.length === 0) return []

  const index = getFootprintIndex(bricks)
  const liveBounds = new Map<PlacedBrick, ReturnType<typeof getBrickBounds>>()
  const footprint = (ids: readonly string[]) => computeFootprint(index.groupsFor(ids), liveBounds)
  const hiddenBrickIds = new Set<string>()
  const padding = 0.75

  const isInside = (entity: { transform: { x: number; z: number } }, box: FootprintBox) => (
    entity.transform.x >= box.minX - padding
    && entity.transform.x <= box.maxX + padding
    && entity.transform.z >= box.minZ - padding
    && entity.transform.z <= box.maxZ + padding
  )

  for (const structure of structures) {
    // A structure can include a courtyard, shore or jetty. Only the actual
    // roof footprint should trigger automatic cutaway while walking outside.
    // Explicit actor selection in the editor still offers the wider cutaway.
    const roofBox = (selectedEntity || playerEntities.length) && structure.roofBrickIds?.length
      ? footprint(structure.roofBrickIds) : undefined
    const selectionBox = selectedEntity && cutawaySelectedBuilding
      ? footprint(structure.brickIds) : roofBox
    const selectedInside = Boolean(selectedEntity && selectionBox && isInside(selectedEntity, selectionBox))
    const playerInside = Boolean(roofBox && playerEntities.some(entity => isInside(entity, roofBox)))

    if (!selectedInside && !playerInside) continue

    // Hide explicit roof bricks for both selected characters and play-mode heroes
    for (const roofId of structure.roofBrickIds ?? []) hiddenBrickIds.add(roofId)

    // When a character is explicitly selected, also peel away tall upper walls/ceilings above head height
    // so even structures without explicit roofBrickIds become clearly visible.
    if (selectedInside && selectedEntity && cutawaySelectedBuilding) {
      const cutY = selectedEntity.transform.y + 4.4
      for (const id of structure.brickIds) {
        if (hiddenBrickIds.has(id)) continue
        const brick = index.byId.get(id)
        if (!brick) continue
        const bounds = getBrickBounds(brick)
        if (bounds && bounds.minY >= cutY) hiddenBrickIds.add(id)
      }
    }
  }

  return [...hiddenBrickIds]
}

// Standalone callers may be constructing/editing a mutable plan in place.
export const getAutoHiddenRoofBrickIds = makeRoofCutawayQuery(createFootprintIndex)

/** The editor replaces its published brick array on edits (including undo) and
 * replaces group member arrays on membership changes. Hold only its current
 * immutable snapshot; actor, camera, visibility and mould bounds stay live. */
export const createAutoRoofCutawayQuery = () => {
  let last = new WeakMap<readonly PlacedBrick[], ReturnType<typeof createFootprintIndex>>()
  return makeRoofCutawayQuery(bricks => {
    let index = last.get(bricks)
    if (!index) {
      index = createFootprintIndex(bricks)
      last = new WeakMap([[bricks, index]])
    }
    return index
  })
}
