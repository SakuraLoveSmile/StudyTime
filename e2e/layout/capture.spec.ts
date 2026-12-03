import { expect, test } from '@playwright/test';
import { capturePage } from '../../scripts/capture-page';

test('SPEC §11 captures the whole content at DPR 2, including a fractional bottom', async ({ page }, testInfo) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  for (const height of [100, 900, 950.25]) {
    await page.setContent(`<style>body { margin: 0 } main { height: ${height}px }</style><main></main>`);
    const png = await capturePage(page, testInfo.outputPath(`frame-${height}.png`));
    const expectedHeight = Math.max(viewport.height, Math.ceil(height));
    expect(png.readUInt32BE(16)).toBe(viewport.width * 2);
    expect(png.readUInt32BE(20)).toBe(expectedHeight * 2);
    expect(await page.evaluate(() => window.innerHeight)).toBe(viewport.height);
  }
});
