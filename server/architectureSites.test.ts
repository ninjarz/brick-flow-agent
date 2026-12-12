import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compileSceneArchitecture } from '../src/lib/sceneArchitecture'
import { suggestSceneSites } from '../src/lib/sceneSites'

const pavilion = { intent: '凉亭', scale: 'compact', palette: 'jade' }
const request = { scene: 'odyssey', near: 'struct-ithaca-palace', building: pavilion }

describe('suggest_scene_sites', () => {
  it('offers repeatable alternatives that round-trip through the real stdio preview command', () => {
    const entry = fileURLToPath(new URL('./architecture-mcp.mjs', import.meta.url))
    const response = suggestSceneSites(request)
    expect(response.suggestions).toHaveLength(3)
    const messages = [
      { method: 'tools/list' },
      { method: 'tools/call', params: { name: 'suggest_scene_sites', arguments: request } },
      ...response.suggestions.map(({ spec }) => ({
        method: 'tools/call', params: { name: 'preview_scene_architecture', arguments: spec },
      })),
    ]
    const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} }
    const output = execFileSync(process.execPath, [entry], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 25_000,
      input: messages.map(({ method, params }, id) =>
        JSON.stringify({ jsonrpc: '2.0', id, method, params: { ...params, _meta } })).join('\n') + '\n',
    })
    const [list, result, ...previews] = output.trimEnd().split('\n').map(line => JSON.parse(line).result)
    expect(list.tools).toContainEqual(expect.objectContaining({
      name: 'suggest_scene_sites', annotations: expect.objectContaining({ readOnlyHint: true }),
    }))
    expect(result.structuredContent).toEqual(response)
    expect(JSON.parse(result.content[0].text)).toEqual(response)
    expect(previews).toHaveLength(response.suggestions.length)
    for (const [i, preview] of previews.entries()) {
      const { spec, addition, distanceStuds } = response.suggestions[i]
      expect(addition).toMatchObject({ id: 'site-1', intent: 'pavilion', scale: 'compact', palette: 'jade' })
      expect(spec.additions).toEqual([addition])
      expect(distanceStuds).toBeGreaterThan(0)
      expect(preview.isError).toBe(false)
      expect(preview.structuredContent.project.spec).toEqual(spec)
      expect(preview.structuredContent.report.routes).toHaveLength(response.routeChecksPerSite)
    }
  }, 30_000)

  it('keeps the recipe and specified facing, never occupying existing additions or protected plot points', () => {
    const input = {
      scene: 'journey-west', edition: 'expanded', near: { x: -58, z: -43 },
      additions: [{ id: 'site-1', x: -64, z: -48, intent: 'pavilion', scale: 'compact' }],
      building: { intent: 'gate', scale: 'compact', rotation: 3 },
    }
    const original = structuredClone(input)
    const { suggestions, target } = suggestSceneSites(input)
    expect(input).toEqual(original)
    expect(target).toEqual(input.near)
    expect(suggestions).toHaveLength(3)
    const occupied = [{ minX: -64, minZ: -48, maxX: -52, maxZ: -38 }]
    for (const { addition, spec, facing, distanceStuds } of suggestions) {
      expect(addition).toMatchObject({ id: 'site-2', rotation: 3 })
      expect(facing).toBe('+X')
      expect(spec.additions).toHaveLength(2)
      expect(spec.additions[0]).toMatchObject(input.additions[0])
      const { report } = compileSceneArchitecture(spec)
      expect(report.routes.length).toBeGreaterThan(0)
      expect(report.routes.every(route => route.passes)).toBe(true)
      const b = report.structures.at(-1)!.bounds!
      expect(distanceStuds).toBeCloseTo(Math.hypot(target.x - b.maxX, target.z - (b.minZ + b.maxZ) / 2), 1)
      for (const other of occupied) {
        expect(other.minX >= b.maxX || b.minX >= other.maxX || other.minZ >= b.maxZ || b.minZ >= other.maxZ).toBe(true)
      }
      occupied.push(b)
    }
  }, 20_000)

  it('resolves waypoints, handles classic scenes without route probes, and respects an explicit ID', () => {
    const sites = suggestSceneSites({ scene: 'odyssey', edition: 'classic', near: 'troy', building: { ...pavilion, id: 'tea' } })
    expect(sites.target.id).toBe('troy')
    expect(sites.routeChecksPerSite).toBe(0)
    expect(sites.suggestions[0].addition.id).toBe('tea')
    expect(sites.suggestions[0].spec.edition).toBe('classic')
  }, 10_000)

  it('does not silently widen the radius or switch buildings when there is no nearby space', () => {
    const nearby = suggestSceneSites({ ...request, maxDistanceStuds: 1 })
    expect(nearby.suggestions).toEqual([])
    expect(nearby.guidance).toMatch(/maxDistanceStuds/)
    const expanded = suggestSceneSites({ ...request, maxDistanceStuds: 35 })
    expect(expanded.suggestions.length).toBeGreaterThan(0)
    expect(expanded.suggestions.every(s => s.distanceStuds <= 35 && s.addition.intent === 'pavilion')).toBe(true)
  }, 15_000)

  it('rejects ambiguous input, invalid base scenes, duplicate IDs and exhausted addition budgets', () => {
    const previous = { id: 'port', intent: 'gate', scale: 'compact', x: -74, z: -43, rotation: 1 }
    expect(() => suggestSceneSites({ ...request, near: 'not-a-landmark' })).toThrow(/landmark/)
    expect(() => suggestSceneSites({ ...request, near: { x: Infinity, z: 0 } })).toThrow(/bounded/)
    expect(() => suggestSceneSites({ ...request, maxDistanceStuds: 0 })).toThrow(/maxDistanceStuds/)
    expect(() => suggestSceneSites({ ...request, building: { ...pavilion, x: 5 } })).toThrow(/coordinates/)
    expect(() => suggestSceneSites({ ...request, building: { ...pavilion, rotation: 4 } })).toThrow(/Rotation/)
    expect(() => suggestSceneSites({ ...request, additions: [{ ...previous, x: -54, z: -40 }] })).toThrow(/protected/)
    expect(() => suggestSceneSites({ ...request, additions: [previous], building: { ...pavilion, id: 'port' } })).toThrow(/unique/)
    const additions = Array.from({ length: 8 }, (_, i) => ({ ...previous, id: `port-${i}` }))
    expect(() => suggestSceneSites({ ...request, additions })).toThrow(/slots/)
  }, 10_000)
})
