import { expect, test } from '@playwright/test';

test('B-23 production returns 404 for the development frame route', async ({ request }) => {
  const response = await request.get('/dev/frames?state=today');
  expect(response.status()).toBe(404);
  expect(await response.text()).not.toContain('data-placeholder="TodayScreen"');
});
