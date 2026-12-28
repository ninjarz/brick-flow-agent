import { test, expect } from '@playwright/test'

test('Tab equips a priest skill without firing or switching allies', async ({ page }) => {
  await page.route('**/src/main.tsx*', route => route.fulfill({
    contentType: 'application/javascript',
    body: "import './index.css'; import './App.css'",
  }))
  await page.goto('./')
  await page.evaluate(async () => {
    const fixture = '/brick-flow-agent/tests/e2e/fixtures/storyDockModules.ts'
    const { React, createRoot } = await import(fixture)
    const path = '/brick-flow-agent/src/components/SkillWheel.tsx'
    const { SkillWheel } = await import(path)
    const host = document.body.appendChild(document.createElement('div'))
    window.addEventListener('brick-flow-equip', e => { host.dataset.skill = (e as CustomEvent).detail })
    window.addEventListener('brick-flow-fp-switch-ally', () => { host.dataset.switch = 'yes' })
    createRoot(host).render(React.createElement(SkillWheel, {
      actorId: 'priest', role: 'priest', zh: true, weapon: '法杖', equipped: true,
      selectSlot: (n: number) => { host.dataset.slot = String(n) },
    }))
  })
  await expect(page.locator('.fp-equipped')).toHaveText('恢复')
  await page.keyboard.down('Tab')
  await page.getByText('复活', { exact: true }).first().hover()
  await page.keyboard.up('Tab')
  await expect(page.locator('.fp-wheel')).toHaveCount(0)
  await expect(page.locator('[data-slot="0"][data-skill="revive"]')).toHaveCount(1)
  await expect(page.locator('[data-switch]')).toHaveCount(0)
  await page.keyboard.down('Tab')
  await page.keyboard.up('Tab')
  await expect(page.locator('.fp-wheel')).toHaveCount(0)
  await expect(page.locator('.fp-equipped')).toHaveText('复活')
  await page.keyboard.down('Tab')
  await page.locator('.fp-choice').filter({ hasText: '切换队友' }).hover()
  await page.mouse.click(200, 200, { button: 'right' })
  await page.keyboard.up('Tab')
  await expect(page.locator('[data-switch]')).toHaveCount(0)
  await page.keyboard.down('Tab')
  await page.locator('.fp-choice').filter({ hasText: '切换队友' }).hover()
  await page.keyboard.up('Tab')
  await expect(page.locator('[data-switch=yes]')).toHaveCount(1)
})
