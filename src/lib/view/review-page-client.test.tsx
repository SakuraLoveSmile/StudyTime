import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewCard } from '@/lib/view/types';
import type { SrsCardFields } from '@/lib/srs/scheduler';
import { ReviewPageClient, updateSrsFields } from '@/app/(app)/review/ReviewPageClient';

vi.mock('@/app/actions/review', () => ({ rate: vi.fn() }));

const now = new Date(2026, 11, 6, 9);

const card: ReviewCard = {
  sourceId: 'source-1',
  id: 'card-1',
  q: 'What is Redis persistence?',
  one: 'RDB and AOF.',
  pts: ['RDB', 'AOF'],
  deep: 'Details.',
  followups: [],
  status: 'adopted',
  paused: false,
  difficulty: 2,
  level: 2,
  where: { kind: 'section', n: 1, title: 'Persistence' },
  quote: { before: '', text: 'RDB and AOF.', after: '', verified: true },
  deck: 'Redis',
  section: 'Persistence',
  sourceTitle: 'Redis interview',
};

function srsFields(): SrsCardFields {
  return {
    createdAt: new Date(2026, 10, 1, 9).toISOString(),
    due: new Date(2026, 11, 5, 9).toISOString(),
    stability: 30,
    difficultyFsrs: 5,
    elapsedDays: 3,
    scheduledDays: 30,
    learningSteps: 5,
    reps: 6,
    lapses: 0,
    state: 2,
    lastReview: new Date(2026, 11, 1, 9).toISOString(),
  };
}

describe('SPEC 5.16 review client preview fields', () => {
  it('updates the card fields after a rating while keeping createdAt and the source map', () => {
    const map = { 'card-1': srsFields() };
    const updated = updateSrsFields(map, 'card-1', 1, now);
    expect(updated).not.toBe(map);
    expect(updated['card-1']!.state).not.toBe(2);
    expect(updated['card-1']!.stability).toBeLessThan(30);
    expect(updated['card-1']!.createdAt).toBe(map['card-1']!.createdAt);
    expect(map['card-1']!.state).toBe(2);
    expect(updateSrsFields(map, 'missing', 1, now)).toBe(map);
  });

  it('previews a new state after rating 1 puts the same card back at the end of the queue', async () => {
    const rateAction = vi.fn(async () => ({ dueTomorrow: 18 }));
    render(<ReviewPageClient queue={[card]} nextDue={18} srs={{ 'card-1': srsFields() }} rateAction={rateAction} />);

    fireEvent.click(screen.getByTestId('rv-reveal'));
    const before = screen.getAllByTestId('rv-rate-int').map((node) => node.textContent);
    fireEvent.click(screen.getAllByTestId('rv-rate').find((node) => node.dataset.rating === '1')!);

    await waitFor(() => expect(screen.getByTestId('rv-prog-text')).toHaveTextContent('第 2 / 2 张'));
    expect(screen.getByTestId('rv-q')).toHaveTextContent('What is Redis persistence?');
    fireEvent.click(screen.getByTestId('rv-reveal'));
    const after = screen.getAllByTestId('rv-rate-int').map((node) => node.textContent);

    expect(rateAction).toHaveBeenCalledWith('card-1', 1);
    expect(after).not.toEqual(before);
    expect(after.some((text) => text?.includes('分钟'))).toBe(true);
  });
});