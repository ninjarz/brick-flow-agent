import { allied, hostile, type Diplomacy } from './worldCombatDiplomacy'
import {
  defaultWorldSettings,
  type WorldEntity,
  type WorldPlayerControlScope,
  type WorldSettings,
  type WorldState,
} from '../types/world'
import { safeStorage } from './safeStorage'

export const WORLD_SETTINGS_STORAGE_KEY = 'brick-flow-world-settings-by-scene'

const isPlayerControlScope = (value: unknown): value is WorldPlayerControlScope => (
  value === 'all' || value === 'player-only' || value === 'whitelist'
)

const normalizeEntityIdList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return []
  return Array.from(new Set(
    value
      .filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
      .map((id) => id.trim().slice(0, 160)),
  )).slice(0, 64)
}

const readSettingsMap = (): Record<string, Partial<WorldSettings>> => {
  const raw = safeStorage.getItem(WORLD_SETTINGS_STORAGE_KEY)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, Partial<WorldSettings>>)
      : {}
  } catch {
    return {}
  }
}

export const getWorldSettingsScopeKey = (world: { scenarioAssetId?: string; scenarios?: Array<{ assetId?: string }>; planId: string }): string => (
  world.scenarioAssetId ?? world.scenarios?.[0]?.assetId ?? world.planId
)

const hasStoryScenarios = (world: { scenarios?: Array<{ assetId?: string }> }) => (
  (world.scenarios?.length ?? 0) > 0
)

type WorldSettingsContext = {
  scenarioAssetId?: string
  scenarios?: Array<{ assetId?: string }>
  planId: string
}

const nameplateDefaultByScenario = new Map<string, boolean>([
  ['scenario-border-tavern', true],
  ['scenario-journey-west-flaming-mountain', true],
  ['scenario-journey-west-long-road', true],
  ['scenario-odyssey-nostos', true],
  ['scenario-arthur-holy-grail', true],
  ['scenario-harry-potter-philosophers-stone', true],
  ['scenario-siege-team-battle', false],
  ['scenario-castle-siege', false],
])

export const getDefaultWorldSettings = (world: WorldSettingsContext): WorldSettings => {
  const isStory = hasStoryScenarios(world)
  const scopeKey = getWorldSettingsScopeKey(world)
  return {
    ...defaultWorldSettings,
    autoOpenStoryDock: isStory,
    playerControlScope: isStory ? 'player-only' : 'all',
    showAllNameplates: nameplateDefaultByScenario.get(scopeKey) ?? isStory,
  }
}

const loadWorldSettings = (scopeKey: string, defaults: WorldSettings): WorldSettings => {
  if (!scopeKey) return defaults
  const map = readSettingsMap()
  const entry = map[scopeKey]
  if (!entry || typeof entry !== 'object') return defaults
  return {
    autoOpenStoryDock: typeof entry.autoOpenStoryDock === 'boolean' ? entry.autoOpenStoryDock : defaults.autoOpenStoryDock,
    gravityCollapseEnabled: typeof entry.gravityCollapseEnabled === 'boolean' ? entry.gravityCollapseEnabled : defaults.gravityCollapseEnabled,
    showSpeechBubbles: typeof entry.showSpeechBubbles === 'boolean' ? entry.showSpeechBubbles : defaults.showSpeechBubbles,
    showAllNameplates: typeof entry.showAllNameplates === 'boolean' ? entry.showAllNameplates : defaults.showAllNameplates,
    showNameplates: typeof entry.showNameplates === 'boolean' ? entry.showNameplates : defaults.showNameplates,
    playerControlScope: isPlayerControlScope(entry.playerControlScope) ? entry.playerControlScope : defaults.playerControlScope,
    controllableEntityIds: normalizeEntityIdList(entry.controllableEntityIds),
  }
}

export const resolveWorldSettings = (world: WorldSettingsContext & { settings?: WorldSettings }): WorldSettings => {
  const stored = loadWorldSettings(getWorldSettingsScopeKey(world), getDefaultWorldSettings(world))
  return {
    ...defaultWorldSettings,
    ...stored,
    ...(world.settings ?? {}),
    controllableEntityIds: normalizeEntityIdList(world.settings?.controllableEntityIds ?? stored.controllableEntityIds),
  }
}

export const saveWorldSettings = (settings: WorldSettings, scopeKey?: string): boolean => {
  if (!scopeKey) return false
  const map = readSettingsMap()
  map[scopeKey] = {
    autoOpenStoryDock: settings.autoOpenStoryDock,
    gravityCollapseEnabled: settings.gravityCollapseEnabled,
    showSpeechBubbles: settings.showSpeechBubbles,
    showNameplates: settings.showNameplates,
    showAllNameplates: settings.showAllNameplates ?? defaultWorldSettings.showAllNameplates,
    playerControlScope: isPlayerControlScope(settings.playerControlScope) ? settings.playerControlScope : defaultWorldSettings.playerControlScope,
    controllableEntityIds: normalizeEntityIdList(settings.controllableEntityIds),
  }
  return safeStorage.setItem(WORLD_SETTINGS_STORAGE_KEY, JSON.stringify(map))
}

/** Whether the player is allowed to take direct control of `entity` under current WorldSettings. */
export const canPlayerControlWorldEntity = (
  entity: Pick<WorldEntity, 'id' | 'controller' | 'health'>,
  settings: Pick<WorldSettings, 'playerControlScope' | 'controllableEntityIds'>,
): boolean => {
  if (entity.health <= 0) return false
  if (settings.playerControlScope === 'all') return true
  if (settings.playerControlScope === 'player-only') return entity.controller === 'player'
  return (settings.controllableEntityIds ?? []).includes(entity.id)
}

/** Whether the player may issue direct manual orders (Entity panel / Structure move) to `entity`. */
export const canPlayerIssueOrderToWorldEntity = (
  entity: Pick<WorldEntity, 'id' | 'controller' | 'health'>,
  settings: Pick<WorldSettings, 'playerControlScope' | 'controllableEntityIds'>,
): boolean => {
  if (!canPlayerControlWorldEntity(entity, settings)) return false
  return settings.playerControlScope === 'whitelist' || entity.controller === 'player'
}

/** Whether a third-person Q/E squad command from `leader` may command `entity` under current WorldSettings. */
export const canPlayerSquadCommandEntity = (
  leader: Pick<WorldEntity, 'id' | 'factionId' | 'partyId'>,
  entity: Pick<WorldEntity, 'id' | 'controller' | 'factionId' | 'health' | 'partyId'>,
  world: Pick<WorldState, 'parties'> & Diplomacy,
  settings: Pick<WorldSettings, 'playerControlScope' | 'controllableEntityIds'>,
): boolean => {
  if (entity.id === leader.id || entity.health <= 0) return false
  if (leader.factionId === 'neutral' ? hostile(world, leader, entity) : !allied(world, leader, entity)) return false
  if (settings.playerControlScope === 'all') return true
  if (settings.playerControlScope === 'whitelist') {
    return (settings.controllableEntityIds ?? []).includes(entity.id)
  }
  if (entity.controller === 'player') return true
  if (!leader.partyId || entity.partyId !== leader.partyId) return false
  const party = world.parties.find((candidate) => candidate.id === leader.partyId)
  return Boolean(party?.members.some((member) => member.entityId === entity.id && member.status === 'active'))
}

/** Active player-controlled characters (plus the active third-person character, if any) for UI display. */
export const getPlayerControlledWorldEntities = (
  world: Pick<WorldState, 'entities' | 'hiddenTargets'>,
  activeThirdPersonEntityId?: string,
): { thirdPersonEntity?: WorldEntity; playerEntities: WorldEntity[] } => {
  const hiddenIds = new Set(
    world.hiddenTargets.filter((target) => target.kind === 'entity').map((target) => target.id),
  )
  const livingVisible = world.entities.filter((entity) => entity.health > 0 && !hiddenIds.has(entity.id))
  const thirdPersonEntity = activeThirdPersonEntityId
    ? livingVisible.find((entity) => entity.id === activeThirdPersonEntityId)
    : undefined
  const playerEntities = livingVisible.filter((entity) => entity.controller === 'player')
  return { thirdPersonEntity, playerEntities }
}
