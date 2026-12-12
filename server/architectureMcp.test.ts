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
    cwd: tmpdir(), encoding: 'utf8', timeout: 20_000,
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
    expect(list.tools).toHaveLength(3)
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
