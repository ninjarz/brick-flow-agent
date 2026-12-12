import type { BrickStructure, PlacedBrick } from '../../types/bricks'
import type { WorldState } from '../../types/world'
import { getBrickBounds } from '../planUtils'

type FootprintBox = { minX: number; maxX: number; minZ: number; maxZ: number }

const computeFootprint = (
  brickIds: readonly string[],
  brickByIdMap: Map<string, PlacedBrick>,
): FootprintBox | undefined => {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const id of brickIds) {
    const brick = brickByIdMap.get(id)
    if (!brick) continue
    const bounds = getBrickBounds(brick)
    if (!bounds) continue
    if (bounds.minX < minX) minX = bounds.minX
    if (bounds.maxX > maxX) maxX = bounds.maxX
    if (bounds.minZ < minZ) minZ = bounds.minZ
    if (bounds.maxZ > maxZ) maxZ = bounds.maxZ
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
export const getAutoHiddenRoofBrickIds = (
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

  const brickByIdMap = new Map(bricks.map((brick) => [brick.id, brick]))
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
      ? computeFootprint(structure.roofBrickIds, brickByIdMap) : undefined
    const selectionBox = selectedEntity && cutawaySelectedBuilding
      ? computeFootprint(structure.brickIds, brickByIdMap) : roofBox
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
        const brick = brickByIdMap.get(id)
        if (!brick) continue
        const bounds = getBrickBounds(brick)
        if (bounds && bounds.minY >= cutY) hiddenBrickIds.add(id)
      }
    }
  }

  return [...hiddenBrickIds]
}
