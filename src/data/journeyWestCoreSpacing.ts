import { ArchitectureBuilder } from '../lib/brickArchitecture'
import type { WorldScenarioAsset } from '../types/worldScenario'
import type { WorldEntityCommand, WorldTargetRef } from '../types/world'
import type { LongRoadDistrict } from './journeyWestLongRoad'
import { longRoadCoreX } from './journeyWestTravelLayout'

/** Move model assemblies by identity; absolute scenario targets by authored
 * location. Do not transform a graph editor layout, a relative offset or a save. */
export function spaceLongRoadCore(asset: WorldScenarioAsset, districts: readonly LongRoadDistrict[], zh: boolean) {
  const districtParts = new Set(districts.flatMap(d => d.bricks.map(b => b.id)))
  const movesByGroup: Record<string, number> = {
    'struct-huaguo-mountain': -96, 'struct-bowl-cave': 32, 'struct-xy-moonwell': 32,
    'struct-banana-cave': 24, 'struct-banana-gate': 24, 'struct-xy-cuiyun-rain-court': 24,
  }
  const dzByBrick = new Map<string, number>()
  for (const g of asset.plan.structures ?? []) if (g.id in movesByGroup)
    for (const id of g.brickIds) dzByBrick.set(id, movesByGroup[g.id])
  asset.plan.bricks = asset.plan.bricks.map(b => {
    if (districtParts.has(b.id)) return b
    const x = b.pose.xStud, z = b.pose.zStud
    // The lamp-lit last stretch of the east creek remains attached to the well.
    const dz = dzByBrick.get(b.id) ?? (x >= 52 && x < 60 && z >= 40 && z < 48 ? 32 : 0)
    return { ...b, pose: { ...b.pose, xStud: longRoadCoreX(x), zStud: z + dz } }
  })
  const dzAt = (x: number, z: number) =>
    x >= 0 && x <= 22 && z >= -38 && z <= -22 ? -96 :
      x >= 30 && x <= 52 && z >= 18 && z <= 50 ? 32 :
        x >= 8 && x <= 16 && z >= 11 && z <= 49 ? 24 : 0
  const point = <T extends { x: number; z: number }>(p: T) =>
    ({ ...p, x: longRoadCoreX(p.x), z: p.z + dzAt(p.x, p.z) })
  const shiftedTargets = new Set<WorldTargetRef>()
  function target(t: WorldTargetRef) {
    if (t.kind !== 'waypoint' || shiftedTargets.has(t)) return
    shiftedTargets.add(t)
    const m = /^point:(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/.exec(t.id)
    if (!m) return
    const p = point({ x: Number(m[1]), z: Number(m[3]) })
    t.id = 'point:' + p.x + ',' + m[2] + ',' + p.z
  }
  function command(c: WorldEntityCommand | undefined) { if (c && 'target' in c) target(c.target) }
  for (const e of asset.world.entities) {
    e.transform = point(e.transform); e.autonomy = { ...e.autonomy, home: point(e.autonomy.home) }
    command(e.activeCommand); e.commandQueue.forEach(command)
  }
  const seen = new Set<object>()
  for (const graph of [asset.scenario, ...asset.additionalScenarios ?? []]) {
    if (!graph) continue
    for (const area of graph.areas ?? []) {
      if (seen.has(area)) continue
      seen.add(area)
      const s = area.shape
      if (s.kind === 'circle') area.shape = point(s)
      if (s.kind === 'box') {
        const dz = area.id === 'xy-area-bowl-cell' ? 32 :
          area.id === 'xy-area-banana-gate-front' || area.id === 'xy-area-banana-inner' ? 24 : 0
        area.shape = { ...s, minX: longRoadCoreX(s.minX), maxX: longRoadCoreX(s.maxX), minZ: s.minZ + dz, maxZ: s.maxZ + dz }
      }
    }
    for (const n of graph.graph.nodes) if (n.kind === 'action' && !seen.has(n.action)) {
      seen.add(n.action)
      if (n.action.type === 'teleport') target(n.action.target)
      if (n.action.type === 'issue-command') command(n.action.command)
    }
  }
  const paths = new ArchitectureBuilder('xy-core-interval')
  // Side-by-side tracks give the following party space at the shoulder.
  paths.plateFloor(-4, 28, -6, 6, 0, () => 'tan')
  paths.plateFloor(-4, 28, 14, 18, 0, () => 'gray')
  paths.plateFloor(38, 42, 18, 50, 0, () => 'gray')
  paths.plateFloor(56, 60, 40, 72, 0, () => 'tan')
  paths.plateFloor(-22, -18, 17, 41, 0, () => 'gray')
  const id = 'struct-xy-core-interval', name = zh ? '山口行路' : 'Mountain approach roads', brickIds = paths.bricks.map(b => b.id)
  asset.plan.bricks.push(...paths.bricks); (asset.plan.structures ??= []).push({ id, name, description: name, brickIds })
  asset.plan.steps.push({ id: 'step-' + id, title: name, description: name, brickIds })
}

/** The forest crossroads is for a reunion. When Master is still a captive,
 * the same cloud flight lands on the approach outside Moon-Wave Cave. */
export function routeCaptiveRescue(asset: WorldScenarioAsset, zh: boolean) {
  const graph = asset.additionalScenarios?.find(s => s.graph.nodes.some(n => n.id === 'xy-return-start'))?.graph
  if (!graph) return
  const branch = graph.edges.find(e => e.from.nodeId === 'xy-s3-2-report-captive')
  if (!branch) return
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  const fork = (id: string) => id + '-cave'
  const join = 'xy-s3-2-tang-check'
  const edges = [...graph.edges]
  const pending = [branch.to], visited = new Set<string>()
  branch.to = fork(branch.to)
  while (pending.length) {
    const id = pending.pop()!
    if (id === join || visited.has(id)) continue
    visited.add(id)
    const n = nodes.get(id), outgoing = edges.filter(e => e.from.nodeId === id)
    if (!n || !outgoing.length) throw new Error('Broken return journey at ' + id)
    const copy = structuredClone(n)
    copy.id = fork(id)
    if (copy.position) copy.position = { ...copy.position, y: copy.position.y + 180 }
    if (copy.kind === 'dialogue' && id === 'xy-s3-2-say') copy.lines[0].text = zh
      ? '八戒，跟紧了！沿石道落在波月洞外，别惊动守门的妖怪。'
      : 'Stay close, Bajie! Land on the stone road outside Moon-Wave Cave, out of sight of the guard.'
    if (copy.kind === 'action' && copy.action.type === 'teleport') {
      const bajie = copy.action.entityId === 'xy-bajie'
      copy.action.target = { kind: 'waypoint', id: bajie ? 'point:40,0.4,37' : 'point:40,0.4,40' }
    }
    graph.nodes.push(copy)
    for (const out of outgoing) {
      graph.edges.push({ ...out, id: fork(out.id), from: { ...out.from, nodeId: copy.id },
        to: out.to === join ? join : fork(out.to) })
      if (out.to !== join) pending.push(out.to)
    }
  }
}
