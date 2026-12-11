import { describe, expect, it } from 'vitest'
import type { WorldScenarioGraph, WorldScenarioRuntime } from '../types/world'
import { createEmptyWorldState } from './worldEntity'
import { scenarioGraph } from './worldScenarioGraphBuilder'
import {
  LANE_COLLAPSED_HEIGHT,
  LANE_GAP_Y,
  LANE_START_X,
  LANE_START_Y,
  computeScenarioSwimlanes,
  countCrossLinksByNode,
  extractCrossScenarioLinks,
  filterCrossScenarioLinks,
  findSwimlaneAtPoint,
  toLaneLocalPoint,
} from './worldScenarioCanvasLayout'
import { parseStoredWorldState } from './worldStateStorage'

const makeScenario = (
  id: string,
  graph: WorldScenarioGraph,
  overrides: Partial<WorldScenarioRuntime> = {},
): WorldScenarioRuntime => ({
  id,
  assetId: 'test',
  title: id,
  description: id,
  processedEventIds: [],
  graph,
  ...overrides,
})

const simpleLine = (prefix: string) => {
  const g = scenarioGraph()
  const wait = g.wait(`${prefix}-wait`, {
    talk: { eventType: 'interaction', actorId: 'hero', targetId: 'npc' },
  }, { title: `${prefix} wait` })
  g.chain(g.start(`${prefix}-start`), wait)
  g.chain(g.port(wait, 'talk'), g.outcome(`${prefix}-end`, `${prefix}-done`))
  return g.build()
}

describe('unified scenario swimlane layout', () => {
  it('stacks storylines vertically by default and shrinks collapsed swimlanes cleanly', () => {
    const s1 = makeScenario('main', simpleLine('m'))
    const s2 = makeScenario('side', simpleLine('s'))

    const expanded = computeScenarioSwimlanes([s1, s2])
    expect(expanded.lanes).toHaveLength(2)
    expect(expanded.lanes[0]).toMatchObject({ x: LANE_START_X, y: LANE_START_Y, collapsed: false })
    expect(expanded.lanes[1].x).toBe(LANE_START_X)
    expect(expanded.lanes[1].y).toBe(expanded.lanes[0].y + expanded.lanes[0].height + LANE_GAP_Y)

    const collapsed = computeScenarioSwimlanes([s1, s2], { collapsedIds: new Set(['main']) })
    expect(collapsed.lanes[0].collapsed).toBe(true)
    expect(collapsed.lanes[0].height).toBe(LANE_COLLAPSED_HEIGHT)
    expect(collapsed.lanes[1].y).toBe(LANE_START_Y + LANE_COLLAPSED_HEIGHT + LANE_GAP_Y)
  })

  it('respects free 2D lanePosition drag coordinates and converts global points to lane-local coordinates', () => {
    const s1 = makeScenario('main', simpleLine('m'))
    const s2 = makeScenario('side', simpleLine('s'), { lanePosition: { x: 920, y: 80 } })

    const layout = computeScenarioSwimlanes([s1, s2])
    expect(layout.lanes[1]).toMatchObject({ x: 920, y: 80, hasCustomPosition: true })
    expect(layout.bounds.width).toBeGreaterThanOrEqual(920 + layout.lanes[1].width)

    const hit = findSwimlaneAtPoint(layout.lanes, { x: 960, y: 120 })
    expect(hit?.scenario.id).toBe('side')
    const local = toLaneLocalPoint(layout.lanes[1], {
      x: layout.lanes[1].bodyOriginX + 120,
      y: layout.lanes[1].bodyOriginY + 60,
    })
    expect(local).toEqual({ x: 120, y: 60 })

    // Draft drag overrides stored lanePosition live
    const dragging = computeScenarioSwimlanes([s1, s2], {
      draftLanePositions: { side: { x: 400, y: 500 } },
    })
    expect(dragging.lanes[1]).toMatchObject({ x: 400, y: 500 })
  })

  it('persists custom lanePosition through world storage round-trips', () => {
    const s1 = makeScenario('main', simpleLine('m'), { lanePosition: { x: 320, y: 180 } })
    const world = { ...createEmptyWorldState('lane-persist'), scenarios: [s1] }
    const restored = parseStoredWorldState(JSON.parse(JSON.stringify(world)), world.planId)!
    expect(restored.scenarios[0].lanePosition).toEqual({ x: 320, y: 180 })
  })
})

describe('cross-storyline dependency extraction', () => {
  it('detects clue, stage-status, scenario-outcome and campaign control links across storylines', () => {
    const mainBuilder = scenarioGraph()
    const mWait = mainBuilder.wait('m-wait', {
      go: {
        eventType: 'interaction',
        actorId: 'hero',
        targetId: 'npc',
        conditions: {
          mode: 'all',
          conditions: [
            { type: 'clue', entityId: 'hero', clueId: 'secret-key' },
            { type: 'scenario-outcome', scenarioId: 'side', outcomeId: 'side-won' },
          ],
        },
      },
    }, { title: 'Main climax' })
    const mEnd = mainBuilder.outcome('m-end', 'main-ended', { haltCampaign: true })
    mainBuilder.chain(mainBuilder.start('m-start'), mWait)
    mainBuilder.chain(mainBuilder.port(mWait, 'go'), mEnd)

    const sideBuilder = scenarioGraph()
    const sWait = sideBuilder.wait('s-wait', {
      go: {
        eventType: 'interaction',
        actorId: 'hero',
        targetId: 'ally',
        conditions: {
          mode: 'all',
          conditions: [{ type: 'stage-status', scenarioId: 'main', stageId: 'm-wait', status: 'completed' }],
        },
      },
    }, { title: 'Side start' })
    const sGrant = sideBuilder.act('s-grant', {
      type: 'grant-clue',
      entityId: 'hero',
      clue: { id: 'secret-key', text: 'Secret key', kind: 'fact', confidence: 1, tags: [] },
    })
    const sEnd = sideBuilder.outcome('s-end', 'side-won')
    sideBuilder.chain(sideBuilder.start('s-start'), sWait)
    sideBuilder.chain(sideBuilder.port(sWait, 'go'), sGrant, sEnd)

    const main = makeScenario('main', mainBuilder.build(), { campaignId: 'epic' })
    const side = makeScenario('side', sideBuilder.build(), { campaignId: 'epic' })

    const links = extractCrossScenarioLinks([main, side], false)
    expect(links.map((link) => link.kind).sort()).toEqual(['clue', 'control', 'outcome', 'stage'])

    const clueLink = links.find((link) => link.kind === 'clue')!
    expect(clueLink).toMatchObject({ fromScenarioId: 'side', fromNodeId: 's-grant', toScenarioId: 'main', toNodeId: 'm-wait' })

    const stageLink = links.find((link) => link.kind === 'stage')!
    expect(stageLink).toMatchObject({ fromScenarioId: 'main', fromNodeId: 'm-wait', toScenarioId: 'side', toNodeId: 's-wait' })

    const outcomeLink = links.find((link) => link.kind === 'outcome')!
    expect(outcomeLink).toMatchObject({ fromScenarioId: 'side', fromNodeId: 's-end', toScenarioId: 'main', toNodeId: 'm-wait' })

    const controlLink = links.find((link) => link.kind === 'control')!
    expect(controlLink).toMatchObject({ fromScenarioId: 'main', fromNodeId: 'm-end', toScenarioId: 'side' })

    const counts = countCrossLinksByNode(links)
    expect(counts.get('main::m-wait')).toBe(3)
    expect(counts.get('side::s-grant')).toBe(1)

    expect(filterCrossScenarioLinks(links, 'off', { scenarioId: 'main', nodeId: 'm-wait' })).toHaveLength(0)
    expect(filterCrossScenarioLinks(links, 'all', {})).toHaveLength(4)
    expect(filterCrossScenarioLinks(links, 'focus', { scenarioId: 'side', nodeId: 's-grant' })).toHaveLength(1)
    expect(filterCrossScenarioLinks(links, 'focus', { scenarioId: 'main' })).toHaveLength(4)
  })
})
