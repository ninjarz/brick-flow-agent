import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../lib/i18n'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createEmptyWorldState, createWorldEntity } from '../lib/worldEntity'
import { getDefaultWorldSettings } from '../lib/worldSettings'
import { WorldTavern } from './WorldTavern'
import { WorldEntityEditorPanel } from './WorldEntityEditorPanel'
import { WorldUnitRoster } from './WorldUnitRoster'

const entity = (id: string) => createWorldEntity(worldEntityDefinitionById.get('knight')!, { id })
const first = entity('first'), second = entity('second')
second.mind.spark = { ...second.mind.spark, motive: 'Only the second knight likes pears' }
const world = { ...createEmptyWorldState('test'), entities: [first, second] }
const noop = vi.fn()
const render = (component: ReactElement) => renderToStaticMarkup(h(I18nProvider, { children: component }))
const props = { world, llmConfigured: false, worldSettings: getDefaultWorldSettings(world),
  onUpdateWorldSettings: noop, onClearHistory: noop, onUpdateScenario: noop, onAddScenario: noop,
  onDeleteScenario: noop, structures: [], bricks: [], onSetTargetVisibility: noop,
  onPlaytestStage: noop, onContinueStory: noop, onClose: noop }
describe('character advanced settings entry points', () => {
  it('keys the deep link by instance, not shared mould or display name', () => {
    const open = (id: string) => render(h(WorldTavern, { ...props, initialCharacterId: id, onUpdateCharacter: noop }))
    expect(open('second')).toContain(second.mind.spark.motive)
    expect(open('first')).not.toContain(second.mind.spark.motive)
    expect(render(h(WorldTavern, { ...props, initialCharacterId: 'second', playMode: true }))).not.toContain('tavern-character-advanced-stack')
  })
  it('provides edit entries in the inspector and roster, never an inline spark editor', () => {
    const panel = render(h(WorldEntityEditorPanel, { entity: second, commandTargets: [], onUpdate: noop, onOpenAdvanced: noop, onClose: noop, onDelete: noop, onIssueCommand: () => false }))
    expect(panel).toContain('高级设置')
    expect(panel).not.toContain('world-character-spark')
    const roster = render(h(WorldUnitRoster, {entities:world.entities, parties:[], onSelect:noop, onOpenAdvanced:noop, children:null}))
    expect(roster.match(/world-roster-character-settings/g)).toHaveLength(2)
  })
})
