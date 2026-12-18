import { brickById } from '../data/basicBricks'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { frameSceneLandmark } from './sceneLandmarks'
import type { BuildPlan } from '../types/bricks'
import type { WorldState } from '../types/world'

type Plan = Pick<BuildPlan, 'bricks' | 'structures'>
type World = Pick<WorldState, 'entities' | 'hiddenTargets'>
type Target = World['hiddenTargets'][number]

export function revealAuthoringOptions(plan: Plan, world: World, zh: boolean) {
  const entities = new Map(world.entities.map(item => [item.id, item]))
  const structures = new Map((plan.structures ?? []).map(item => [item.id, item]))
  const bricks = new Map(plan.bricks.map(item => [item.id, item]))
  const keys = new Set<string>()
  const counts = new Map<string, number>()
  const options = world.hiddenTargets.flatMap(target => {
    const prefix = target.kind === 'entity' ? (zh ? '单位' : 'Unit') : target.kind === 'structure' ? (zh ? '建筑' : 'Building') : (zh ? '砖块' : 'Brick')
    const name = target.kind === 'entity' ? entities.get(target.id)?.name
      : target.kind === 'structure' ? structures.get(target.id)?.name
        : (() => {
          const brick = bricks.get(target.id)
          return brick && (brickById.get(brick.brickId)?.partNumber ?? brick.brickId)
        })()
    if (name === undefined) return []
    const key = target.kind + ':' + target.id
    if (keys.has(key)) return []
    keys.add(key)
    const label = prefix + ' · ' + (name || (zh ? '未命名' : 'Untitled'))
    counts.set(label, (counts.get(label) ?? 0) + 1)
    return [{ key, label, target }]
  })
  return options.map(option => (counts.get(option.label) ?? 0) > 1
    ? { ...option, label: option.label + ' · #' + option.target.id.slice(-6) }
    : option)
}
export function revealAuthoringSelection(plan: Plan, world: World, target: Target) {
  if (!world.hiddenTargets.some(entry => entry.kind === target.kind && entry.id === target.id)) return
  if (target.kind === 'entity') {
    const entity = world.entities.find(item => item.id === target.id)
    if (!entity) return
    const { x, y, z } = entity.transform
    const height = (worldEntityDefinitionById.get(entity.definitionId)?.visual.heightStuds ?? 4.8) * (entity.visualScale ?? 1)
    return { kind: 'entity', id: entity.id, shot: { x, y: y + height * 0.5, z, radius: Math.max(6, height * 1.1) } }
  }
  if (target.kind === 'structure') {
    const structure = plan.structures?.find(item => item.id === target.id)
    const liveIds = new Set(plan.bricks.map(brick => brick.id))
    const id = structure?.brickIds.find(brickId => liveIds.has(brickId))
    if (!id) return
    return { kind: 'brick', id, shot: frameSceneLandmark(plan, target.id, new Set()) }
  }
  const brick = plan.bricks.find(item => item.id === target.id)
  if (!brick) return
  return { kind: 'brick', id: brick.id, shot: frameSceneLandmark({ bricks: [brick] }, 'overview', new Set()) }
}
