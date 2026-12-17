import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RenovationComparison } from '../components/ArchitectureWorkshop'
import { getEditorValidation } from './editorAnalysisClient'
import { createRenovationExample, localRenovationScene, previewEditorRenovation } from './editorSceneRenovation'
import { I18nProvider } from './i18n'
import { parseImportedProject } from './planFileIO'
import { compileSceneArchitecture } from './sceneArchitecture'
import { createWorkspaceSession } from './workspaceSession'

// Exercise the real compiler, importer and history around a controllable
// asynchronous validation boundary. The browser suite runs the real worker.
vi.mock('./editorAnalysisClient', () => ({ getEditorValidation: vi.fn() }))
const validate = vi.mocked(getEditorValidation)
beforeEach(() => { validate.mockReset().mockResolvedValue([]) })

const openFile = () => {
  const { scene } = compileSceneArchitecture({ scene: 'odyssey', edition: 'classic' })
  const { plan, world } = parseImportedProject(JSON.parse(JSON.stringify(scene)))!
  const session = createWorkspaceSession({ plan, world: world!, prompt: 'unchanged prompt' })
  session.setPlan({ ...plan, title: 'Keep this title' })
  return session
}

describe('workshop renovation transaction', () => {
  it('previews both real landmark outlines without editing, then applies exactly one reversible plan edit', async () => {
    const session = openFile()
    const before = session.getSnapshot(), history = session.getHistory()
    const candidate = await previewEditorRenovation(session, new AbortController().signal)
    expect(validate).toHaveBeenCalledExactlyOnceWith(candidate.after)
    expect(session.getSnapshot()).toBe(before)
    expect(session.getHistory()).toBe(history)
    const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(RenovationComparison, { preview: candidate })))
    expect(html.match(/<g /g)).toHaveLength(candidate.report.before.brickCount + candidate.report.after.brickCount)
    expect(html).not.toMatch(/NaN|Infinity/)
    const frames = [...html.matchAll(/viewBox="([^"]+)"/g)].map(match => match[1])
    expect(frames).toHaveLength(2)
    expect(frames[0]).toBe(frames[1])
    expect(html).toContain('登船栈桥')
    expect(html).toContain(candidate.report.before.routeTitle)
    expect(html).toContain(candidate.report.after.routeTitle)
    expect(html).toContain(`${candidate.report.anchorCount} 个剧情锚点保持不变`)
    candidate.apply()
    const after = session.getSnapshot()
    expect(session.getHistory().past).toHaveLength(history.past.length + 1)
    expect(after.plan.id).toBe(before.plan.id)
    expect(after.plan.title).toBe(before.plan.title)
    expect(after.world).toBe(before.world)
    expect(after.prompt).toBe(before.prompt)
    expect(after.plan.bricks).toHaveLength(before.plan.bricks.length + candidate.report.added - candidate.report.removed)
    expect(candidate.apply).toThrow('stale')
    session.undo()
    expect(session.getSnapshot().plan).toBe(before.plan)
    expect(session.getSnapshot().world).toBe(before.world)
    expect(candidate.apply).toThrow('stale')
    session.redo()
    expect(session.getSnapshot().plan).toBe(after.plan)
  }, 20_000)

  it('revokes cancelled previews and rejects an intervening edit during validation', async () => {
    const session = openFile()
    const controller = new AbortController()
    const before = session.getSnapshot(), history = session.getHistory()
    const candidate = await previewEditorRenovation(session, controller.signal)
    controller.abort()
    expect(candidate.apply).toThrow('stale')
    expect(session.getSnapshot()).toBe(before)
    validate.mockImplementationOnce(async () => { session.setPrompt('intervening edit'); return [] })
    await expect(previewEditorRenovation(session, new AbortController().signal)).rejects.toThrow('stale')
    expect(session.getSnapshot().prompt).toBe('intervening edit')
    expect(session.getSnapshot().plan).toBe(before.plan)
    expect(session.getHistory()).toBe(history)
  }, 20_000)

  it('does not promote blocking issues, unavailable geometry or a preview from an invalidated epoch', async () => {
    const session = openFile()
    const before = session.getSnapshot(), history = session.getHistory()
    const compare = () => previewEditorRenovation(session, new AbortController().signal)
    validate.mockResolvedValueOnce([{ type: 'collision', brickIds: ['a', 'b'] }])
    await expect(compare()).rejects.toThrow('invalid')
    validate.mockRejectedValueOnce(new Error('unavailable'))
    await expect(compare()).rejects.toThrow('geometry')
    const checked = await compare()
    session.invalidate()
    expect(checked.apply).toThrow('stale')
    expect(session.getSnapshot()).toBe(before)
    expect(session.getHistory()).toBe(history)
  }, 20_000)

  it('refuses failed examples, cancellation and a forged source tag on edited content', async () => {
    const controller = new AbortController()
    const build = () => createRenovationExample('odyssey', controller.signal)
    validate.mockRejectedValueOnce(new Error('unavailable'))
    await expect(build()).rejects.toThrow('geometry')
    validate.mockResolvedValueOnce([{ type: 'collision', brickIds: ['a', 'b'] }])
    await expect(build()).rejects.toThrow('invalid')
    controller.abort()
    await expect(build()).rejects.toMatchObject({ name: 'AbortError' })
    const session = openFile()
    session.setWorld(world => ({ ...world, scenarioSource: 'renovation-example', entities: world.entities.slice(1) }))
    await expect(previewEditorRenovation(session, new AbortController().signal)).rejects.toMatchObject({ code: 'story', detail: 'actors' })
    expect(validate).toHaveBeenCalledTimes(2)
  }, 20_000)

  it('does not validate or edit remapped, unrecognized, live or temporary worlds', async () => {
    const session = openFile()
    const { world } = session.getSnapshot()
    for (const patch of [{ scenarioSource: undefined }, { scenarioAssetId: 'unknown' }, { elapsedSeconds: 1 }, { paused: false }]) {
      session.setWorld({ ...world, ...patch })
      expect(localRenovationScene(session)).toBeUndefined()
      await expect(previewEditorRenovation(session, new AbortController().signal)).rejects.toThrow('unsupported')
    }
    session.setWorld(world)
    session.beginPlaytest(world)
    await expect(previewEditorRenovation(session, new AbortController().signal)).rejects.toThrow('unsupported')
    expect(validate).not.toHaveBeenCalled()
  })
})
