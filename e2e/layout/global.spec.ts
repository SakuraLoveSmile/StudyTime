import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { designDir, manifest } from '../../scripts/frame-matrix';

const inventory: Record<string, { els: { id: string; text: string }[] }> =
  JSON.parse(readFileSync(join(designDir, 'inventory/inventory.json'), 'utf8'));

for (const width of [1280, 390]) {
  for (const state of manifest.states) {
    test(`S-28 allowed frame content at ${width} in ${state}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      const response = await page.goto(`/dev/frames?state=${state}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('[data-placeholder="Shell"], [data-testid="sh-app"]')).toHaveCount(1);
      const images = await page.locator('svg, img').evaluateAll(elements => elements.filter(element => {
        // Playwright also pierces the framework's shadow root, including its hidden devtools icon.
        const root = element.getRootNode();
        const hiddenTool = root instanceof ShadowRoot && root.host.localName === 'nextjs-portal' && !element.checkVisibility();
        return !hiddenTool;
      }).map(element => element.outerHTML));
      expect(images).toEqual([]);

      // The inventory is the rendered text from the canvas at this width, including substitutions.
      const reference = inventory[`app-${width}.${state}`].els.find(el => el.id === 'SH-APP')!.text;
      const visible = await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const texts: string[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const parent = node.parentElement;
          if (!parent || parent.closest('script,style,template,option') || !parent.checkVisibility({ visibilityProperty: true })) continue;
          const text = node.textContent?.trim().replace(/\s+/g, ' ');
          if (text) texts.push(text);
        }
        return texts;
      });
      // P1-03 intentionally adds the card/source management entry to P0 frames.
      const p103 = new Set(['管理']);
      for (const text of visible) {
        if (p103.has(text)) continue;
        expect(reference).toContain(text);
      }
    });
  }
}
