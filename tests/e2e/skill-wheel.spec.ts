import { test, expect } from '@playwright/test'

test('Tab wheel switches between combat/build modes and allies on release', async ({ page }) => {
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
    window.addEventListener('brick-flow-fp-switch-ally', () => { host.dataset.switch = 'yes' })
    window.addEventListener('brick-flow-fp-pick-brick', () => { host.dataset.pick = 'yes' })
    const root = createRoot(host)
    let mode: 'combat' | 'build' = 'combat'
    const render = () => root.render(React.createElement(SkillWheel, {
      actorId: 'priest', role: 'priest', zh: true, weapon: '法杖', equipped: true,
      mode,
      onSetMode: (next: 'combat' | 'build') => { mode = next; host.dataset.mode = next; render() },
    }))
    render()
  })
  await expect(page.locator('.fp-equipped')).toHaveText('恢复')
  await page.keyboard.down('Tab')
  await expect(page.locator('.fp-choice')).toHaveCount(2)
  await page.keyboard.up('Tab')
  await expect(page.locator('.fp-wheel')).toHaveCount(0)
  await expect(page.locator('[data-mode]')).toHaveCount(0)
  await page.keyboard.down('Tab')
  await page.locator('.fp-choice').filter({ hasText: '建造模式' }).hover()
  await page.keyboard.up('Tab')
  await expect(page.locator('[data-mode="build"]')).toHaveCount(1)
  await page.keyboard.down('Tab')
  await expect(page.locator('.fp-choice')).toHaveCount(3)
  await page.locator('.fp-choice').filter({ hasText: '吸取砖块' }).hover()
  await page.keyboard.up('Tab')
  await expect(page.locator('[data-pick="yes"]')).toHaveCount(1)
  await page.keyboard.down('Tab')
  await expect(page.locator('.fp-choice').filter({ hasText: '战斗模式' })).toHaveCount(1)
  await page.locator('.fp-choice').filter({ hasText: '战斗模式' }).hover()
  await page.keyboard.up('Tab')
  await expect(page.locator('[data-mode="combat"]')).toHaveCount(1)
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
