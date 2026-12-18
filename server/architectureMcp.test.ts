import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const entry = fileURLToPath(new URL('./architecture-mcp.mjs', import.meta.url))
const request = (id: number | string, method: string, params = {}) => ({ jsonrpc: '2.0', id, method, params })
const call = (id: number, name: string, args = {}) => request(id, 'tools/call', { name, arguments: args })
const initialize = request(0, 'initialize', {
  protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
})
const initialized = { jsonrpc: '2.0', method: 'notifications/initialized' }

// Exercise the actual client command outside the repo, including stdin EOF
// and the guarantee that stdout contains only one JSON object per response.
const run = (...messages: (object | string)[]) => {
  const child = spawnSync(process.execPath, [entry], {
    // A full story includes both the structured response and its text mirror.
    cwd: tmpdir(), encoding: 'utf8', timeout: 20_000, maxBuffer: 16 * 1024 * 1024,
    input: messages.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join('\r\n') + '\r\n',
  })
  expect(child.error).toBeUndefined()
  expect(child.status, child.stderr).toBe(0)
  return child.stdout.trimEnd().split('\n').map(line => JSON.parse(line))
}

describe('architecture MCP over stdio', () => {
  it('negotiates, discovers and validates before exporting an importable plan', () => {
    const spec = { intent: '凉亭', scale: 'compact', palette: 'jade' }
    const replies = run(initialize, initialized, request('list', 'tools/list'),
      call(2, 'search_architecture', { query: '凉亭' }),
      call(3, 'validate_architecture', spec), call(4, 'compile_architecture', spec), request(5, 'ping'))
    expect(replies.map(r => r.id)).toEqual([0, 'list', 2, 3, 4, 5])
    const [hello, list, search, preview, exported, ping] = replies.map(r => r.result)
    expect(hello).toMatchObject({ protocolVersion: '2025-11-25', capabilities: { tools: {} } })
    expect(list.tools.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining([
      'search_architecture', 'validate_architecture', 'compile_architecture', 'list_scene_architecture',
      'inspect_scene_architecture', 'preview_scene_architecture', 'compile_scene_architecture',
    ]))
    for (const tool of list.tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false })
      expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
    }
    expect(search.structuredContent.matches).toMatchObject([{ id: 'pavilion' }])
    expect(preview.structuredContent).toMatchObject({
      valid: true, blockingCount: 0, spec: { ...spec, intent: 'pavilion' },
    })
    expect(preview.structuredContent).not.toHaveProperty('plan')
    const { plan, ...summary } = exported.structuredContent
    expect(summary).toEqual(preview.structuredContent)
    expect(plan.bricks.length).toBeGreaterThan(0)
    expect(summary.brickCount).toBe(plan.bricks.length)
    expect(summary.stepCount).toBe(plan.steps.length)
    expect(JSON.parse(exported.content[0].text)).toEqual(exported.structuredContent)
    expect(ping).toEqual({})
  }, 25_000)

  it('preflights actual part palette fallback, exact and equivalent colors without placing bricks', () => {
    const check = (partId: string, requestedColor: string) => ({ partId, requestedColor })
    const [, discovery, unsupported, supported, equivalent, normal, invalid, typo, unknown, ping] =
      run(initialize, initialized, request(1, 'tools/list'),
        call(2, 'search_architecture', { paletteCheck: check('plate-2x8', 'lego-72') }),
        call(3, 'search_architecture', { paletteCheck: check('plate-2x8', 'lego-28') }),
        call(4, 'search_architecture', { query: '凉亭', paletteCheck: check('brick-1x4', 'dark-gray') }),
        call(5, 'search_architecture', { query: '凉亭' }),
        call(6, 'search_architecture', { paletteCheck: { ...check('plate-2x8', 'lego-72'), extra: true } }),
        call(7, 'search_architecture', { paletteCheck: check('plate-2x8', 'not-a-color') }),
        call(8, 'search_architecture', { paletteCheck: check('not-a-part', 'blue') }), request(9, 'ping'))
      .map(row => row.result)
    expect(discovery.tools.find(({ name }: { name: string }) => name === 'search_architecture').inputSchema)
      .toMatchObject({ properties: { paletteCheck: { required: ['partId', 'requestedColor'], additionalProperties: false } } })
    const failed = unsupported.structuredContent.paletteCheck
    expect(failed).toMatchObject({
      partId: 'plate-2x8', requestedColorId: 'lego-72', placedColorId: 'red', match: 'fallback', warning: expect.any(String),
    })
    expect(failed.availableColors).toContainEqual({ id: 'lego-28', hex: '#897D62', opacity: 1 })
    expect(failed.availableColors).not.toContainEqual(expect.objectContaining({ id: 'lego-72' }))
    expect(Object.keys(unsupported.structuredContent)).toEqual(['paletteCheck'])
    expect(JSON.parse(unsupported.content[0].text)).toEqual(unsupported.structuredContent)
    expect(supported.structuredContent.paletteCheck).toMatchObject({ placedColorId: 'lego-28', match: 'exact' })
    expect(supported.structuredContent.paletteCheck).not.toHaveProperty('warning')
    const { paletteCheck, ...baseSearch } = equivalent.structuredContent
    expect(paletteCheck).toMatchObject({ placedColorId: 'lego-72', match: 'equivalent' })
    expect(baseSearch).toEqual(normal.structuredContent)
    expect(baseSearch.matches).toMatchObject([{ id: 'pavilion' }])
    for (const rejected of [invalid, typo, unknown]) {
      expect(rejected).toMatchObject({ isError: true, structuredContent: { valid: false, error: expect.any(String) } })
    }
    expect(ping).toEqual({})
  }, 25_000)

  it('audits real rain-court palette slots in order without changing single checks or searches', () => {
    const slots = ['brick-2x4', 'brick-2x8'].flatMap(partId =>
      ['lego-72', 'gray', 'lego-28'].map(requestedColor => ({ partId, requestedColor })))
    slots.push({ partId: 'brick-1x4', requestedColor: 'dark-gray' }) // alias for the basalt stair
    const search = (id: number, args: object) => call(id, 'search_architecture', args)
    const [, before, batch, ...tail] = run(initialize, search(1, { query: '凉亭' }), search(2, { paletteChecks: slots }),
      ...slots.map((paletteCheck, i) => search(10 + i, { paletteCheck })), search(30, { query: '凉亭' }))
      .map(row => row.result)
    expect(tail.pop()).toEqual(before)
    expect(batch.isError).toBe(false)
    expect(Object.keys(batch.structuredContent)).toEqual(['paletteChecks'])
    expect(JSON.parse(batch.content[0].text)).toEqual(batch.structuredContent)
    const expected = tail.map(single => {
      const { availableColors, ...item } = single.structuredContent.paletteCheck
      return item.match === 'fallback' ? { ...item, availableColors } : item
    })
    expect(batch.structuredContent.paletteChecks).toEqual(expected)
    expect(expected.map(item => item.match)).toEqual(['fallback', 'exact', 'exact', 'exact', 'exact', 'fallback', 'equivalent'])
    expect(expected[0]).toMatchObject({ partId: 'brick-2x4', placedColorId: 'red', availableColors: expect.arrayContaining([expect.objectContaining({ id: 'black' })]) })
    expect(expected[5]).toMatchObject({ partId: 'brick-2x8', placedColorId: 'red', availableColors: expect.arrayContaining([expect.objectContaining({ id: 'tan' })]) })
  }, 25_000)

  it('enforces palette audit boundaries and identifies malformed entries without a partial result', () => {
    const slot = { partId: 'brick-2x4', requestedColor: 'gray' }
    const full = Array.from({ length: 16 }, () => slot)
    const bad: object[] = [
      { paletteChecks: [] }, { paletteChecks: [...full, slot] }, { paletteChecks: {} },
      { paletteChecks: [slot], query: '凉亭' }, { paletteChecks: [slot], paletteCheck: slot },
      ...[null, { ...slot, extra: true }, { ...slot, partId: 'no-such-brick' }, { ...slot, requestedColor: 'no-such-color' }]
        .map(invalid => ({ paletteChecks: [slot, invalid] })),
    ]
    const [, discovery, accepted, ...rest] = run(initialize, request(1, 'tools/list'),
      call(2, 'search_architecture', { paletteChecks: full }),
      ...bad.map((args, i) => call(i + 3, 'search_architecture', args)), request(20, 'ping')).map(row => row.result)
    const schema = discovery.tools.find(({ name }: { name: string }) => name === 'search_architecture').inputSchema
    expect(schema.properties.paletteChecks).toMatchObject({ type: 'array', minItems: 1, maxItems: 16 })
    expect(schema).not.toHaveProperty('not')
    expect(accepted.structuredContent.paletteChecks).toHaveLength(16)
    expect(rest.pop()).toEqual({})
    for (const [i, error] of rest.entries()) {
      expect(error.isError).toBe(true)
      expect(error.structuredContent).toEqual({ valid: false, error: i < 5 ? expect.any(String) : expect.stringContaining('paletteChecks[1]:') })
    }
  }, 25_000)

  it('previews an addition without mutating the story and exports playable scene data, not just bricks', () => {
    const map = { scene: 'odyssey' }
    // The former site (-74, -43) belongs to the expanded Troy slipway.
    const spec = { ...map, additions: [{ id: 'port', intent: '山门', scale: 'compact', x: -86, z: -43, rotation: 1 }] }
    const [, catalog, inspection, preview, exported, untouched, west] = run(initialize, initialized,
      call(1, 'list_scene_architecture'), call(2, 'inspect_scene_architecture', map),
      call(3, 'preview_scene_architecture', spec), call(4, 'compile_scene_architecture', spec),
      call(5, 'preview_scene_architecture', map), call(6, 'compile_scene_architecture', { scene: 'journey-west', edition: 'classic' }),
    ).map(row => row.result.structuredContent)
    expect(catalog.scenes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'odyssey' }), expect.objectContaining({ id: 'journey-west' }),
    ]))
    expect(inspection.report.protectedPoints.length).toBeGreaterThan(0)
    expect(inspection.report.classic.structures.length).toBeGreaterThan(0)
    expect(inspection.report.expanded.brickCount).toBeGreaterThan(inspection.report.classic.brickCount)
    expect(untouched.report.brickCount).toBe(inspection.report.expanded.brickCount)
    expect(preview).not.toHaveProperty('scene')
    expect(preview.spec).toMatchObject({ edition: 'expanded', additions: [{ id: 'port', intent: 'gate' }] })
    expect(preview.project).toEqual({ format: 'brick-flow-scene-spec/v1', spec: preview.spec })
    expect(JSON.stringify(preview.project).length).toBeLessThan(512)
    expect(preview.report.brickCount).toBeGreaterThan(untouched.report.brickCount)
    expect(preview.report.routes).toContainEqual(expect.objectContaining({
      id: 'aeaea-terrace', expected: 'open', passes: true,
      checkpoints: expect.arrayContaining([expect.objectContaining({ id: 'seaward', y: 6.8 })]),
    }))
    expect(preview.report.routes).toContainEqual(expect.objectContaining({
      id: 'aeolia-lookout', expected: 'open', passes: true,
      checkpoints: expect.arrayContaining([
        expect.objectContaining({ id: 'landfall', y: .4 }),
        expect.objectContaining({ id: 'wind-lookout', y: 6.8 }),
      ]),
    }))
    const { scene, ...summary } = exported
    expect(summary).toEqual(preview)
    expect(scene.plan.structures).toContainEqual(expect.objectContaining({ id: 'scene-add-port' }))
    expect(west.report).toMatchObject({ scene: 'journey-west', edition: 'classic' })
    expect(west.report.routes).toEqual(expect.arrayContaining([
      expect.objectContaining({ expected: 'locked', passes: true }),
      expect.objectContaining({ expected: 'open', passes: true }),
    ]))
    for (const result of [exported, west]) {
      expect(result.scene.plan.bricks).toHaveLength(result.report.brickCount)
      expect(result.scene.world.planId).toBe(result.scene.plan.id)
      expect(result.scene.world.entities.length).toBeGreaterThan(0)
      expect(result.scene.scenario.graph.nodes.length).toBeGreaterThan(0)
      expect(result.scene.additionalScenarios.length).toBeGreaterThan(0)
    }
  }, 25_000)

  it('compares one local swap without exporting the whole map or accepting live edits', () => {
    const before = { scene: 'journey-west', edition: 'classic' }
    const after = { ...before, rebuild: { target: 'struct-moyun-cave', variant: 'expanded' } }
    const replies = run(initialize, initialized, request(1, 'tools/list'),
      call(2, 'preview_scene_renovation', { before, after }),
      call(3, 'preview_scene_renovation', { before, after, apply: true }),
      call(4, 'preview_scene_renovation', { before, after: before }),
      call(5, 'preview_scene_architecture', after))
    expect(replies.map(r => r.id)).toEqual([0, 1, 2, 3, 4, 5])
    const [, list, preview, unsafe, noop, expected] = replies.map(r => r.result)
    expect(list.tools).toContainEqual(expect.objectContaining({
      name: 'preview_scene_renovation', annotations: expect.objectContaining({ readOnlyHint: true, openWorldHint: false }),
      inputSchema: expect.objectContaining({ required: ['before', 'after'], additionalProperties: false }),
    }))
    const data = preview.structuredContent
    expect(preview.isError).toBe(false)
    expect(data).toMatchObject({
      valid: true, blockingCount: 0, beforeProject: { format: 'brick-flow-scene-spec/v1', spec: before },
      report: { target: after.rebuild.target, before: { routeId: 'moyun-porch', routeChecked: true },
        after: { routeId: 'moyun-audience', routeChecked: true, roofBrickCount: 83 } },
    })
    expect(data.afterProject).toEqual(expected.structuredContent.project)
    expect(data).not.toHaveProperty('plan')
    expect(data).not.toHaveProperty('scene')
    expect(preview.content[0].text.length).toBeLessThan(4096)
    expect(JSON.parse(preview.content[0].text)).toEqual(data)
    for (const rejected of [unsafe, noop]) {
      expect(rejected).toMatchObject({ isError: true, structuredContent: { valid: false, error: expect.any(String) } })
      expect(rejected.structuredContent).not.toHaveProperty('afterProject')
    }
  }, 25_000)

  it('reports the White Bone Ridge forest, inn and eastern niche as a checked walk', () => {
    const [, preview] = run(initialize, initialized,
      call(1, 'preview_scene_architecture', { scene: 'journey-west', edition: 'expanded' }))
    expect(preview.result.structuredContent.report.routes).toContainEqual(expect.objectContaining({
      id: 'baihu-ridge-inn-and-recess', expected: 'open', passes: true,
      checkpoints: expect.arrayContaining([
        expect.objectContaining({ id: 'black-pine', y: .4 }),
        expect.objectContaining({ id: 'tea-room', y: 1.2 }),
        expect.objectContaining({ id: 'east-recess', y: 1.6 }),
      ]),
    }))
  }, 25_000)

  it('rejects extra parameters, unsupported scenes, and conflicts without returning a partial scene', () => {
    const replies = run(initialize, initialized,
      call(1, 'list_scene_architecture', { path: 'unused' }),
      call(2, 'inspect_scene_architecture', { scene: 'unlisted' }),
      call(3, 'compile_scene_architecture', { scene: 'journey-west', edition: 'other' }),
      call(4, 'preview_scene_architecture', { scene: 'odyssey', additions: [
        { id: 'port', intent: 'gate', scale: 'compact', x: -54, z: -40 },
      ] }),
      call(5, 'compile_scene_architecture', { scene: 'journey-west', additions: [
        { id: 'tea', intent: 'pavilion', scale: 'compact', x: -64, z: -48 },
        { id: 'overlap', intent: 'pavilion', scale: 'compact', x: -64, z: -48 },
      ] }),
      request(6, 'ping'))
    expect(replies.map(r => r.id)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(replies[4].result.structuredContent.error).toMatch(/protected plot point/)
    expect(replies[5].result.structuredContent.error).toContain('scene-add-tea')
    for (const { result } of replies.slice(1, -1)) {
      expect(result).toMatchObject({ isError: true, structuredContent: { valid: false, error: expect.any(String) } })
      expect(result.structuredContent).not.toHaveProperty('scene')
      expect(result.structuredContent).not.toHaveProperty('project')
    }
    expect(replies.at(-1).result).toEqual({})
  }, 25_000)

  it('keeps the stream usable after malformed frames, unknown tools and bad specs', () => {
    const replies = run('{', 'x'.repeat(70_000), initialize, initialized,
      request('oops', 'unknown'), call(1, 'not_a_tool'),
      call(2, 'search_architecture', { query: '亭'.repeat(129) }),
      call(3, 'compile_architecture', { intent: 'unlisted' }),
      call(4, 'compile_architecture', { intent: 'hall', path: 'unused' }),
      call(5, 'validate_architecture', { intent: 'gate', scale: 9 }), request(6, 'ping'))
    expect(replies.map(r => r.id)).toEqual([null, null, 0, 'oops', 1, 2, 3, 4, 5, 6])
    expect(replies.flatMap(r => r.error?.code ?? [])).toEqual([-32700, -32600, -32601, -32602])
    for (const { result } of replies.slice(5, -1)) {
      expect(result).toMatchObject({ isError: true, structuredContent: { valid: false, error: expect.any(String) } })
      expect(result.structuredContent).not.toHaveProperty('plan')
    }
    expect(replies.at(-1).result).toEqual({})
  }, 25_000)

  it('serves stateless clients without relying on initialization or prior discovery', () => {
    const metadata = (version = '2026-07-28') => ({ _meta: {
      'io.modelcontextprotocol/protocolVersion': version,
      'io.modelcontextprotocol/clientCapabilities': {},
    } })
    const [list, discover, unknown, missing, search] = run(
      request(1, 'tools/list', metadata()), request(2, 'server/discover', metadata()),
      request(3, 'tools/list', metadata('future')), request(4, 'tools/list'),
      request(5, 'tools/call', { ...metadata(), name: 'search_architecture' }))
    expect(list.result.resultType).toBe('complete')
    expect(discover.result.supportedVersions).toContain('2026-07-28')
    expect(unknown.error).toMatchObject({ code: -32022, data: { requested: 'future' } })
    expect(missing.error.code).toBe(-32602)
    expect(search.result.structuredContent.matches.length).toBeGreaterThan(1)
  }, 25_000)
})
