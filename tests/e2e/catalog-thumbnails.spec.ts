import { expect, test } from '@playwright/test'

test('the parts catalog uses high-resolution LDraw thumbnails', async ({ page }) => {
  await page.goto('./?preset=robot')
  const preview = page.locator('.parts-list .part-glyph img[data-glyph-source="ldraw"]').first()
  await expect(preview).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => ({
    width: image.naturalWidth, height: image.naturalHeight,
  }))).toEqual({ width: 164, height: 116 })
})
