import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { describe, expect, it } from 'vitest'
import type { WorldState } from '../types/world'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import {
  buildWorldNarrativeFeed,
  makeScenarioDialogueStoryId,
  upsertWorldDirectorEntry,
} from './worldNarrativeFeed'

const makeWorld = (): WorldState => ({ ...createEmptyWorldState('feed-test'), entities: ['roland', 'eileen'].map((id) => createWorldEntity(worldEntityDefinitionById.get('knight')!, { id })) })

describe('buildWorldNarrativeFeed', () => {
  it('does not repeat the Black Pine teaser from archived banishment narration', () => {
    const world = makeWorld()
    const archived = {
      id: 'story-scenario-pilgrimage-3',
      title: '贬书逐徒',
      body: '悟空捧着贬书回了花果山。八戒接过缰绳：径往土地庙，少了猴哥恐怕过不了山；若穿黑松林，遇险还能问问白龙马。',
      createdAtSeconds: 1,
      eventIds: [],
      source: 'local' as const,
    }
    world.narrative.stories = [archived, { ...archived, id: 'custom-story' }]
    const [builtIn, custom] = buildWorldNarrativeFeed(world)
    expect(builtIn.blocks).toMatchObject([{ text: '悟空捧着贬书回了花果山。八戒接过缰绳，领着师父和师弟继续西行。' }])
    expect(custom.blocks).toMatchObject([{ text: archived.body }])
    expect(world.narrative.stories[0].body).toBe(archived.body)
  })

  it('updates a streamed director entry in place without duplicating it', () => {
    const waiting = {
      id: 'dialogue-1',
      type: 'dialogue' as const,
      speakerId: 'roland',
      listenerId: 'erin',
      text: '等等。',
      status: 'accepted' as const,
      detail: 'WAITING_FOR_PROXIMITY',
    }
    const played = { ...waiting, detail: 'PLAYED' }

    expect(upsertWorldDirectorEntry([waiting], played)).toEqual([played])
    expect(upsertWorldDirectorEntry([], waiting)).toEqual([waiting])
  })

  it('merges stories and director turns in ascending time order', () => {
    const world = makeWorld()
    world.narrative.stories = [{
      id: 'story-later',
      title: 'Later',
      body: 'Later narration',
      createdAtSeconds: 9,
      eventIds: [],
      source: 'local',
    }]
    world.narrative.directorTurns = [{
      id: 'turn-earlier',
      playerText: 'Go',
      entries: [{ id: 'entry-1', type: 'narration', text: 'Earlier narration' }],
      requestMessage: 'World snapshot request',
      responseMessage: '{"type":"end","summary":"Done"}',
      contextStats: {
        messageCount: 3,
        estimatedInputTokens: 120,
        rawTurnCount: 1,
        memoryTurnCount: 0,
      },
      createdAtSeconds: 3,
      status: 'completed',
    }]

    const feed = buildWorldNarrativeFeed(world)
    expect(feed.map((item) => item.id)).toEqual([
      'turn-earlier',
      'story-later',
    ])
    expect(feed[0]).toMatchObject({
      requestMessage: 'World snapshot request',
      responseMessage: '{"type":"end","summary":"Done"}',
      contextStats: { messageCount: 3 },
    })
  })

  it('prefers structured story blocks and falls back to legacy body paragraphs', () => {
    const world = makeWorld()
    world.narrative.stories = [
      {
        id: 'legacy',
        title: 'Legacy',
        body: 'First paragraph.\n\nSecond paragraph.',
        createdAtSeconds: 1,
        eventIds: [],
        source: 'local',
      },
      {
        id: 'structured',
        title: 'Structured',
        body: 'This legacy body must not be rendered.',
        blocks: [
          { type: 'narration', text: 'The room falls quiet.' },
          { type: 'dialogue', speakerId: 'roland', text: 'Listen.' },
        ],
        createdAtSeconds: 2,
        eventIds: [],
        source: 'ai',
      },
    ]

    const feed = buildWorldNarrativeFeed(world)
    expect(feed[0].blocks).toMatchObject([
      { type: 'narration', text: 'First paragraph.' },
      { type: 'narration', text: 'Second paragraph.' },
    ])
    expect(feed[1].blocks).toMatchObject([
      { type: 'narration', text: 'The room falls quiet.' },
      { type: 'dialogue', speakerId: 'roland', text: 'Listen.' },
    ])
    expect(feed[1].blocks).not.toContainEqual(expect.objectContaining({
      text: 'This legacy body must not be rendered.',
    }))
  })

  it('shows active scenario dialogue only through the current line', () => {
    const world = makeWorld()
    world.elapsedSeconds = 20
    world.events = [{
      id: 'trigger-event',
      timeSeconds: 12,
      type: 'interaction',
      actorId: 'roland',
      targetId: 'eileen',
    }]
    const lines = [
      { id: 'line-1', speakerId: 'roland', text: 'Who goes there?', durationSeconds: 2 },
      { id: 'line-2', speakerId: 'eileen', text: 'A friend.', durationSeconds: 2 },
      { id: 'line-3', speakerId: 'roland', text: 'Prove it.', durationSeconds: 2 },
    ]
    world.scenarios = [{
      id: 'scenario',
      assetId: 'asset',
      title: 'A meeting',
      description: '',
      processedEventIds: [],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          { id: 'meeting', kind: 'dialogue', title: 'Meet by the road', description: '', lines },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'meeting' }],
      },
      graphState: {
        tokens: [{
          id: 'token-1',
          nodeId: 'meeting',
          status: 'dialogue',
          activatedAtSeconds: 12,
          triggerEventId: 'trigger-event',
          dialogue: { lineIndex: 1, lineEndsAtSeconds: 25 },
        }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: [],
        nextTokenSeq: 1,
      },
    }]

    const [item] = buildWorldNarrativeFeed(world)
    expect(item.kind).toBe('active-dialogue')
    expect(item.id).toBe('active:story-scenario-dialogue-scenario-meeting-trigger-event-main')
    expect(item.createdAtSeconds).toBe(12)
    expect(item.blocks.map((block) => block.type)).toEqual(['dialogue', 'dialogue'])
    expect(item.blocks.map((block) => 'text' in block ? block.text : '')).toEqual([
      'Who goes there?',
      'A friend.',
    ])
  })

  it('uses branch dialogue and omits an active duplicate after it is persisted', () => {
    const world = makeWorld()
    const storyId = makeScenarioDialogueStoryId('scenario', 'choice', 'event', 'peace')
    expect(storyId).toBe('story-scenario-dialogue-scenario-choice-event-peace')
    world.narrative.stories = [{
      id: storyId,
      title: 'Peace',
      body: '',
      blocks: [{ type: 'dialogue', speakerId: 'roland', text: 'Stand down.' }],
      createdAtSeconds: 4,
      eventIds: ['event'],
      source: 'local',
    }]
    const branchLines = [{ id: 'branch', speakerId: 'roland', text: 'Stand down.', durationSeconds: 2 }]
    world.scenarios = [{
      id: 'scenario',
      assetId: 'asset',
      title: 'Choice',
      description: '',
      processedEventIds: [],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          {
            id: 'choice',
            kind: 'dialogue',
            title: 'Choose',
            description: '',
            lines: [{ id: 'main', speakerId: 'roland', text: 'Main line', durationSeconds: 2 }],
            choices: [{ id: 'peace', label: 'Peace', lines: branchLines }],
          },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'choice' }],
      },
      graphState: {
        tokens: [{
          id: 'token-1',
          nodeId: 'choice',
          status: 'dialogue',
          activatedAtSeconds: 4,
          triggerEventId: 'event',
          choiceId: 'peace',
          dialogue: { lineIndex: 0, lineEndsAtSeconds: 8 },
        }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: [],
        nextTokenSeq: 1,
      },
    }]

    const feed = buildWorldNarrativeFeed(world)
    expect(feed).toHaveLength(1)
    expect(feed[0]).toMatchObject({ id: storyId, kind: 'story' })
    expect(feed[0].blocks).toMatchObject([
      { type: 'dialogue', text: 'Stand down.' },
    ])
  })

  it('includes a streaming director turn after persisted history at the same time', () => {
    const world = makeWorld()
    world.narrative.directorTurns = [{
      id: 'saved',
      playerText: 'Wait',
      entries: [],
      createdAtSeconds: 5,
      status: 'completed',
    }]

    const feed = buildWorldNarrativeFeed(world, {
      id: 'streaming',
      playerText: 'Speak',
      entries: [{ id: 'line', type: 'dialogue', speakerId: 'roland', text: 'Hello.' }],
      reasoning: 'Choose a calm opening.',
      streamPreview: { type: 'narration', text: 'The fire' },
      createdAtSeconds: 5,
      status: 'streaming',
    })

    expect(feed.map((item) => item.id)).toEqual(['saved', 'streaming'])
    expect(feed[1]).toMatchObject({
      status: 'streaming',
      reasoning: 'Choose a calm opening.',
      streamPreview: { type: 'narration', text: 'The fire' },
    })
  })

  it('replaces a failed persisted turn with its streaming retry', () => {
    const world = makeWorld()
    world.narrative.directorTurns = [{
      id: 'retry-turn',
      playerText: 'Speak to the stranger',
      entries: [],
      createdAtSeconds: 5,
      status: 'failed',
      error: 'Timed out',
    }]

    const feed = buildWorldNarrativeFeed(world, {
      id: 'retry-turn',
      playerText: 'Speak to the stranger',
      entries: [],
      createdAtSeconds: 5,
      status: 'streaming',
    })

    expect(feed).toHaveLength(1)
    expect(feed[0]).toMatchObject({
      id: 'retry-turn',
      status: 'streaming',
      error: undefined,
    })
  })
})
