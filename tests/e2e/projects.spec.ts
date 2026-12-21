import { test, expect } from '@playwright/test'
import { renameCurrentWork } from './fixtures/currentWork'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  await page.goto('./?preset=robot')
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible()
})
test('workspace edits still autosave after removing project controls', async ({ page }) => {
  const autosaved = page.getByText('Work autosaved', { exact: true })
  await expect(autosaved).toBeHidden()
  await renameCurrentWork(page, 'Autosaved work')
  await expect(autosaved).toBeVisible()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1')!).plan.title)).toBe('Autosaved work')
  await expect(autosaved).toBeHidden()
  await page.reload()
  await expect(page.getByLabel('Current work title', { exact: true })).toHaveText('Autosaved work')
})
test('two tabs detect stale writes and preserve conflict via save-as', async ({ page, context }) => {
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.locator('main[data-workspace-storage="saved"]')).toBeVisible()
  await renameCurrentWork(other, 'Tab B saved')
  await expect.poll(() => other.evaluate(() => JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1')!).plan.title)).toBe('Tab B saved')
  await renameCurrentWork(page, 'Tab A draft')
  await expect(page.getByText(/Another tab changed this work/)).toBeVisible()
  await page.getByRole('button', { name: 'Keep current copy', exact: true }).click()
  await expect(page.locator('main[data-workspace-storage="saved"]')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Current work title', { exact: true })).toHaveText('Tab A draft')
  await other.close()
})

test('opens a shared siege in a disposable tab and returns to the saved work after a replay', async ({ browser, page }) => {
  await renameCurrentWork(page, 'My saved build')
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1')!).plan.title))
    .toBe('My saved build')
  await page.getByRole('button', { name: 'Work & Library', exact: true }).click()
  await page.getByRole('button', { name: 'Scenes', exact: true }).click()
  const castle = page.getByRole('article').filter({ hasText: 'Grand Castle Siege (200 Units)' })
  const previewLink = castle.getByRole('link', { name: 'Open in New Tab', exact: true })
  const [preview] = await Promise.all([
    page.waitForEvent('popup'),
    previewLink.click(),
  ])
  const sharedUrl = preview.url()
  await expect(preview.getByText('200 active units', { exact: true })).toBeVisible()
  await preview.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(preview.getByRole('button', { name: 'Pause world', exact: true })).toBeVisible()
  await preview.getByRole('button', { name: 'Reset world and bricks', exact: true }).click()
  await expect(preview.getByText('200 active units', { exact: true })).toBeVisible()
  await preview.getByRole('button', { name: 'Watch fullscreen', exact: true }).click()
  await expect(preview.getByRole('button', { name: 'Exit fullscreen', exact: true })).toBeVisible()
  await preview.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
  await preview.getByRole('button', { name: 'Exit and restore', exact: true }).click()
  await expect(preview.getByLabel('Current work title', { exact: true })).toHaveText('My saved build')
  await expect.poll(() => preview.evaluate(() => Boolean(document.fullscreenElement))).toBe(false)
  await expect(preview).not.toHaveURL(/scenario=/)
  await preview.reload()
  await expect(preview.getByLabel('Current work title', { exact: true })).toHaveText('My saved build')
  await preview.close()

  const visitor = await browser.newPage()
  await visitor.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'en-US'))
  let releaseHeadMould!: () => void
  const headMould = new Promise<void>(resolve => { releaseHeadMould = resolve })
  let headMouldRequested = false
  await visitor.route(/\/chunk-56(?:\.bin\.gz|\.ts)(?:\?|$)/, async route => {
    headMouldRequested = true
    await headMould
    await route.continue()
  })
  const simulationWorkers: string[] = []
  visitor.on('worker', worker => {
    if (worker.url().includes('worldSimulationWorker')) simulationWorkers.push(worker.url())
  })
  try {
    await visitor.goto(sharedUrl, { waitUntil: 'domcontentloaded' })
    await expect(visitor.getByText('200 active units', { exact: true })).toBeVisible()
    await expect.poll(() => headMouldRequested).toBe(true)
    await expect(visitor.getByRole('button', { name: 'Start', exact: true })).toBeVisible()
    expect(simulationWorkers).toHaveLength(0)
    releaseHeadMould()
    await visitor.getByRole('button', { name: 'Start', exact: true }).click()
    await expect(visitor.getByRole('button', { name: 'Pause world', exact: true })).toBeEnabled({ timeout: 25_000 })
    await expect.poll(() => simulationWorkers.length).toBe(1)
  } finally {
    releaseHeadMould()
    await visitor.close()
  }
})

test('a failed castle brick asset starts the preview with simplified geometry', async ({ page }) => {
  const slopeChunk = /\/chunk-0?6(?:\.bin\.gz|\.ts)(?:\?|$)/
  await page.route(slopeChunk, route => route.abort())
  const failedChunk = page.waitForEvent('requestfailed', request => slopeChunk.test(request.url()))
  await page.goto('./?scenario=scenario-castle-siege')
  await failedChunk
  await expect(page.getByText('200 active units', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pause world', exact: true })).toBeEnabled({ timeout: 25_000 })
  await expect(page.locator('[data-geometry-ready="false"]')).toBeVisible()
  await expect(page.getByRole('progressbar')).toBeHidden()
})

test('transactions reject stale saves, deletion resurrection and quota failures', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const modulePath = '/brick-flow-agent/src/lib/projectStore.ts'
    const { projectStore } = await import(/* @vite-ignore */ modulePath)
    const source = await projectStore.read((await projectStore.list())[0].id)
    const project = await projectStore.create(source.snapshot, 'Transaction fixture')
    let fullContentReads = 0
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (...args) {
      if (this.name === 'project-content') fullContentReads++
      return get.apply(this, args)
    }
    try { await projectStore.save(project.id, project.revision, project.snapshot) }
    finally { IDBObjectStore.prototype.get = get }
    let conflict = false
    try { await projectStore.save(project.id, project.revision, project.snapshot) } catch { conflict = true }
    const saved = await projectStore.read(project.id)
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function () { throw new DOMException('Quota full', 'QuotaExceededError') }
    let quota = false
    try { await projectStore.save(saved.id, saved.revision, { ...saved.snapshot, prompt: 'lost' }) } catch { quota = true }
    finally { IDBObjectStore.prototype.put = put }
    const intact = (await projectStore.read(project.id)).snapshot.prompt === saved.snapshot.prompt
    const replacement = await projectStore.removeAndActivate(saved.id, saved.revision, source.id)
    let deleted = false
    try { await projectStore.save(saved.id, saved.revision, saved.snapshot) } catch { deleted = true }
    return { fullContentReads, conflict, quota, intact, deleted, missing: !await projectStore.read(saved.id), active: (await projectStore.initialize(source.snapshot)).id === replacement.id }
  })
  expect(result).toEqual({ fullContentReads: 0, conflict: true, quota: true, intact: true, deleted: true, missing: true, active: true })
})
test('50 project index listing does not read project contents', async ({ page }) => {
  const reads = await page.evaluate(async () => {
    const modulePath = '/brick-flow-agent/src/lib/projectStore.ts'
    const { projectStore } = await import(/* @vite-ignore */ modulePath)
    const source = await projectStore.read((await projectStore.list())[0].id)
    for (let i = 0; i < 50; i++) await projectStore.create(source.snapshot, `Index ${i}`)
    let contents = 0
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (...args) { if (this.name === 'project-content') contents++; return get.apply(this, args) }
    try { await projectStore.list() } finally { IDBObjectStore.prototype.get = get }
    return contents
  })
  expect(reads).toBe(0)
})

test('a linked model previews the castle and restores the saved build', async ({ page }) => {
  await renameCurrentWork(page, 'Before castle')
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('brick-flow-agent:workspace-draft:v1')!).plan.title)).toBe('Before castle')
  await page.goto('./?asset=finished-lego-71043')
  await expect(page.getByText(/Model preview · .*Hogwarts Castle/)).toBeVisible()
  await expect(page.locator('[data-geometry-ready=true]')).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Exit and restore', exact: true }).click()
  await expect(page).not.toHaveURL(/asset=/)
  await page.reload()
  await expect(page.getByLabel('Current work title', { exact: true })).toHaveText('Before castle')
})
