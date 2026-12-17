import type { BrickStructure, PlacedBrick } from '../types/bricks'
import type { WorldState } from '../types/world'

export type WorldHiddenTargetIndex = {
  hiddenEntityIds: Set<string>
  hiddenStructureIds: Set<string>
  hiddenBrickIds: Set<string>
}

export type WorldVisibilityIndex = WorldHiddenTargetIndex & {
  visibleEntities: WorldState['entities']
  visibleBricks: PlacedBrick[]
  visibleStructures: BrickStructure[]
  visibleEvents: WorldState['events']
  visibleStories: WorldState['narrative']['stories']
}

export const createWorldHiddenTargetIndex = (
  hiddenTargets: WorldState['hiddenTargets'],
  structures: BrickStructure[],
): WorldHiddenTargetIndex => {
  const hiddenEntityIds = new Set<string>()
  const hiddenStructureIds = new Set<string>()
  const hiddenBrickIds = new Set<string>()

  for (const target of hiddenTargets) {
    if (target.kind === 'entity') hiddenEntityIds.add(target.id)
    else if (target.kind === 'structure') hiddenStructureIds.add(target.id)
    else hiddenBrickIds.add(target.id)
  }
  if (hiddenStructureIds.size > 0) {
    for (const structure of structures) {
      if (!hiddenStructureIds.has(structure.id)) continue
      for (const brickId of structure.brickIds) hiddenBrickIds.add(brickId)
    }
  }
  return { hiddenEntityIds, hiddenStructureIds, hiddenBrickIds }
}

export const isWorldEventVisible = (
  event: Pick<WorldState['events'][number], 'actorId' | 'targetId'>,
  hiddenEntityIds: ReadonlySet<string>,
) => !hiddenEntityIds.has(event.actorId)
  && !(event.targetId && hiddenEntityIds.has(event.targetId))

export const isWorldStoryVisible = (
  story: Pick<WorldState['narrative']['stories'][number], 'characterIds' | 'blocks' | 'body'>,
  visibleEntityIds: ReadonlySet<string>,
) => {
  if (story.characterIds?.some((entityId) => !visibleEntityIds.has(entityId))) return false

  if (story.blocks?.length) {
    return story.blocks.every((block) => (
      block.type !== 'dialogue' || visibleEntityIds.has(block.speakerId)
    ))
  }

  return true
}

const sameIds = (left: ReadonlySet<string>, right: ReadonlySet<string>) => {
  if (left.size !== right.size) return false
  for (const id of left) if (!right.has(id)) return false
  return true
}

const sceneVisibilityCache = new WeakMap<PlacedBrick[], {
  structures: BrickStructure[]
  hiddenKey: string
  hidden: WorldHiddenTargetIndex
  visibleBricks: PlacedBrick[]
  visibleStructures: BrickStructure[]
}>()

/**
 * Resolves authoring-only hidden targets once for all runtime consumers.
 * NPC visibility and terrain visibility change independently. Keep the
 * already filtered immutable scene arrays when their exclusions are equal
 * so the obstacle, ground and walking-step caches survive NPC cues.
 */
export const createWorldVisibilityIndex = (
  world: Pick<WorldState, 'entities' | 'events' | 'hiddenTargets' | 'narrative'>,
  bricks: PlacedBrick[],
  structures: BrickStructure[],
): WorldVisibilityIndex => {
  // Worker snapshots clone hiddenTargets each pulse, so compare their content.
  const hiddenKey = JSON.stringify(world.hiddenTargets)
  let scene = sceneVisibilityCache.get(bricks)
  if (!scene || scene.structures !== structures || scene.hiddenKey !== hiddenKey) {
    const hidden = createWorldHiddenTargetIndex(world.hiddenTargets, structures)
    scene = {
      structures, hiddenKey, hidden,
      // Cache lookup already establishes the same source brick array. A
      // replacement (including an opened door) must build a fresh view.
      visibleBricks: scene && sameIds(scene.hidden.hiddenBrickIds, hidden.hiddenBrickIds)
        ? scene.visibleBricks
        : hidden.hiddenBrickIds.size === 0 ? bricks : bricks.filter(brick => !hidden.hiddenBrickIds.has(brick.id)),
      // Even with equal IDs, replacement structures may have different
      // names, members or ordering. Do not reuse the prior filtered objects.
      visibleStructures: scene && scene.structures === structures && sameIds(scene.hidden.hiddenStructureIds, hidden.hiddenStructureIds)
        ? scene.visibleStructures
        : hidden.hiddenStructureIds.size === 0 ? structures : structures.filter(structure => !hidden.hiddenStructureIds.has(structure.id)),
    }
    sceneVisibilityCache.set(bricks, scene)
  }
  const hidden = scene.hidden
  const { hiddenEntityIds } = hidden

  const visibleEntities = hiddenEntityIds.size === 0
    ? world.entities
    : world.entities.filter((entity) => !hiddenEntityIds.has(entity.id))
  const visibleEntityIdSet = new Set(visibleEntities.map((entity) => entity.id))
  const visibleEvents = hiddenEntityIds.size === 0
    ? world.events
    : world.events.filter((event) => isWorldEventVisible(event, hiddenEntityIds))
  const visibleStories = world.narrative.stories.filter((story) => (
    isWorldStoryVisible(story, visibleEntityIdSet)
  ))

  return {
    ...hidden,
    visibleEntities,
    visibleBricks: scene.visibleBricks,
    visibleStructures: scene.visibleStructures,
    visibleEvents,
    visibleStories,
  }
}
