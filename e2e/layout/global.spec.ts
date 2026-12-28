import { expect, test } from '@playwright/test';
import { manifest } from '../../scripts/frame-matrix';
import { frameReference } from './frame-reference';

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
        // P1-05 adds inline search icons and illustration inside the search delta.
        const inSearch = !!element.closest('[data-testid="ps-form"], [data-testid="ps-results"], [data-testid="ps-empty"]');
        return !hiddenTool && !inSearch;
      }).map(element => element.outerHTML));
      expect(images).toEqual([]);

      // The snapshot is the rendered text from the P0 canvas at this width, including substitutions.
      const reference = frameReference[`app-${width}.${state}`];
      const visible = await page.evaluate(() => {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const texts: string[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const parent = node.parentElement;
          if (!parent || parent.closest('script,style,template,option') || !parent.checkVisibility({ visibilityProperty: true })) continue;
          const text = node.textContent?.trim().replace(/\s+/g, ' ');
          if (!text) continue;
          // P1-04 adds only the fifth nav item「设置」; P1-03 adds「管理」only on card/source management buttons.
          const allowedSettings = text === '设置' && !!parent.closest('[data-testid="sh-side"]');
          const allowedManage = text === '管理' && !!parent.closest('[data-testid="mg-card-manage"], [data-testid="mg-source-manage"]');
          const allowedSearch = !!parent.closest('[data-testid="ps-form"], [data-testid="ps-results"], [data-testid="ps-empty"], [data-testid="ps-filter"]');
          // P2-09 adds 这张有问题 on the review card and 写一张卡 in a lesson section head.
          const allowedReviewEdit = (text === '这张有问题' && !!parent.closest('[data-testid="fx-mark"]'))
            || (text === '写一张卡' && !!parent.closest('[data-testid="fx-write"]'));
          if (allowedSettings || allowedManage || allowedSearch || allowedReviewEdit) continue;
          texts.push(text);
        }
        return texts;
      });
      for (const text of visible) {
        expect(reference).toContain(text);
      }
    });
  }
}
