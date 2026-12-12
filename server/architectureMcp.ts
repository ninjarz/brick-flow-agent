import { once } from 'node:events'
import { stdin, stdout } from 'node:process'
import { brickById } from '../src/data/basicBricks'
import { parseImportedPlan } from '../src/lib/planFileIO'
import { getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../src/lib/planUtils'
import { prepareAnalysisGeometry } from '../src/lib/prepareAnalysisGeometry'
import {
  compileArchitecture, parseSemanticSpec, searchArchitecture, semanticPalettes, semanticScales, semanticSpecSchema,
} from '../src/lib/semanticArchitecture'

type Fields = Record<string, unknown>
const isObject = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const serverInfo = { name: 'brick-flow-architecture', version: '1.0.0' }
const capabilities = { tools: {} }
const instructions = 'Search the catalog first. Validate a small spec before exporting. No tool reads or changes your active scene.'
const tools = [
  {
    name: 'search_architecture',
    description: 'Find supported buildings by Chinese or English name. Omit query to see all IDs, aliases, scales and palettes.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', maxLength: 128 } }, additionalProperties: false },
  },
  {
    name: 'validate_architecture',
    description: 'Check a spec before export. Returns a reusable spec, dimensions in studs, counts and editor rule violations, not individual bricks.',
    inputSchema: semanticSpecSchema,
  },
  {
    name: 'compile_architecture',
    description: 'Export a validated spec as a full BuildPlan. Save result.plan as JSON for manual editor import. This response can be large.',
    inputSchema: semanticSpecSchema,
  },
].map(tool => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true } }))

const toolResult = (structuredContent: Fields, isError = false) => ({
  isError, structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
})

const callTool = async (name: string, args: Fields) => {
  let spec, plan
  try {
    if (name === 'search_architecture') {
      const { query } = args
      if (Object.keys(args).some(key => key !== 'query') || (query !== undefined && typeof query !== 'string')) {
        throw new Error('Only an optional string query is accepted.')
      }
      return toolResult({ matches: searchArchitecture(query), scales: semanticScales, palettes: semanticPalettes })
    }
    spec = parseSemanticSpec(args)
    plan = compileArchitecture(spec)
  } catch (error) {
    return toolResult({ valid: false, error: error instanceof Error ? error.message : 'Invalid spec.' }, true)
  }

  // Check the same normalized geometry the editor would actually open.
  const imported = parseImportedPlan(plan)
  if (!imported?.bricks.length) return toolResult({ valid: false, error: 'Plan is not importable.' }, true)
  const definitions = [...new Set(imported.bricks.map(brick => brickById.get(brick.brickId)))].filter(d => d !== undefined)
  await prepareAnalysisGeometry(definitions, [])
  const issues = validateBuildPlan(imported)
  const blocking = getBlockingBuildPlanIssues(issues)
  const boxes = imported.bricks.map(getBrickBounds).filter(box => box !== undefined)
  // Project roofs may overhang the origin; measure the span, not just the maximum.
  const span = (axis: 'X' | 'Y' | 'Z') => Number((
    Math.max(...boxes.map(box => box[`max${axis}`])) - Math.min(...boxes.map(box => box[`min${axis}`]))
  ).toFixed(4))
  const valid = blocking.length === 0
  return toolResult({
    valid, spec, title: plan.title, brickCount: plan.bricks.length, stepCount: plan.steps.length,
    bounds: { width: span('X'), height: span('Y'), depth: span('Z') },
    issueCount: issues.length, blockingCount: blocking.length, issues: (valid ? issues : blocking).slice(0, 8),
    ...(valid && name === 'compile_architecture' ? { plan } : {}),
  }, !valid)
}

// Legacy clients negotiate once. Modern requests carry their own version and
// capabilities; never depend on a preceding discovery call for those clients.
const modernVersion = '2026-07-28'
const legacyVersions = ['2025-11-25', '2025-06-18']
const supportedVersions = [modernVersion, ...legacyVersions]
const error = (id: string | number | null, code: number, message: string, data?: Fields) =>
  ({ jsonrpc: '2.0', id, error: { code, message, data } })

const createHandler = () => {
  let initialized = false
  return async (request: unknown) => {
    if (!isObject(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return error(null, -32600, 'Invalid request')
    }
    const { id, method, params = {} } = request
    if (id === undefined) return // Notifications, including notifications/initialized, never get a reply.
    if (typeof id !== 'string' && !(typeof id === 'number' && Number.isSafeInteger(id))) {
      return error(null, -32600, 'Invalid request ID')
    }
    const invalid = (message: string) => error(id, -32602, message)
    if (!isObject(params)) return invalid('Expected object params')
    const { _meta: meta = {} } = params
    if (!isObject(meta)) return invalid('Expected object _meta')
    const version = meta['io.modelcontextprotocol/protocolVersion']
    const modern = version !== undefined || method === 'server/discover'
    if (modern) {
      if (typeof version !== 'string' || !isObject(meta['io.modelcontextprotocol/clientCapabilities'])) {
        return invalid('Missing protocol version or client capabilities in _meta')
      }
      if (version !== modernVersion) return error(id, -32022, 'Unsupported protocol version', {
        requested: version, supported: supportedVersions,
      })
    }
    const success = (result: Fields) => ({
      jsonrpc: '2.0', id, result: modern
        ? { resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo }, ...result }
        : result,
    })
    if (method === 'ping') return success({})
    if (method === 'server/discover') return success({ supportedVersions, capabilities, instructions })
    if (method === 'initialize' && !modern) {
      const { protocolVersion, clientInfo } = params
      if (typeof protocolVersion !== 'string' || !isObject(params.capabilities) || !isObject(clientInfo)
        || typeof clientInfo.name !== 'string' || typeof clientInfo.version !== 'string') {
        return invalid('Expected protocolVersion, capabilities and clientInfo')
      }
      initialized = true
      return success({
        protocolVersion: legacyVersions.includes(protocolVersion) ? protocolVersion : legacyVersions[0],
        capabilities, serverInfo, instructions,
      })
    }
    if (method !== 'tools/list' && method !== 'tools/call') return error(id, -32601, 'Method not found')
    if (!modern && !initialized) return invalid('Initialize first or provide per-request MCP metadata')
    if (method === 'tools/list') return success({ tools })
    const { name, arguments: args = {} } = params
    if (typeof name !== 'string' || !tools.some(tool => tool.name === name)) return invalid('Unknown tool')
    if (!isObject(args)) return invalid('Expected object arguments')
    try {
      return success(await callTool(name, args))
    } catch {
      return error(id, -32603, 'Cannot check building geometry. Verify the local structural caches.')
    }
  }
}

// A spec is only a few fields. Discard oversized frames through the next
// newline instead of buffering unbounded input or treating its tail as a call.
const maxFrameBytes = 64 * 1024
async function* readFrames() {
  let line = '', size = 0
  for await (const chunk of stdin.setEncoding('utf8')) {
    const pieces = chunk.split('\n')
    for (const [i, part] of pieces.entries()) {
      size += Buffer.byteLength(part)
      if (size <= maxFrameBytes) line += part
      if (i === pieces.length - 1) break
      if (size > maxFrameBytes) yield error(null, -32600, 'Message exceeds 64 KiB')
      else if (line.trim()) {
        try { yield { request: JSON.parse(line) as unknown } }
        catch { yield error(null, -32700, 'Parse error') }
      }
      line = ''
      size = 0
    }
  }
}

export const serve = async () => {
  const handle = createHandler()
  for await (const frame of readFrames()) {
    const response = 'request' in frame ? await handle(frame.request) : frame
    if (response && !stdout.write(JSON.stringify(response) + '\n')) await once(stdout, 'drain')
  }
}
