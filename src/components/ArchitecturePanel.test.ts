import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../lib/i18n'
import { importAssetPlanIncrementally } from '../lib/incrementalAssetImport'
import { compileArchitecture, semanticCatalog } from '../lib/semanticArchitecture'
import { createEmptyWorldState } from '../lib/worldEntity'
import { createWorkspaceSession } from '../lib/workspaceSession'
import { ArchitecturePanel } from './ArchitecturePanel'

const renderPanel = (disabled: boolean) => {
  const onAdd = vi.fn()
  const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(ArchitecturePanel, { onAdd, disabled })))
  expect(onAdd).not.toHaveBeenCalled()
  return html
}

afterEach(() => vi.unstubAllGlobals())

describe('architecture editor', () => {
  it('previews the actual default recipe offline without adding anything', () => {
    const html = renderPanel(false)
    const plan = compileArchitecture({ intent: 'pavilion' })
    expect(html).toContain('aria-label="建筑预览"')
    expect(html).toContain('隐藏屋顶（仅预览）')
    expect(html).toContain(`${plan.bricks.length} 个零件`)
    expect(html).toContain(`${plan.steps.length} 个步骤`)
    for (const entry of semanticCatalog) expect(html).toContain(entry.name)
    expect(html).not.toMatch(/NaN|Infinity/)
    expect(html).not.toContain('disabled=""')
  })

  it('translates the catalog and prevents inserts while another project is loading', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => 'en-US' } })
    const html = renderPanel(true)
    expect(html).toContain('aria-label="Building preview"')
    expect(html).toContain('aria-label="Architecture JSON"')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Add to canvas<\/button>/)
    for (const entry of semanticCatalog) expect(html).toContain(entry.nameEn)
  })

  it('adds another copy as one undoable edit, retaining the old project and remapping roof references', () => {
    const plan = compileArchitecture({ intent: 'gate', scale: 'compact', palette: 'jade' })
    const world = createEmptyWorldState(plan.id)
    const session = createWorkspaceSession({ plan, world, prompt: 'Retain me' })
    const addition = importAssetPlanIncrementally(plan, plan)!
    session.setPlan(addition.plan)
    const inserted = session.getSnapshot()
    expect(inserted.world).toBe(world)
    expect(inserted.prompt).toBe('Retain me')
    expect(inserted.plan.bricks).toHaveLength(2 * plan.bricks.length)
    expect(inserted.plan.structures).toHaveLength(2)
    const roof = plan.structures![0].roofBrickIds!
    expect(roof.length).toBeGreaterThan(0)
    expect(inserted.plan.structures![1].roofBrickIds).toEqual(roof.map(id => addition.brickIdMap[id]))
    expect(inserted.plan.structures![1].id).not.toBe(plan.structures![0].id)
    session.undo()
    expect(session.getSnapshot().plan).toBe(plan)
    session.redo()
    expect(session.getSnapshot().plan).toBe(inserted.plan)
  })
})
