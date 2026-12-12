/** Compact MCP handoff. Bump the version when an existing recipe changes meaning. */
export const sceneProjectFormat = 'brick-flow-scene-spec/v1'

export const isSceneProject = (value: unknown): value is { format: typeof sceneProjectFormat; spec?: unknown } =>
  typeof value === 'object' && value !== null && 'format' in value && value.format === sceneProjectFormat
