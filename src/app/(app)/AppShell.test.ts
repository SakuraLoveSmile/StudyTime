import { describe, expect, it } from 'vitest';
import { screenOf } from './AppShell';

describe('P1-04 AppShell route mapping', () => {
  it('maps /settings to the settings screen and keeps existing routes', () => {
    expect(screenOf('/settings')).toBe('settings');
    expect(screenOf('/settings/anything')).toBe('settings');
    expect(screenOf('/')).toBe('today');
    expect(screenOf('/library')).toBe('library');
    expect(screenOf('/lesson/a')).toBe('lesson');
    expect(screenOf('/review')).toBe('review');
    expect(screenOf('/import')).toBe('import');
  });
});
