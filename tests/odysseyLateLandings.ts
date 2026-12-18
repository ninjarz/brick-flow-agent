import type { WorldScenarioGraphEdge, WorldScenarioGraphNode } from '../src/types/world'

export const lateLandingPositions = {
  'od-area-underworld-pit': { waypointY: .4, waypointOffset: { x: -1, z: -1 } },
  'od-area-strait-scylla': { waypointY: .4, waypointOffset: { x: -3, z: 1 } },
  'od-area-strait-charybdis': { waypointY: .4 },
  'od-area-thrinacia-pasture': { waypointY: .4 },
  'od-area-thrinacia-dock': { waypointY: .4 },
} as const
const arrivalStages = [
  { prefix: 'od-m5-underworld-line', count: 6, from: 'od-m5-tp-underworld', to: 'od-m6' },
  { prefix: 'od-m6-siren-quay', count: 5, from: 'od-m6-tp-siren', to: 'od-m7' },
  { prefix: 'od-m7-strait-line', count: 5, from: 'od-m7-tp-strait', to: 'od-m8' },
  { prefix: 'od-m8-pasture-line', count: 2, from: 'od-m8-tp-thrinacia', to: 'od-m9' },
]
export const lateLandingNodes = arrivalStages.flatMap(({ prefix, count }) => Array.from({ length: count }, (_, i) => [
  { id: `${prefix}-check-${i + 1}`, kind: 'check' as const },
  { id: `${prefix}-${i + 1}`, kind: 'action' as const },
]).flat())
export const lateLandingIds = new Set(lateLandingNodes.map(node => node.id))
export const classicLandingEdges = arrivalStages.map(({ from, to }) => `${from}:out→${to}`).sort()
export const expandedLandingEdges = arrivalStages.flatMap(({ prefix, count, from, to }) => [
  `${from}:out→${prefix}-check-1`,
  ...Array.from({ length: count }, (_, index) => {
    const id = index + 1
    const check = `${prefix}-check-${id}`
    const move = `${prefix}-${id}`
    const tail = id < count ? `${prefix}-check-${id + 1}` : to
    return [`${check}:ready→${move}`, `${move}:out→${tail}`, `${check}:else→${tail}`]
  }).flat(),
]).sort()
const fromLandfall = new Set(arrivalStages.map(stage => stage.from))
export const isLateLandingEdge = ({ from, to }: WorldScenarioGraphEdge) => (
  fromLandfall.has(from.nodeId) || lateLandingIds.has(from.nodeId) || lateLandingIds.has(to)
)
export const withoutStraitLandingAdjustment = (node: WorldScenarioGraphNode) => node.id === 'od-m7-tp-strait'
  && node.kind === 'action' && node.action.type === 'teleport'
  ? { ...node, action: { ...node.action, target: { kind: 'waypoint' as const, id: 'point:35,0,-3' } } }
  : node
