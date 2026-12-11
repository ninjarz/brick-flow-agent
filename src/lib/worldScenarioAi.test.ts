import { describe, expect, it } from 'vitest'
import { createEmptyWorldState, createWorldEntity } from './worldEntity'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { buildWorldScenarioAiPrompt, parseWorldScenarioAiResolution } from './worldScenarioAi'
import type { WorldScenarioRuntime } from '../types/world'

describe('world scenario AI', () => {
  it('builds a constrained prompt from a pending graph node', () => {
    const scenario: WorldScenarioRuntime = {
      id: 'flow',
      assetId: 'authored',
      title: 'Border mystery',
      description: 'Investigate the caravan.',
      processedEventIds: ['event'],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          {
            id: 'choice',
            kind: 'dialogue',
            title: 'Question the stranger',
            description: 'Decide whether he cooperates.',
            lines: [],
            ai: {
              mode: 'choice',
              instruction: 'Use established trust to decide.',
              maxDialogueLines: 2,
            },
            choices: [
              { id: 'help', label: 'He helps', aiGuidance: 'Trust is positive.' },
              { id: 'refuse', label: 'He refuses', aiGuidance: 'Trust is low.' },
            ],
            fallbackChoiceId: 'refuse',
          },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'choice' }],
      },
      graphState: {
        tokens: [{ id: 'token-1', nodeId: 'choice', status: 'ai', activatedAtSeconds: 1, triggerEventId: 'event', requestedAtSeconds: 1 }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: ['event'],
        nextTokenSeq: 1,
      },
    }
    const world = {
      ...createEmptyWorldState('prompt'),
      scenarios: [scenario, {
        id: 'other-flow',
        assetId: 'authored',
        title: 'Quarry alarm',
        description: 'A separate investigation.',
        processedEventIds: [],
        graph: {
          nodes: [
            { id: 'start', kind: 'start' as const },
            { id: 'alarm', kind: 'wait' as const, title: 'Search the quarry', description: 'Search.', cases: [{ id: 'c1', trigger: { eventType: 'interaction' as const } }] },
          ],
          edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'alarm' }],
        },
        graphState: {
          tokens: [{ id: 'token-1', nodeId: 'alarm', status: 'waiting' as const, activatedAtSeconds: 0 }],
          nodeRunCounts: {},
          nodeLastFiredAt: {},
          joinArrivals: {},
          consumedEventIds: [],
          nextTokenSeq: 1,
        },
      }],
      events: [{ id: 'event', timeSeconds: 1, type: 'interaction' as const, actorId: 'hero' }],
    }

    const prompt = buildWorldScenarioAiPrompt(world, scenario, 'zh-CN')
    expect(prompt).toContain('Use established trust to decide.')
    expect(prompt).toContain('"id":"help"')
    expect(prompt).toContain('1 to 2 short dialogue lines')
    expect(prompt).toContain('Quarry alarm')
    expect(prompt).toContain('Search the quarry')
  })

  it('omits hidden characters from allowed AI speakers', () => {
    const visible = createWorldEntity(worldEntityDefinitionById.get('knight')!, { id: 'visible' })
    const hidden = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
      id: 'hidden', name: 'Hidden Guard', description: 'A concealed watcher.',
    })
    const scenario: WorldScenarioRuntime = {
      id: 'flow',
      assetId: 'authored',
      title: 'Flow',
      description: 'Flow',
      processedEventIds: [],
      graph: {
        nodes: [
          { id: 'start', kind: 'start' },
          {
            id: 'node',
            kind: 'dialogue',
            title: 'Node',
            description: 'Node',
            lines: [],
            ai: { mode: 'dialogue', instruction: 'Speak.', speakerIds: [visible.id, hidden.id] },
          },
        ],
        edges: [{ id: 'e1', from: { nodeId: 'start', port: 'out' }, to: 'node' }],
      },
      graphState: {
        tokens: [{ id: 'token-1', nodeId: 'node', status: 'ai', activatedAtSeconds: 1, triggerEventId: 'event', requestedAtSeconds: 1 }],
        nodeRunCounts: {},
        nodeLastFiredAt: {},
        joinArrivals: {},
        consumedEventIds: [],
        nextTokenSeq: 1,
      },
    }
    const world = {
      ...createEmptyWorldState('hidden-speaker'),
      entities: [visible, hidden],
      scenarios: [scenario],
      hiddenTargets: [{ kind: 'entity' as const, id: hidden.id }],
    }

    const prompt = buildWorldScenarioAiPrompt(world, scenario, 'zh-CN')
    expect(prompt).toContain('"id":"visible"')
    expect(prompt).not.toContain('Hidden Guard')
    expect(prompt).not.toContain('"id":"hidden"')
  })

  it('parses fenced JSON while discarding malformed dialogue rows', () => {
    expect(parseWorldScenarioAiResolution(`\`\`\`json
{"branchId":"help","dialogue":[{"speakerId":"guide","text":"跟我来。"},{"speakerId":4,"text":"bad"}]}
\`\`\``)).toEqual({
      branchId: 'help',
      dialogue: [{ speakerId: 'guide', text: '跟我来。' }],
    })
  })
})
