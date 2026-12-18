import { once } from 'node:events'
import { stdin, stdout } from 'node:process'
import { brickById, colorHex, colorOpacity } from '../src/data/basicBricks'
import { resolveValidPartColor } from '../src/lib/brickArchitecture/builder'
import { resolveColorId, resolvePartColor } from '../src/lib/colorIds'
import { parseImportedPlan } from '../src/lib/planFileIO'
import { getBlockingBuildPlanIssues, getBrickBounds, validateBuildPlan } from '../src/lib/planUtils'
import { prepareAnalysisGeometry } from '../src/lib/prepareAnalysisGeometry'
import {
  compileSceneArchitecture, inspectSceneArchitecture, listSceneArchitecture, sceneCompileSchema, sceneInspectSchema,
} from '../src/lib/sceneArchitecture'
import { sceneProjectFormat } from '../src/lib/sceneProject'
import { previewSceneRenovation, sceneRenovationSchema } from '../src/lib/sceneRenovation'
import { sceneSitesSchema, suggestSceneSites } from '../src/lib/sceneSites'
import {
  compileArchitecture, parseSemanticSpec, searchArchitecture, semanticPalettes, semanticScales, semanticSpecSchema,
} from '../src/lib/semanticArchitecture'

type Fields = Record<string, unknown>
const isObject = (value: unknown): value is Fields =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const serverInfo = { name: 'brick-flow-architecture', version: '1.4.0' }
const capabilities = { tools: {} }
const instructions = 'Search the catalog for individual buildings. For stories, inspect rebuildTargets, compare local variants with preview_scene_renovation or use suggest_scene_sites for additions. Preview before export. Expanded is the default; classic retains legacy gameplay. No tool reads or changes your active scene.'
const maxPaletteSlots = 16
const paletteSlotSchema = {
  type: 'object',
  description: 'Example: {partId:"plate-2x8",requestedColor:"lego-72"}. Check exact part colors before authoring.',
  properties: {
    partId: { type: 'string', minLength: 1, maxLength: 128 },
    requestedColor: { type: 'string', minLength: 1, maxLength: 64 },
  },
  required: ['partId', 'requestedColor'],
  additionalProperties: false,
}
const tools = [
  {
    name: 'search_architecture',
    description: 'Find supported buildings and theme palettes. For a custom build, pass paletteCheck with a part ID and requested color to see whether the real part supports it and what the builder would place. Use paletteChecks alone to audit a recipe.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', maxLength: 128 },
        paletteCheck: paletteSlotSchema,
        paletteChecks: {
          type: 'array', minItems: 1, maxItems: maxPaletteSlots, items: paletteSlotSchema,
          description: 'Pass alone. Audit part/color pairs in order; alternatives are included for fallback slots.',
        },
      },
      additionalProperties: false,
    },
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
  {
    name: 'list_scene_architecture',
    description: 'List supported built-in story scenes and available editions. These are templates, not your open project.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'inspect_scene_architecture',
    description: 'Compare classic and expanded layouts. Read report.rebuildTargets for the permitted local geometry swap. Check protected plot points and routes before choosing sites.',
    inputSchema: sceneInspectSchema,
  },
  {
    name: 'suggest_scene_sites',
    description: 'Find up to three checked alternative sites for one building. Include the current scene recipe and prior additions. For example, near: "struct-ithaca-palace", building: {intent:"pavilion"}. Send one returned spec to preview_scene_architecture.',
    inputSchema: sceneSitesSchema,
  },
  {
    name: 'preview_scene_renovation',
    description: 'Dry-run a Troy shore or Moyun cave swap. Supply before and after scene specs differing only in rebuild. Compare local parts and routes; afterProject is a full-scene import recipe, not a live patch. Use the editor for one local undoable change.',
    inputSchema: sceneRenovationSchema,
  },
  {
    name: 'preview_scene_architecture',
    description: 'Check a campaign edition, optional rebuild {target,variant}, additions and static routes. Remove rebuild to restore the original geometry. Save structuredContent.project for import into this editor version. Does not read the active project.',
    inputSchema: sceneCompileSchema,
  },
  {
    name: 'compile_scene_architecture',
    description: 'Export a full story snapshot (large). Save structuredContent.scene as JSON, not just the plan, to include cast and story. For small JSON, use preview_scene_architecture and save structuredContent.project instead. No file is written.',
    inputSchema: sceneCompileSchema,
  },
].map(tool => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true } }))

const toolResult = (structuredContent: Fields, isError = false) => ({
  isError, structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
})

function inspectPartPalette(input: unknown) {
  if (!isObject(input) || Object.keys(input).some(key => key !== 'partId' && key !== 'requestedColor')) {
    throw new Error('paletteCheck needs only partId and requestedColor.')
  }
  const { partId, requestedColor } = input
  if (typeof partId !== 'string' || !partId || partId.length > 128 ||
      typeof requestedColor !== 'string' || !requestedColor.trim() || requestedColor.length > 64) {
    throw new Error('paletteCheck needs a part ID (up to 128 characters) and color (up to 64 characters).')
  }
  const part = brickById.get(partId)
  if (!part) throw new Error('Unknown partId. Use the exact ID from the Parts catalogue.')
  const requestedColorId = resolveColorId(requestedColor)
  if (!requestedColorId) throw new Error('Unknown requestedColor. Use a recognized name or lego-N color ID.')
  const compatible = resolvePartColor(part.colors, requestedColorId)
  const placedColorId = compatible ?? resolveValidPartColor(part.colors, requestedColorId)
  return {
    partId, requestedColor, requestedColorId, placedColorId,
    match: !compatible ? 'fallback' : compatible === requestedColorId ? 'exact' : 'equivalent',
    ...(compatible ? {} : {
      warning: 'This part does not carry the requested color. Choose an exact ID from availableColors to avoid a fallback.',
    }),
    availableColors: part.colors.map(id => ({ id, hex: colorHex[id], opacity: colorOpacity[id] })),
  }
}

async function checkGeometry(plan: NonNullable<ReturnType<typeof parseImportedPlan>>) {
  const definitions = [...new Set(plan.bricks.map(brick => brickById.get(brick.brickId)))].filter(d => d !== undefined)
  await prepareAnalysisGeometry(definitions, [])
  const issues = validateBuildPlan(plan)
  return { issues, blocking: getBlockingBuildPlanIssues(issues) }
}

const callTool = async (name: string, args: Fields) => {
  let spec, plan
  try {
    if (name === 'list_scene_architecture') {
      if (Object.keys(args).length) throw new Error('list_scene_architecture takes no arguments.')
      return toolResult({ scenes: listSceneArchitecture() })
    }
    if (name === 'inspect_scene_architecture') {
      return toolResult({ report: inspectSceneArchitecture(args) })
    }
    if (name === 'suggest_scene_sites') return toolResult(suggestSceneSites(args))
    if (name === 'preview_scene_renovation') {
      const { plan: candidate, ...preview } = previewSceneRenovation(args)
      const { issues, blocking } = await checkGeometry(candidate)
      if (blocking.length) return toolResult({
        valid: false, error: 'After geometry failed editor validation.', blockingCount: blocking.length, issues: blocking.slice(0, 8),
      }, true)
      return toolResult({ valid: true, ...preview, issueCount: issues.length, blockingCount: 0 })
    }
    if (name === 'preview_scene_architecture' || name === 'compile_scene_architecture') {
      // The story compiler checks placements, protected story points and routes.
      // A whole map is not a single freestanding, inventory-limited model.
      const { spec, report, scene } = compileSceneArchitecture(args)
      return toolResult({
        valid: true, spec, report, project: { format: sceneProjectFormat, spec },
        ...(name === 'compile_scene_architecture' ? { scene } : {}),
      })
    }
    if (name === 'search_architecture') {
      if (args.paletteChecks !== undefined) {
        const slots = args.paletteChecks
        if (Object.keys(args).length !== 1) throw new Error('Pass paletteChecks alone.')
        if (!Array.isArray(slots) || !slots.length || slots.length > maxPaletteSlots)
          throw new Error(`paletteChecks must contain 1 to ${maxPaletteSlots} part/color pairs.`)
        const paletteChecks = slots.map((slot, index) => {
          try {
            const { availableColors, ...result } = inspectPartPalette(slot)
            return result.match === 'fallback' ? { ...result, availableColors } : result
          } catch (cause) {
            throw new Error(`paletteChecks[${index}]: ${cause instanceof Error ? cause.message : 'Invalid part/color pair.'}`)
          }
        })
        return toolResult({ paletteChecks })
      }
      const { query, paletteCheck } = args
      if (Object.keys(args).some(key => key !== 'query' && key !== 'paletteCheck') ||
          (query !== undefined && typeof query !== 'string')) {
        throw new Error('Use an optional string query and/or a paletteCheck object.')
      }
      return toolResult({
        ...(paletteCheck === undefined || query !== undefined ? {
          matches: searchArchitecture(query), scales: semanticScales, palettes: semanticPalettes,
        } : {}),
        ...(paletteCheck === undefined ? {} : { paletteCheck: inspectPartPalette(paletteCheck) }),
      })
    }
    spec = parseSemanticSpec(args)
    plan = compileArchitecture(spec)
  } catch (error) {
    return toolResult({ valid: false, error: error instanceof Error ? error.message : 'Invalid spec.' }, true)
  }

  // Check the same normalized geometry the editor would actually open.
  const imported = parseImportedPlan(plan)
  if (!imported?.bricks.length) return toolResult({ valid: false, error: 'Plan is not importable.' }, true)
  const { issues, blocking } = await checkGeometry(imported)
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
