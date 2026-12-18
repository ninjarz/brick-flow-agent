import { expect, it } from 'vitest'
import type { WorldScenarioGraph } from '../types/world'
import { createDefaultWorldScenario } from '../data/worldScenarios'
import { crossAnchorsForLine, extractCrossScenarioLinks } from './worldScenarioCanvasLayout'
import { compactActionChains, createGraphNode, layoutScenarioGraph, resolveGraphPositions } from './worldScenarioGraphAuthoring'

const graph = (ids: string[], pairs: [string,string][]): WorldScenarioGraph => ({
  nodes: ids.map(id => ({ ...createGraphNode('action', { nodes: [], edges: [] }, { zh: true, entityIds: [] }), id })),
  edges: pairs.map(([from,to], i) => ({ id: String(i), from: {nodeId: from, port:'out'}, to })),
})

it('stacks linear actions without collapsing fork, merge, or cross-lane anchors', () => {
  const g = graph(['a','b','c','d','e','f','g','h'], [['a','b'],['b','c'],['c','d'],['d','e'],['d','f'],['e','g'],['f','g'],['g','h']])
  const anchors = crossAnchorsForLine([{ id:'link', kind:'clue', label:'clue', fromScenarioId:'one', fromNodeId:'c', toScenarioId:'two', toNodeId:'other' }], 'one')
  expect(compactActionChains(g, anchors)).toEqual([['a','b']])
  const pos = layoutScenarioGraph(g, anchors)
  expect(pos.b.x).toBe(pos.a.x)
  expect(pos.b.y).toBeGreaterThan(pos.a.y)
  expect(pos.c.x).toBeGreaterThan(pos.b.x)
  expect(pos.e.x).toBe(pos.f.x)
  expect(pos.e.y).not.toBe(pos.f.y)
  expect(pos.g.x).toBeGreaterThan(pos.f.x)
  expect(compactActionChains(graph(['a','b'], [['a','b'],['b','a']]), new Set())).toEqual([])
  g.nodes[0].position = { x:984, y:123 }
  expect(resolveGraphPositions(g).a).toEqual({ x:984,y:123 })
})

it('ships a prearranged built-in without a manual Tidy click', () => {
  const asset = createDefaultWorldScenario('zh-CN','scenario-journey-west-long-road')!
  const lines = [asset.scenario!, ...(asset.additionalScenarios ?? [])]
  const links = extractCrossScenarioLinks(lines,false)
  let runs = 0
  for (const line of lines.filter(line => !line.groups?.length)) {
    const positions = resolveGraphPositions(line.graph)
    for (const chain of compactActionChains(line.graph,crossAnchorsForLine(links,line.id))) {
      ++runs
      for (let i=1;i<chain.length;++i) {
        expect(positions[chain[i]].x).toBe(positions[chain[i-1]].x)
        expect(positions[chain[i]].y).toBeGreaterThan(positions[chain[i-1]].y)
      }
    }
  }
  expect(runs).toBeGreaterThan(0)
})
