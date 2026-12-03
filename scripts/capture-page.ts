import type { Page } from '@playwright/test';

export async function capturePage(page: Page, path: string) {
  const root = page.locator('html');
  // Full-page screenshots use integer scroll metrics. The root's bounding box
  // retains the last fraction of a CSS pixel and Playwright rounds it outward.
  const losesBottom = await root.evaluate(element =>
    element.getBoundingClientRect().height > element.scrollHeight &&
    element.scrollWidth <= element.clientWidth,
  );
  if (losesBottom) return root.screenshot({ path });
  return page.screenshot({ path, fullPage: true });
}
