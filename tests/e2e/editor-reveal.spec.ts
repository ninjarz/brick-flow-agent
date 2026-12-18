import { expect, test } from '@playwright/test'

test('author can locate and edit a hidden actor without revealing it in play', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('brick-flow-agent:locale:v1', 'zh-CN'))
  page.on('dialog', dialog => dialog.accept())
  await page.goto('./?preset=robot')
  await page.locator('.app-shell').waitFor()
  const plan = {
    id: 'editor-reveal-fixture', title: '显影回归', prompt: '', source: 'template-local',
    bricks: [{ id: 'base', brickId: 'brick-2x2', color: 'gray', pose: { xStud: 0, yStud: 0, zStud: 0, rotationQuarterTurns: 0 } }],
    steps: [{ id: 'base-step', title: 'Base', description: '', brickIds: ['base'] }],
  }
  const actor = {
    id: 'editor-hidden-unit', definitionId: 'knight', kind: 'actor', name: '待登场的角色',
    description: '', factionId: 'neutral', controller: 'rule', health: 100, maxHealth: 100,
    transform: { x: 2, y: 0, z: 2, rotationRadians: 0 },
    commandQueue: [], navigation: { status: 'idle', path: [], pathIndex: 0 },
    behaviorState: 'idle', combat: { cooldownRemainingSeconds: 0 },
    autonomy: { nextDecisionAtSeconds: 100, home: { x: 2, z: 2 } },
  }
  const world = {
    id: 'editor-reveal-world', planId: plan.id, randomSeed: 42, elapsedSeconds: 0, paused: true,
    entities: [actor], parties: [], events: [], pendingImpacts: [], scenarios: [],
    hiddenTargets: [{ kind: 'entity', id: actor.id }],
    narrative: { processedEventIds: [], memoriesByEntityId: {}, cluesByEntityId: {}, relationshipsByEntityId: {}, stories: [], directorTurns: [] },
  }
  await page.evaluate(draft => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([JSON.stringify(draft)], 'reveal-fixture.json', { type: 'application/json' }))
    window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, { plan, world, prompt: '' })
  const reveal = page.getByRole('button', { name: '创作显影：显示剧情隐藏对象' })
  await reveal.click()
  const locate = page.getByRole('button', { name: '定位编辑显影对象' })
  await locate.click()
  await page.getByRole('menuitem', { name: /^单位 ·/ }).first().click()
  await expect(page.locator('.world-entity-editor')).toBeVisible()
  await expect(reveal).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.workspace-mode-switch button').last().click()
  await expect(page.locator('.app-shell')).toHaveClass(/app-shell--play-mode/)
  await expect(locate).toHaveCount(0)
  await expect(reveal).toHaveCount(0)
})
