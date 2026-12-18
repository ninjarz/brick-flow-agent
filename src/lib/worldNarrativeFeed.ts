import { journeyWestBanishmentNarration } from '../data/journeyWestBanishmentStory'
import { graphActiveDialogue } from './worldScenarioGraph'
import { makeScenarioDialogueStoryId } from './worldScenarioDialogueId'
import type {
  WorldDirectorEntry,
  WorldDirectorTurn,
  WorldState,
  WorldStory,
  WorldStoryBlock,
} from '../types/world'
import type { TavernDirectorStreamPreview } from './worldTavernDirector'

export { makeScenarioDialogueStoryId }

export type WorldNarrativeFeedBlock =
  | (WorldStoryBlock & { id: string })
  | WorldDirectorEntry

export type WorldNarrativeFeedItem = {
  id: string
  kind: 'story' | 'director-turn' | 'active-dialogue'
  createdAtSeconds: number
  blocks: WorldNarrativeFeedBlock[]
  title?: string
  playerText?: string
  origin?: WorldDirectorTurn['origin']
  source?: WorldStory['source']
  status?: WorldDirectorTurn['status'] | 'streaming'
  error?: string
  reasoning?: string
  requestMessage?: string
  responseMessage?: string
  validationIssues?: WorldDirectorTurn['validationIssues']
  contextStats?: WorldDirectorTurn['contextStats']
  streamPreview?: TavernDirectorStreamPreview
}

export type ActiveWorldDirectorTurn = Omit<WorldDirectorTurn, 'status'> & {
  status: WorldDirectorTurn['status'] | 'streaming'
  streamPreview?: TavernDirectorStreamPreview
}

export const upsertWorldDirectorEntry = (
  entries: WorldDirectorEntry[],
  entry: WorldDirectorEntry,
) => {
  const existingIndex = entries.findIndex((candidate) => candidate.id === entry.id)
  if (existingIndex < 0) return [...entries, entry]
  return entries.map((candidate, index) => index === existingIndex ? entry : candidate)
}

// Historical snapshots may contain the old authored teaser. Match the
// exact built-in story, keeping unrelated or custom narration intact.
const banishmentFeedText = (story: WorldStory): string => {
  if (story.source !== 'local' || !story.id.startsWith('story-scenario-')) return story.body
  if (story.title === '贬书逐徒'
    && story.body === '悟空捧着贬书回了花果山。八戒接过缰绳：径往土地庙，少了猴哥恐怕过不了山；若穿黑松林，遇险还能问问白龙马。') {
    return journeyWestBanishmentNarration.zh
  }
  if (story.title === 'The Letter of Banishment'
    && story.body === 'Wukong carries his banishment letter home. Bajie takes the reins. Without Monkey the shrine may be a dead end. If trouble finds you in Black Pine Forest, consult the White Horse.') {
    return journeyWestBanishmentNarration.en
  }
  return story.body
}

const storyBlocks = (story: WorldStory): WorldNarrativeFeedBlock[] => {
  if (story.blocks !== undefined) {
    return story.blocks.map((block, index) => ({
      ...block,
      id: `${story.id}:block:${index}`,
    }))
  }

  return banishmentFeedText(story)
    .split(/\r?\n+/)
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, index) => ({
      id: `${story.id}:legacy:${index}`,
      type: 'narration' as const,
      text,
    }))
}

const storyFeedItem = (story: WorldStory): WorldNarrativeFeedItem => ({
  id: story.id,
  kind: 'story',
  createdAtSeconds: story.createdAtSeconds,
  blocks: storyBlocks(story),
  title: story.title,
  source: story.source,
})

const directorFeedItem = (turn: ActiveWorldDirectorTurn): WorldNarrativeFeedItem => ({
  id: turn.id,
  kind: 'director-turn',
  createdAtSeconds: turn.createdAtSeconds,
  blocks: turn.entries,
  playerText: turn.playerText,
  origin: turn.origin,
  status: turn.status,
  error: turn.error,
  reasoning: turn.reasoning,
  requestMessage: turn.requestMessage,
  responseMessage: turn.responseMessage,
  validationIssues: turn.validationIssues,
  contextStats: turn.contextStats,
  streamPreview: turn.streamPreview,
})

const activeDialogueFeedItems = (
  world: WorldState,
  persistedStoryIds: ReadonlySet<string>,
): WorldNarrativeFeedItem[] => world.scenarios.flatMap((scenario) => {
  const active = graphActiveDialogue(world, scenario)
  if (!active) return []

  const storyId = makeScenarioDialogueStoryId(
    scenario.id,
    active.stageId,
    active.eventId,
    active.branchId,
  )
  if (persistedStoryIds.has(storyId)) return []

  const graphNode = scenario.graph.nodes.find((node) => node.id === active.stageId)
  if (!graphNode) return []
  const dialogue = active.generatedDialogue
  const visibleDialogue = dialogue.slice(0, Math.min(dialogue.length, active.lineIndex + 1))
  if (visibleDialogue.length === 0) return []

  const triggerEvent = world.events.find((event) => event.id === active.eventId)
  return [{
    id: `active:${storyId}`,
    kind: 'active-dialogue' as const,
    createdAtSeconds: triggerEvent?.timeSeconds ?? world.elapsedSeconds,
    title: graphNode.title ?? scenario.title,
    blocks: visibleDialogue.map((line) => ({
      id: `${storyId}:line:${line.id}`,
      type: 'dialogue' as const,
      speakerId: line.speakerId,
      text: line.text,
    })),
    status: 'streaming' as const,
  }]
})

export const buildWorldNarrativeFeed = (
  world: WorldState,
  activeTurn?: ActiveWorldDirectorTurn,
): WorldNarrativeFeedItem[] => {
  const persistedStoryIds = new Set(world.narrative.stories.map((story) => story.id))
  const items = [
    ...world.narrative.stories.map(storyFeedItem),
    ...world.narrative.directorTurns
      .filter((turn) => turn.id !== activeTurn?.id)
      .map(directorFeedItem),
    ...(activeTurn ? [directorFeedItem(activeTurn)] : []),
    ...activeDialogueFeedItems(world, persistedStoryIds),
  ]

  return items
    .map((item, order) => ({ item, order }))
    .sort((left, right) => (
      left.item.createdAtSeconds - right.item.createdAtSeconds ||
      left.order - right.order
    ))
    .map(({ item }) => item)
}
