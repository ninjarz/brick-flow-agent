import { LONG_ROAD_ID } from './worldScenarioIds'
import type { WorldStoryAction } from '../lib/worldStoryActions'
import type { SceneCheckpoint } from '../lib/sceneArchitectureRoutes'
import type { Locale } from '../types/locale'
import type { WorldEntity, WorldScenarioArea, WorldState } from '../types/world'
import type { LongRoadDistrict } from './journeyWestLongRoad'

export { LONG_ROAD_ID }


const prefix = 'xy-trail-guide-'
const cachedAreas = new WeakMap<WorldScenarioArea[], ReadonlyMap<string, WorldScenarioArea>>()
type District = 'highPass' | 'sunsetGorge' | 'cloudPost' | 'terminus'
type Stages = Record<District, Pick<LongRoadDistrict, 'anchors' | 'routes'>>

// These are movement-only turns on tested paths, never story objectives.
// Watch the local storyteller's claim at shared waypoints (including the
// next area's opening cue across a seam).
const legs = [
  ['xy-stone-gate', 'highPass-entry', ['stone-start', 'pass-start'], '出鼓楼，沿驿道上高岭', 'Leave the drum gate for High Pass'],
  ['xy-pass-west-fork', 'xy-pass-exit', ['pass-start'], '沿合路向西', 'Follow the west junction'],
  ['xy-pass-exit', 'sunsetGorge-entry', ['pass-start', 'sunset-start'], '沿峡口木道进山', 'Follow the road into the gorge'],
  ['xy-atlas-sunset-stars', 'xy-atlas-sunset-foot', ['sunset-start'], '原路下石阶', 'Return down the stone steps'],
  ['xy-atlas-sunset-weather', 'xy-atlas-sunset-tea-fork', ['sunset-start'], '由候雨亭回岔路', 'Return from the shelter to the fork'],
  ['xy-atlas-sunset-tea-fork', 'xy-atlas-sunset-ford', ['sunset-start'], '顺溪走向石渡', 'Follow the creek to the ford'],
  ['xy-atlas-sunset-ford', 'xy-atlas-sunset-foot', ['sunset-start'], '过溪到石阶下', 'Cross to the foot of the stairs'],
  ['xy-atlas-sunset-foot', 'xy-atlas-sunset-west', ['sunset-start'], '沿谷底走到西口', 'Follow the valley floor west'],
  ['xy-atlas-sunset-west', 'xy-cloud-gate', ['sunset-start'], '顺山道到白云门', 'Follow the road to White Cloud Gate'],
  ['xy-cloud-gate', 'xy-cloud-yard', [], '沿白石大道到驿庭外', 'Continue along the pale stone road'],
  ['xy-cloud-yard', 'xy-cloud-exit', [], '穿过驿庭，往西出驿', 'Continue west past the relay court'],
  ['xy-cloud-exit', 'terminus-entry', ['terminus-start'], '沿西道到庭前路口', 'Follow the west road to the courtyard'],
] as const

/** Use real route anchors. Plain areas are already remapped and saved by the
 * scenario importer, so no second coordinate transform or archive migration. */
export function buildJourneyWestTrailGuideAreas(
  locale: Locale, stages: Stages, entryAprons: readonly SceneCheckpoint[],
): WorldScenarioArea[] {
  const points = new Map<string, SceneCheckpoint>()
  for (const district of Object.values(stages)) {
    for (const p of [...district.anchors, ...district.routes.flat()]) points.set(p.id, p)
  }
  for (const point of entryAprons) points.set(point.id, point)
  const labelByStop = new Map<string, string>(legs.map(([from, , , cn, en]) => [from, locale === 'zh-CN' ? '路标 · ' + cn : 'Waymark · ' + en]))
  return [...new Set(legs.flatMap(([from, to]) => [from, to]))].map(id => {
    const point = points.get(id)
    if (point?.y === undefined) throw new Error('Missing western travel guide landing: ' + id)
    const { x, y, z } = point
    return {
      id: prefix + id,
      name: labelByStop.get(id) ?? (locale === 'zh-CN' ? point.nameZh : point.nameEn) ?? id,
      waypointY: y,
      shape: { kind: 'box', minX: x - 1.25, maxX: x + 1.25, minZ: z - 1.25, maxZ: z + 1.25, minY: y - .16, maxY: y + .16 },
    }
  })
}

export function getJourneyWestTrailGuideAction(
  world: WorldState, actor: WorldEntity, authored: readonly WorldStoryAction[],
): WorldStoryAction | undefined {
  if (world.scenarioAssetId !== LONG_ROAD_ID || actor.autonomy.decisionKey !== 'xy-wukong' ||
      actor.activeCommand || actor.commandQueue.length || (actor.combat.downedUntilSeconds ?? 0) > world.elapsedSeconds) return
  // Fresh opt-in campaigns only. Old saves without authored guide areas
  // remain unchanged even if they have the same map and old chapters.
  const carrier = world.scenarios.find(s => s.enabled !== false && s.haltedAtSeconds === undefined &&
    s.areas?.some(a => a.id.startsWith(prefix)))
  if (!carrier) return
  const main = world.scenarios.find(s => s.assetId === carrier.assetId && s.graph.nodes.some(n => n.id === 'xy-m12-hide-fire'))
  if (!main?.graphState?.nodeRunCounts['xy-m12-hide-fire']) return
  const fire = main.graph.nodes.find(n => n.id === 'xy-m12-hide-fire')
  if (fire?.kind !== 'action' || fire.action.type !== 'set-visibility' || fire.action.target.kind !== 'structure') return
  const wall = fire.action.target.id
  const monk = world.entities.find(e => e.autonomy.decisionKey === 'xy-tang')
  if (!monk || !world.narrative.cluesByEntityId[monk.id]?.some(c => c.id === 'xy-clue-true-fan') ||
      !world.hiddenTargets.some(t => t.kind === 'structure' && t.id === wall)) return
  if (world.scenarios.some(s => s.enabled !== false && s.haltedAtSeconds === undefined &&
      s.graphState?.tokens.some(t => t.status === 'dialogue' || t.status === 'ai'))) return

  const guidePoints = carrier.areas!
  let areas = cachedAreas.get(guidePoints)
  if (!areas) {
    areas = new Map(guidePoints.filter(a => a.id.startsWith(prefix)).map(a => [a.id.slice(prefix.length), a]))
    cachedAreas.set(guidePoints, areas)
  }
  const where = actor.transform
  const chapterActionNearby = (action: WorldStoryAction) => {
    if (action.command.type !== 'move' || action.command.target.kind !== 'waypoint') return true
    const [x, y, z] = action.command.target.id.replace(/^point:/, '').split(',').map(Number)
    return Math.hypot(x - where.x, y - where.y, z - where.z) <= 28
  }
  for (const [from, to, localChapters] of legs) {
    const here = areas.get(from)
    const a = here?.shape
    const b = areas.get(to)
    if (!here || !a || a.kind !== 'box' || b?.shape.kind !== 'box' || b.waypointY === undefined ||
      where.x < a.minX || where.x > a.maxX || where.z < a.minZ || where.z > a.maxZ ||
      where.y < (a.minY ?? 0) || where.y > (a.maxY ?? Infinity)) continue
    // The ledger ends at the drum gate, nine studs short of the next
    // district. Do not suggest leaving while the market still needs us.
    if (from === 'xy-stone-gate' && !world.scenarios.some(s => s.assetId === carrier.assetId &&
      s.enabled !== false && s.outcomeId === 'xy-stone-ledger-corrected' && s.castEntityIds?.includes(actor.id))) return
    if (authored.some(action => chapterActionNearby(action) && world.scenarios.some(s => s.id === action.scenarioId &&
      s.graph.nodes.some(n => (localChapters as readonly string[]).includes(n.id))))) return
    const x = Number(((b.shape.minX + b.shape.maxX) / 2).toFixed(2))
    const z = Number(((b.shape.minZ + b.shape.maxZ) / 2).toFixed(2))
    const target = { kind: 'waypoint' as const, id: `point:${x},${b.waypointY},${z}` }
    if (authored.some(action => action.actorId === actor.id && action.command.type === 'move' &&
        action.command.target.kind === target.kind && action.command.target.id === target.id)) return
    return {
      id: `${carrier.id}:guide:${from}`, scenarioId: carrier.id, nodeId: b.id,
      label: here.name, actorId: actor.id, actorName: actor.name, targetName: here.name,
      command: { type: 'move', target }, running: false,
    }
  }
}
