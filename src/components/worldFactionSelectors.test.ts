import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../lib/i18n'
import { worldEntityDefinitionById } from '../data/worldEntityDefinitions'
import { createWorldEntity } from '../lib/worldEntity'
import { WorldEntityEditorPanel } from './WorldEntityEditorPanel'
import { WorldFactionContext } from './WorldFactionContext'
import { WorldUnitRoster } from './WorldUnitRoster'
import { ScenarioConditionEditor, ScenarioSingleActionEditor } from './WorldScenarioAuthoringControls'

const factions = [
  { id: 'blue', name: 'Blue', color: '#2563eb' },
  { id: 'red', name: 'Red', color: '#dc2626' },
  { id: 'neutral', name: 'Neutral', color: '#64748b' },
  { id: 'mountain', name: 'Mountain guild', color: '#087f5b' },
]
const actor = createWorldEntity(worldEntityDefinitionById.get('knight')!, {
  id: 'guild-sentry', factionId: 'mountain', name: 'Guild sentry',
})
const context = { entities: [actor], structures: [], bricks: [], areas: [], scenarios: [], zh: false }
const noop = vi.fn()
const render = (component: ReactElement) => renderToStaticMarkup(
  h(I18nProvider, null, h(WorldFactionContext.Provider, { value: factions }, component)),
)
const panel = (entity = actor) => h(WorldEntityEditorPanel, {
  entity, commandTargets: [], onUpdate: noop, onDelete: noop, onIssueCommand: () => false, onClose: noop,
})

describe('custom faction selectors', () => {
  it('lets a character inspector display and select registered factions', () => {
    const markup = render(panel())
    expect(markup).toContain('<option value="mountain" selected="">Mountain guild</option>')
    expect(markup).toContain('<option value="blue">Blue</option>')
  })

  it('shows the custom faction as a roster filter and paints the actor marker', () => {
    const markup = render(h(WorldUnitRoster, { entities: [actor], parties: [], onSelect: noop, children: null }))
    expect(markup).toContain('<option value="mountain">Mountain guild</option>')
    expect(markup).toContain('background-color:#087f5b')
    expect(markup).toContain('title="Mountain guild"')
  })

  it('uses the same custom faction identities and labels in actions and conditions', () => {
    const action = render(h(ScenarioSingleActionEditor, { action: { type: 'set-faction', entityId: actor.id, factionId: 'mountain' }, onChange: noop, context }))
    const condition = render(h(ScenarioConditionEditor, { group: { mode: 'all', conditions: [{ type: 'faction', entityId: actor.id, factionId: 'mountain' }] }, onChange: noop, context }))
    for (const markup of [action, condition]) {
      expect(markup).toContain('<option value="mountain" selected="">Mountain guild</option>')
      expect(markup).toContain('<option value="red">Red</option>')
    }
  })

  it('edits a mutual faction relation with distinct sides', () => {
    const markup = render(h(ScenarioSingleActionEditor, {
      action: { type: 'set-faction-relation', a: 'mountain', b: 'red', relation: 'allied' }, onChange: noop, context,
    }))
    const a = markup.match(/Faction A<select>(.*?)<\/select>/)?.[1]
    const b = markup.match(/Faction B<select>(.*?)<\/select>/)?.[1]
    expect(a).toContain('<option value="mountain" selected="">Mountain guild</option>')
    expect(a).not.toContain('value="red"')
    expect(b).toContain('<option value="red" selected="">Red</option>')
    expect(b).not.toContain('value="mountain"')
    expect(markup).toContain('<option value="allied" selected="">Allied</option>')
  })

  it('keeps an unknown legacy faction visible rather than silently selecting a builtin', () => {
    expect(render(panel({ ...actor, factionId: 'legacy-id' }))).toContain('<option value="legacy-id" selected="">legacy-id</option>')
  })
})
