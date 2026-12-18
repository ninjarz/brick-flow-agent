import { classicLandingEdges, expandedLandingEdges, isLateLandingEdge, lateLandingIds, lateLandingNodes, lateLandingPositions, withoutStraitLandingAdjustment } from '../../tests/odysseyLateLandings'
import { describe, expect, it } from 'vitest'
import { withoutRescueCopy } from '../../tests/odysseyRescue'
import { withoutWindBagCopy } from '../../tests/odysseyWindBag'
import { withoutSirenStaging } from '../../tests/odysseySirenStaging'
import type { WorldScenarioGraphNode } from '../types/world'
import { compileSceneArchitecture, inspectSceneArchitecture, parseSceneArchitectureSpec } from './sceneArchitecture'
import { compileArchitecture } from './semanticArchitecture'
import { boundsOf, placeModule } from './semanticArchitecture/placeInScene'
import { validateWorldScenario } from './worldScenarioValidation'

describe('story scene authoring', () => {
  it.each(['odyssey', 'journey-west'])('%s keeps existing story nodes, locations and valid graph references', scene => {
    const reference = inspectSceneArchitecture({ scene })
    const classic = compileSceneArchitecture({ scene, edition: 'classic' })
    const expanded = compileSceneArchitecture({ scene })
    const story = ({ scenario, additionalScenarios }: typeof classic.scene) =>
      [scenario, ...(additionalScenarios ?? [])].map(s => ({
        id: s?.id, edges: s?.graph.edges, areas: s?.areas,
        nodes: s?.graph.nodes.map(node => ({ ...node, description: undefined })),
      }))
    const before = story(classic.scene)
    const after = story(expanded.scene)
    expect(after.map(s => s.id)).toEqual(before.map(s => s.id))
    if (scene === 'odyssey') {
      expect(classic.report.routes.some(route => route.id === 'troy-slipway')).toBe(false)
      const slipway = expanded.report.routes.find(route => route.id === 'troy-slipway')!
      expect(slipway).toMatchObject({ expected: 'open', passes: true, lengthStuds: 40 })
      expect(slipway.checkpoints.find(mark => mark.id === 'board')?.y).toBe(2)
      const inserted = new Set([
        'od-m1-hearth', 'od-m1-guard', 'od-m1-hold', 'od-t2-gate',
        ...Array.from({ length: 6 }, (_, i) => `od-m4-landfall-${i + 1}`),
      ])
      const stoneStaging = [
        ['od-m2-shoulder', 'wait'], ['od-m2-clear-passage', 'wait'],
        ['od-m2-guide', 'action'], ['od-m2-heave', 'delay'], ['od-m2-release', 'check'],
        ['od-m2-open-4', 'action'], ['od-m2-open-5', 'action'],
      ]
      const stoneRows = new Set([
        ...stoneStaging.map(([id]) => id),
        'od-m2-blind-act-1', 'od-m2-blind-act-2', 'od-m2-blind-act-3', 'od-m2-open-2', 'od-m2-open-3',
      ])
      // Compare this changed corridor exactly, including both of its seams,
      // before collapsing it out of the strict cross-edition edge comparison.
      const stoneEdgeNodes = new Set([...stoneRows, 'od-m2-boulder-d', 'od-m2-open-1'])
      const stoneEdges = (edges: typeof before[number]['edges']) =>
        (edges ?? []).filter(edge => stoneEdgeNodes.has(edge.to) || stoneEdgeNodes.has(edge.from.nodeId))
          .map(({ from, to }) => `${from.nodeId}:${from.port}→${to}`).sort()
      const cameraLandings = [
        'od-m1-tp', 'od-m2-tp-aeolia', 'od-m3-tp', 'od-m4-tp-aeaea', 'od-m5-tp-underworld',
        'od-m6-tp-siren', 'od-m7-tp-strait', 'od-m8-tp-thrinacia', 'od-m9-tp-ogygia',
        'od-m9-tp-ithaca', 'od-m10-tp-ithaca',
      ]
      const classicSirenSong = { id: 'od-area-siren-song', name: '塞壬歌声区', shape: { kind: 'circle', x: 15, z: -2, radius: 8 } }
      const deckSirenSong = {
        id: classicSirenSong.id, name: '塞壬礁·黑船桅杆旁', waypointY: 0.4,
        shape: { kind: 'box', minX: 14, maxX: 17, minZ: 2.5, maxZ: 4.5 },
      }
      expect(before.flatMap(s => s.areas ?? []).filter(area => area.id === classicSirenSong.id)).toEqual([classicSirenSong])
      expect(after.flatMap(s => s.areas ?? []).filter(area => area.id === deckSirenSong.id)).toEqual([deckSirenSong])
      const brace = {
        id: 'od-area-cyclops-brace', name: '石门内侧', waypointY: 0.4,
        shape: { kind: 'box', minX: -13.7, maxX: -13.2, minZ: -33.8, maxZ: -30.2, minY: .35, maxY: .45 },
      }
      expect(before.flatMap(s => s.areas ?? []).filter(area => area.id === brace.id)).toEqual([])
      expect(after.flatMap(s => s.areas ?? []).filter(area => area.id === brace.id)).toEqual([brace])
      expect(stoneEdges(before[0].edges)).toEqual([
        'od-m2-ruse-say:out→od-m2-blind-act-1',
        'od-m2-blind-act-1:out→od-m2-blind-act-2', 'od-m2-blind-act-2:out→od-m2-blind-act-3',
        'od-m2-blind-act-3:out→od-m2-boulder-d', 'od-m2-boulder-d:out→od-m2-open-1',
        'od-m2-open-1:out→od-m2-open-2', 'od-m2-open-2:out→od-m2-open-3', 'od-m2-open-3:out→od-m2-sail-wait',
      ].sort())
      expect(stoneEdges(after[0].edges)).toEqual([
        'od-m2-ruse-say:out→od-m2-blind-act-1',
        'od-m2-blind-act-1:out→od-m2-blind-act-2', 'od-m2-blind-act-2:out→od-m2-boulder-d',
        'od-m2-boulder-d:out→od-m2-shoulder',
        'od-m2-shoulder:timeout→od-m2-guide', 'od-m2-release:else→od-m2-guide', 'od-m2-guide:out→od-m2-clear-passage',
        'od-m2-clear-passage:call→od-m2-guide',
        'od-m2-shoulder:press→od-m2-heave', 'od-m2-clear-passage:press→od-m2-heave', 'od-m2-heave:out→od-m2-release',
        ...['od-m2-shoulder', 'od-m2-clear-passage', 'od-m2-release'].flatMap(id => [
          `${id}:weak→od-m2-fall-story`, `${id}:fallen→od-m2-kill-story`,
        ]),
        'od-m2-release:touching→od-m2-open-1',
        'od-m2-open-1:out→od-m2-open-2', 'od-m2-open-2:out→od-m2-open-3', 'od-m2-open-3:out→od-m2-open-4',
        'od-m2-open-4:out→od-m2-open-5', 'od-m2-open-5:out→od-m2-sail-wait',
      ].sort())
      const lateEdges = (edges: typeof before[number]['edges']) =>
        (edges ?? []).filter(isLateLandingEdge).map(({ from, to }) => `${from.nodeId}:${from.port}→${to}`).sort()
      expect(lateEdges(before[0].edges)).toEqual(classicLandingEdges)
      expect(lateEdges(after[0].edges)).toEqual(expandedLandingEdges)
      for (const [id, marker] of Object.entries(lateLandingPositions)) {
        const classic = before[0].areas?.find(area => area.id === id)
        const expanded = after[0].areas?.find(area => area.id === id)
        expect(classic).toBeDefined()
        expect(expanded).toEqual({ ...classic, ...marker })
      }
      for (const [i, classicStory] of before.entries()) {
        const expandedStory = after[i]
        // The new brace is checked above; only the singing zone is moved.
        // Other destinations may gain height without changing their original trigger.
        expect((expandedStory.areas ?? []).filter(area => area.id !== brace.id)).toMatchObject((classicStory.areas ?? []).map(area =>
          area.id === deckSirenSong.id ? deckSirenSong : area))
        const extra = expandedStory.nodes?.filter(node => !classicStory.nodes?.some(old => old.id === node.id)) ?? []
        const stages = classicStory.id === 'od-side-ithaca' ? ['od-t2-gate'] : []
        const insertedActions = i === 0 ? [...inserted].filter(id => id !== 'od-t2-gate') : stages
        expect(extra.map(node => `${node.id}:${node.kind}`).sort()).toEqual([
          ...insertedActions.map(id => `${id}:action`),
          ...(i === 0 ? [
            ...stoneStaging.map(([id, kind]) => `${id}:${kind}`),
            ...lateLandingNodes.map(({ id, kind }) => `${id}:${kind}`),
          ] : []),
        ].sort())
        const normalized = (nodes?: readonly WorldScenarioGraphNode[]) =>
          nodes?.filter(node => !inserted.has(node.id) && !(i === 0 && (stoneRows.has(node.id) || lateLandingIds.has(node.id))))
            .map(withoutRescueCopy).map(withoutSirenStaging).map(withoutWindBagCopy).map(node => ({ ...node, position: undefined }))
        // The expanded voyage follows these landings only. Assert the exact
        // flags before comparing all other action fields, including targets.
        const allowed = classicStory.id === 'od-main-nostos' ? cameraLandings : []
        const teleportFlags = (nodes?: typeof classicStory.nodes) => (nodes ?? []).flatMap(node =>
          node.kind === 'action' && node.action.type === 'teleport' && node.action.focusCamera !== undefined
            ? [{ id: node.id, focusCamera: node.action.focusCamera }] : [])
        expect(teleportFlags(classicStory.nodes)).toEqual([])
        expect(teleportFlags(expandedStory.nodes)).toEqual(allowed.map(id => ({ id, focusCamera: true })))
        const aligned = expandedStory.nodes?.map(withoutStraitLandingAdjustment).map(node => {
          if (node.kind === 'dialogue' && node.id === 'od-m11-say') {
            return { ...node, lines: node.lines.map(line => ({ ...line, text: line.text.replace('南方欧迈俄斯', '北方欧迈俄斯') })) }
          }
          if (node.kind === 'action' && node.action.type === 'set-faction' && node.id.startsWith('od-m13-peace-act-')) {
            const action = { ...node.action }
            delete action.ceasefire
            return { ...node, action }
          }
          if (node.kind === 'action' && node.action.type === 'issue-command' && node.id === 'od-t1-show-son-2') {
            const command = { type: 'move', target: { kind: 'structure', id: 'struct-ithaca-shore' } } as const
            return { ...node, action: { ...node.action, command } }
          }
          if (node.kind !== 'action' || node.action.type !== 'teleport' || !allowed.includes(node.id)) return node
          const action = { ...node.action }
          delete action.focusCamera
          return { ...node, action }
        })
        expect(normalized(aligned)).toEqual(normalized(classicStory.nodes))
        const collapsed = (edges?: typeof classicStory.edges) => {
          // The gate order carries both existing parallel exits from the
          // father/son scene (restore disguise + visit the nurse).
          const links = (edges ?? [])
            .filter(edge => edge.to !== 'od-t2-gate')
            .filter(edge => i !== 0 || !(stoneEdgeNodes.has(edge.to) || stoneEdgeNodes.has(edge.from.nodeId) || isLateLandingEdge(edge)))
            .map(edge => edge.from.nodeId === 'od-t2-gate' ? { ...edge, from: { ...edge.from, nodeId: 'od-t2-clue' } } : edge)
          return links.filter(edge => !inserted.has(edge.from.nodeId)).map(({ from, to }) => {
            const seen = new Set<string>()
            while (inserted.has(to) && !seen.has(to)) {
              seen.add(to)
              const next = links.filter(edge => edge.from.nodeId === to)
              expect(next).toHaveLength(1)
              to = next[0].to
            }
            expect(inserted.has(to)).toBe(false)
            return `${from.nodeId}:${from.port}→${to}`
          }).sort()
        }
        if (stages.length) expect(expandedStory.edges?.filter(edge => edge.to === 'od-t2-gate')).toEqual([
          { id: expect.any(String), from: { nodeId: 'od-t2-clue', port: 'out' }, to: 'od-t2-gate' },
        ])
        expect(collapsed(expandedStory.edges)).toEqual(collapsed(classicStory.edges))
      }
    } else {
      const sealed = expanded.report.routes.find(route => route.id === 'flaming-pass-locked')!
      const crossing = expanded.report.routes.find(route => route.id === 'flaming-pass-open')!
      const fire = expanded.scene.plan.structures?.find(structure => structure.id === 'struct-fire-wall')
      expect(sealed).toMatchObject({ expected: 'locked', passes: true, failure: { reason: 'blocked' } })
      expect(fire?.brickIds).toContain(sealed.failure?.brickId)
      expect(crossing).toMatchObject({ expected: 'open', passes: true, lengthStuds: 72 })
      expect(crossing.checkpoints.find(mark => mark.id === 'fan-lookout')?.y).toBe(4)
      expect(classic.report.routes.some(route => route.id === 'moyun-audience')).toBe(false)
      expect(expanded.report.routes.find(route => route.id === 'moyun-audience'))
        .toMatchObject({ expected: 'open', passes: true, lengthStuds: 30 })
      const classicPeachGrove = { id: 'xy-area-peach-grove', name: '南山桃林', shape: { kind: 'circle', x: 44, z: -14, radius: 3 } }
      const eastBankGrove = {
        id: classicPeachGrove.id, name: '溪东崖畔桃林', waypointY: 0.4,
        shape: { kind: 'circle', x: 98, z: 1, radius: 3 },
      }
      expect(before.flatMap(s => s.areas ?? []).filter(area => area.id === classicPeachGrove.id)).toEqual([classicPeachGrove])
      expect(after.flatMap(s => s.areas ?? []).filter(area => area.id === eastBankGrove.id)).toEqual([eastBankGrove])
      expect(before[0].nodes?.find(node => node.id === 'xy-m2-act-1')).toMatchObject({
        action: { type: 'teleport', target: { kind: 'waypoint', id: 'point:44,0,-14' }, animation: { path: 'arc', durationSeconds: 2 } },
      })
      expect(after[0].nodes?.find(node => node.id === 'xy-m2-act-1')).toMatchObject({
        action: { type: 'teleport', target: { kind: 'waypoint', id: 'point:98,0.4,1' }, animation: { path: 'arc', durationSeconds: 4.8 } },
      })
      for (const [i, classicStory] of before.entries()) {
        const expandedStory = after[i]
        // The classic tree stays on the trail, while the expanded trip
        // crosses the brook. Other classic areas and anchor IDs still survive.
        expect(expandedStory.areas).toEqual(expect.arrayContaining((classicStory.areas ?? []).map(area =>
          expect.objectContaining(area.id === eastBankGrove.id ? eastBankGrove : area))))
        // A new rescue branch may extend a decision and insert an action
        // at the cell; old entry, dialogue and outcome anchors must survive.
        for (const node of classicStory.nodes ?? []) {
          // A branch extension can split one immediate batch into two, or
          // insert an action that stops it being parallel. Its generated
          // join is not an authored anchor; the original actions still are.
          if (node.kind === 'join' && /-parallel-all(?:-\d+)?$/.test(node.id)) continue
          expect(expandedStory.nodes).toContainEqual(expect.objectContaining({ id: node.id, kind: node.kind }))
        }
      }
    }
    expect(expanded.report.brickCount).toBeGreaterThan(classic.report.brickCount)
    expect(reference.expanded.brickCount).toBe(expanded.report.brickCount)
    for (const { plan, world, scenario, additionalScenarios } of [classic.scene, expanded.scene]) {
      const allScenarios = [scenario, ...(additionalScenarios ?? [])].filter(s => s !== undefined)
      const ids = new Set(plan.bricks.map(brick => brick.id))
      expect(ids.size).toBe(plan.bricks.length)
      expect(plan.structures?.every(s => [...s.brickIds, ...(s.roofBrickIds ?? [])].every(id => ids.has(id)))).toBe(true)
      expect(plan.steps.every(step => step.brickIds.every(id => ids.has(id)))).toBe(true)
      for (const story of allScenarios) {
        const errors = validateWorldScenario(story, {
          entityIds: world.entities.map(entity => entity.id), brickIds: ids,
          structureIds: (plan.structures ?? []).map(item => item.id),
          areaIds: allScenarios.flatMap(s => (s.areas ?? []).map(a => a.id)),
        }).filter(issue => issue.severity === 'error')
        expect(errors).toEqual([])
      }
    }
  })

  it('parses bounded recipes and rejects raw bricks, coordinate overflow and duplicate IDs', () => {
    expect(() => parseSceneArchitectureSpec({ scene: 'odyssey', bricks: [] })).toThrow()
    expect(() => parseSceneArchitectureSpec({ scene: 'odyssey', additions: [{ id: 'n', x: Infinity, z: 0, intent: 'hall' }] })).toThrow()
    const sample = { id: 'n', x: 70, z: 0, intent: '凉亭', scale: 'compact' }
    expect(() => parseSceneArchitectureSpec({ scene: 'odyssey', additions: [sample, sample] })).toThrow(/unique/)
    expect(parseSceneArchitectureSpec({ scene: 'odyssey', additions: [sample] }).additions[0].intent).toBe('pavilion')
  })

  it('adds to a vacant plot with distinct IDs and does not change the storyline', () => {
    const scene = 'odyssey'
    const reference = compileSceneArchitecture({ scene, edition: 'classic' })
    const edition = 'classic'
    const addition = { id: 'outlook', x: 60, z: -30, intent: 'pavilion', scale: 'compact', rotation: 1 }
    const changed = compileSceneArchitecture({ scene, edition, additions: [addition] })
    expect({ ...changed.scene.world, id: null }).toEqual({ ...reference.scene.world, id: null })
    expect(changed.scene.scenario).toEqual(reference.scene.scenario)
    expect(changed.scene.plan.bricks.slice(0, reference.report.brickCount)).toEqual(reference.scene.plan.bricks)
    expect(changed.report.structures.at(-1)).toMatchObject({
      id: 'scene-add-outlook', bounds: { minX: 60, minZ: -30 },
    })
    expect(() => compileSceneArchitecture({
      scene, edition, additions: [{ ...addition, id: 'inside', x: 34, z: 23 }],
    })).toThrow(/protected plot point/)
    expect(() => compileSceneArchitecture({
      scene, edition, additions: [addition, { ...addition, id: 'clashes' }],
    })).toThrow(/occupies existing space/)
  })

  it.each([0, 1, 2, 3] as const)('rotates every brick and roof reference as one rigid module (%i quarter turns)', rotation => {
    const prototype = { intent: 'gate', scale: 'compact' } as const
    const original = compileArchitecture(prototype)
    const placed = placeModule({ ...prototype, id: 'portal', x: -17, z: 42, rotation })
    expect(placed.bounds.minX).toBe(-17)
    expect(placed.bounds.minZ).toBe(42)
    expect(placed.bricks.length).toBe(original.bricks.length)
    expect(placed.structure.roofBrickIds?.length).toBe(original.structures?.[0].roofBrickIds?.length)
    const cell = (x: number, y: number, z: number) => `${x}|${y}|${z}`
    const seen = new Set<string>()
    for (const brick of placed.bricks) {
      const bounds = boundsOf(brick)
      for (let x = bounds.minX; x < bounds.maxX - 0.01; x++) {
        for (let z = bounds.minZ; z < bounds.maxZ - 0.01; z++) {
          for (let y = Math.round(bounds.minY / 0.4); y < Math.round(bounds.maxY / 0.4); y++) {
            expect(seen.has(cell(x, y, z))).toBe(false)
            seen.add(cell(x, y, z))
          }
        }
      }
    }
  })
})
