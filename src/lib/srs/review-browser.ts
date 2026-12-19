import { createHash } from 'node:crypto';

export const REVIEW_BROWSER_COOKIE = 'shixi-review-browser';

export function reviewBrowserDigest(token: string | undefined): string | null {
  if (!token || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token)) {
    return null;
  }
  return createHash('sha256').update(token).digest('hex');
}
