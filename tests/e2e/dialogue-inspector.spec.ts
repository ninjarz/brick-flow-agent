import { expect, test } from '@playwright/test'

test('dialogue controls stay inside the inspector and remain usable when narrowed', async ({ page }) => {
  await page.goto('./?preset=robot')
  await page.evaluate(async () => {
    const fixturePath = '/brick-flow-agent/tests/e2e/fixtures/dialogueInspector.ts'
    const { mountDialogueInspector } = await import(fixturePath)
    mountDialogueInspector()
  })
  const host = page.locator('#inspector-fixture')
  const rows = host.locator('.scenario-dialogue-row')
  const fits = () => rows.evaluateAll(items => items.every(row => {
    const rect = row.getBoundingClientRect()
    return row.scrollWidth <= row.clientWidth + 1
      && [...row.querySelectorAll('select,input,button,textarea')].every(control => {
        const item = control.getBoundingClientRect()
        return item.width > 0 && item.left >= rect.left - 1 && item.right <= rect.right + 1
      })
  }))
  await expect(rows).toHaveCount(2)
  await expect.poll(fits).toBe(true)
  await host.evaluate(element => { element.style.width = '265px' })
  await expect.poll(fits).toBe(true)
  const firstLine = host.getByRole('textbox', { name: '第 1 句台词' })
  await expect(firstLine).toHaveValue(/悟空，前头山势险峻/)
  await rows.nth(1).getByTitle('上移', { exact: true }).click()
  await expect(firstLine).toHaveValue(/师父放心/)
  await host.getByRole('spinbutton', { name: '第 1 句时长（秒）' }).fill('4.5')
  await expect(host.getByRole('spinbutton', { name: '第 1 句时长（秒）' })).toHaveValue('4.5')
  await rows.nth(1).getByTitle('删除台词', { exact: true }).click()
  await expect(rows).toHaveCount(1)
})

test('trigger editor separates affinity, conditions and alternative controls', async ({ page }) => {
  await page.goto('./?preset=robot')
  await page.evaluate(async () => {
    const fixturePath = '/brick-flow-agent/tests/e2e/fixtures/dialogueInspector.ts'
    const { mountDialogueInspector } = await import(fixturePath)
    mountDialogueInspector('xy-m1')
  })
  const host = page.locator('#inspector-fixture')
  const fields = host.locator('.scenario-graph-trigger-fields').first()
  await expect(fields).toBeVisible()
  await host.evaluate(element => { element.style.width = '265px' })
  await expect(fields.getByPlaceholder('不限制')).toBeHidden()
  await fields.locator('summary').filter({ hasText: '高级条件与备选触发' }).click()
  expect(await fields.locator('.scenario-inspector-detail-fields').evaluate(group => {
    const affinity = group.querySelector('input[placeholder="不限制"]')!.getBoundingClientRect()
    const conditions = [...group.querySelectorAll(':scope > .scenario-condition-editor')].map(item => item.getBoundingClientRect())
    const alternate = group.querySelector('.scenario-alternative-triggers > button')!.getBoundingClientRect()
    const sections = [affinity, ...conditions, alternate]
    return sections.slice(1).map((section, index) => section.top - sections[index].bottom)
  })).toEqual([8, 8, 8, 8])
  await fields.locator('summary').filter({ hasText: '组合条件' }).click()
  await expect(fields.getByRole('checkbox', { name: '结果取反', exact: true })).toBeVisible()
  await fields.getByRole('button', { name: '备选触发（满足任一即可）' }).click()
  await expect(fields.getByRole('combobox', { name: '备选触发事件' })).toBeVisible()
  await host.getByRole('button', { name: '添加情况', exact: true }).click()
  await expect(host.locator('.scenario-graph-trigger-fields')).toHaveCount(2)
  await expect(host.getByText('xy-m1', { exact: true })).toBeHidden()
  await host.getByText('节点引用 ID', { exact: true }).click()
  await expect(host.getByText('xy-m1', { exact: true })).toBeVisible()
  await host.getByText('超时与冷却', { exact: true }).click()
  await expect(host.getByRole('checkbox', { name: '超时出口' })).toBeVisible()
})

test('White Bone Ridge wait exposes editable readiness and cancellation conditions', async ({ page }) => {
  await page.goto('./?preset=robot')
  await page.evaluate(async () => {
    const fixturePath = '/brick-flow-agent/tests/e2e/fixtures/dialogueInspector.ts'
    const { mountDialogueInspector } = await import(fixturePath)
    mountDialogueInspector('xy-m2')
  })
  const host = page.locator('#inspector-fixture')
  const ready = host.locator('details.scenario-condition-editor').filter({ has: page.locator('summary').filter({ hasText: '触发后等待条件' }) })
  const cancel = host.locator('details.scenario-condition-editor').filter({ has: page.locator('summary').filter({ hasText: '取消本次触发条件' }) })
  await expect(ready.locator('.scenario-condition-row')).toHaveCount(3)
  await expect(cancel.locator('.scenario-condition-row')).toHaveCount(1)
  await expect(cancel.getByRole('checkbox', { name: '结果取反' })).toBeChecked()
  const range = ready.getByRole('spinbutton', { name: '距离不超过（格）' })
  await expect(range).toHaveValue('8')
  await range.fill('7')
  await expect(range).toHaveValue('7')
})
