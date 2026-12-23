import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import type { BrickStructure, BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'
import { frameSceneLandmark } from './sceneLandmarks'
import type { BattleFocusShot } from './worldBattleFocus'
import { createWorldHiddenTargetIndex } from './worldVisibility'

export type NarrativeTarget = { kind: 'entity' | 'structure'; id: string }
export type NarrativeReference = { name: string; details: string; target: NarrativeTarget; selected?: boolean }

export function buildNarrativeReferences(
  world: Pick<WorldState, 'entities' | 'hiddenTargets'>,
  structures: BrickStructure[],
  locale: 'zh-CN' | 'en-US',
  selected?: NarrativeTarget,
): NarrativeReference[] {
  const hidden = createWorldHiddenTargetIndex(world.hiddenTargets, structures)
  const zh = locale === 'zh-CN'
  const references: NarrativeReference[] = [
    ...world.entities.filter(e => e.name && !hidden.hiddenEntityIds.has(e.id)).map(e => ({
      name: e.name, target: { kind: 'entity' as const, id: e.id },
      details: `${e.description}\n${zh ? '阵营' : 'Faction'}: ${e.factionId} · ${zh ? '生命' : 'Health'}: ${e.health}/${e.maxHealth}`,
    })),
    ...structures.filter(s => s.name && !hidden.hiddenStructureIds.has(s.id) && s.brickIds.some(id => !hidden.hiddenBrickIds.has(id))).map(s => ({
      name: s.name, target: { kind: 'structure' as const, id: s.id },
      details: `${s.description}\n${s.brickIds.length}${zh ? ' 个零件' : ' bricks'}`,
    })),
  ]
  // Match longer names first, and never jump to an arbitrary duplicate name.
  const counts = new Map<string, number>()
  for (const ref of references) counts.set(ref.name, (counts.get(ref.name) ?? 0) + 1)
  return references.filter(r => counts.get(r.name) === 1).map(r => ({ ...r,
    selected: selected?.kind === r.target.kind && selected.id === r.target.id,
  })).sort((a,b) => b.name.length - a.name.length)
}

export type NarrativeSelection = { target: NarrativeTarget; shot: BattleFocusShot; brickIds?: string[] }
export function resolveNarrativeSelection(plan: Pick<BuildPlan, 'bricks' | 'structures'>, world: Pick<WorldState, 'entities' | 'hiddenTargets'>, target: NarrativeTarget): NarrativeSelection | undefined {
  const hidden = createWorldHiddenTargetIndex(world.hiddenTargets, plan.structures ?? [])
  if (target.kind === 'entity') {
    const entity = world.entities.find(e => e.id === target.id)
    if (!entity || hidden.hiddenEntityIds.has(entity.id)) return
    const { x, y, z } = entity.transform
    const height = (worldEntityDefinitionById.get(entity.definitionId)?.visual.heightStuds ?? 4.8) * (entity.visualScale ?? 1)
    return { target, shot: { x, y: y + height * .5, z, radius: Math.max(6, height * 1.1) } }
  }
  const structure = plan.structures?.find(s => s.id === target.id)
  if (!structure || hidden.hiddenStructureIds.has(structure.id)) return
  const live = new Set(plan.bricks.map(b => b.id))
  const brickIds = structure.brickIds.filter(id => live.has(id))
  if (!brickIds.some(id => !hidden.hiddenBrickIds.has(id))) return
  // Full geometry bounds, not a landmark's authored teaser composition.
  const shot = frameSceneLandmark(plan, structure.id, hidden.hiddenBrickIds, '')
  return shot ? { target, shot, brickIds } : undefined
}
