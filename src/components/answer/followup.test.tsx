import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { ImportScreen } from '@/components/import/ImportScreen';
import { LessonScreen } from '@/components/lesson/LessonScreen';
import { LibraryScreen } from '@/components/library/LibraryScreen';
import { ReviewSession } from '@/components/review/ReviewSession';
import { ReviewScreen } from '@/components/review/ReviewScreen';
import { t } from '@/copy/zh-CN';
import type { FollowupActionResult } from '@/lib/followup/types';
import type { Intervals } from '@/lib/derive/review';
import { fixtureView } from '@/lib/view/fixture';
import type { CardView, LessonView } from '@/lib/view/types';
import { AnswerBlock } from './AnswerBlock';

function lessonCard(state: string): { card: CardView; lesson: LessonView } {
  const view = fixtureView(`lesson-fu-${state}`);
  return {
    card: view.lesson!.sections.flatMap((section) => section.cards).find((card) => card.id === 'rdb-aof')!,
    lesson: view.lesson!,
  };
}

function showLesson(state: string) {
  const view = fixtureView(`lesson-fu-${state}`);
  render(<Shell view={view.shell}><LessonScreen view={view.lesson!} initialOpen={view.lessonOpen} /></Shell>);
  return view.lesson!;
}

it('S-FU-01 shows two idle follow-up buttons in the open lesson card', () => {
  const view = showLesson('idle');
  expect(screen.getByTestId('an-fu-label')).toHaveTextContent(t('answer.followups'));
  const chips = screen.getAllByTestId('an-fu-chip');
  expect(chips).toHaveLength(2);
  for (const chip of chips) {
    expect(chip).toHaveAttribute('data-state', 'idle');
    expect(chip).not.toHaveAttribute('aria-disabled');
    expect(within(chip).queryByTestId('fu-state')).toBeNull();
  }
  const card = view.sections.flatMap((section) => section.cards).find((entry) => entry.id === 'rdb-aof')!;
  expect(chips.map((chip) => chip.textContent)).toEqual(card.followups);
  expect(within(screen.getByTestId('an-fu')).queryAllByRole('textbox')).toHaveLength(0);
});

it('S-FU-02 shows the generating state on the first chip only', () => {
  showLesson('generating');
  const chips = screen.getAllByTestId('an-fu-chip');
  expect(chips[0]).toHaveAttribute('data-state', 'generating');
  expect(chips[0]).toHaveAttribute('aria-busy', 'true');
  expect(chips[0]).toHaveAttribute('aria-disabled', 'true');
  expect(within(chips[0]).getByTestId('fu-state')).toHaveTextContent(t('followup.generating'));
  expect(chips[1]).toHaveAttribute('data-state', 'idle');
  expect(screen.getAllByTestId('ls-card').find((card) => card.getAttribute('data-card') === 'rdb-aof')).toBeTruthy();
  expect(screen.getByTestId('an-pane')).toHaveAttribute('data-pane', 'one');
});

it('S-FU-03 shows added without changing the lesson card count or total', () => {
  const view = showLesson('added');
  const chips = screen.getAllByTestId('an-fu-chip');
  expect(chips[0]).toHaveAttribute('data-state', 'added');
  expect(chips[0]).toHaveAttribute('aria-disabled', 'true');
  expect(chips[0]).not.toHaveAttribute('aria-busy');
  expect(within(chips[0]).getByTestId('fu-state')).toHaveTextContent(t('followup.added'));
  expect(screen.getAllByTestId('ls-card')).toHaveLength(view.sections.length);
  expect(screen.getByTestId('ls-mast-total')).toHaveTextContent(t('lesson.mastery.total', { count: 30 }));
  expect(screen.queryByTestId('fu-mark')).toBeNull();
  expect(screen.queryByTestId('im-drafts')).toBeNull();
});

it('S-FU-04 shows a retryable failed state with the API reason', () => {
  showLesson('failed');
  const chips = screen.getAllByTestId('an-fu-chip');
  expect(chips[0]).toHaveAttribute('data-state', 'failed');
  expect(chips[0]).not.toHaveAttribute('aria-disabled');
  expect(chips[0]).not.toHaveAttribute('aria-busy');
  expect(within(chips[0]).getByTestId('fu-state')).toHaveTextContent(
    t('followup.failed', { reason: t('source.reason.api') }),
  );
  expect(chips[1]).toHaveAttribute('data-state', 'idle');
});

it('S-FU-05 shows the generating state on the review answer', () => {
  const view = fixtureView('review-fu-generating');
  render(<Shell view={view.shell}><ReviewScreen view={view.review!} /></Shell>);
  expect(screen.getByTestId('rv-card')).toHaveAttribute('data-revealed', 'true');
  expect(screen.getAllByTestId('rv-rate')).toHaveLength(4);
  expect(screen.getByTestId('rv-src')).toBeTruthy();
  expect(screen.getByTestId('rv-keys')).toBeTruthy();
  const chips = screen.getAllByTestId('an-fu-chip');
  expect(chips[0]).toHaveAttribute('data-state', 'generating');
  expect(chips[0]).toHaveAttribute('aria-busy', 'true');
  expect(chips[0]).toHaveAttribute('aria-disabled', 'true');
  expect(chips[0]).toHaveTextContent(t('followup.generating'));
});

it('S-FU-06 renders the two-line run and the marked follow-up draft', () => {
  const view = fixtureView('import-fu-draft');
  render(<Shell view={view.shell}><ImportScreen view={view.import!} /></Shell>);
  const lines = screen.getAllByTestId('im-log-line');
  expect(lines).toHaveLength(2);
  expect(lines.map((line) => line.getAttribute('data-status'))).toEqual(['ok', 'ok']);
  expect(screen.getAllByTestId('im-log-key').map((el) => el.textContent)).toEqual([
    t('import.step.followup'), t('import.step.verify'),
  ]);
  expect(screen.getByTestId('im-log-sum')).toHaveTextContent(t('import.log.done', { seconds: '6.2', cost: '0.01' }));
  expect(screen.getByTestId('im-dr-title')).toHaveTextContent(t('import.drafts.title', { count: 1 }));
  const row = screen.getByTestId('im-dr-row');
  expect(row).toHaveAttribute('data-followup', 'true');
  expect(row).toHaveAttribute('data-verified', 'true');
  expect(within(row).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  expect(within(row).getByTestId('fu-mark')).toHaveTextContent(t('import.drafts.followup'));
  expect(screen.getByTestId('im-dr-adopt')).toHaveTextContent(t('import.drafts.adopt', { count: 1 }));
  expect(screen.getByTestId('im-dr-adopt')).toHaveAttribute('data-count', '1');
  expect(screen.getByTestId('im-dr-open')).toHaveTextContent(t('import.drafts.open'));
  expect(screen.queryByTestId('im-err')).toBeNull();
});

it('S-FU-07 renders the source row review state and the updated group mastery', () => {
  const view = fixtureView('library-fu-pending');
  render(<Shell view={view.shell}><LibraryScreen view={view.library!} /></Shell>);
  expect(screen.getByTestId('lb-sub')).toHaveTextContent(t('library.sub', { sources: 7, decks: 4 }));
  const groups = screen.getAllByTestId('lb-group');
  const redis = groups.find((group) => group.getAttribute('data-deck') === 'Redis')!;
  expect(within(redis).getByTestId('lb-group-meta')).toHaveTextContent(t('library.group.meta', { count: 35, pct: 66 }));
  const row = within(redis).getByTestId('lb-row');
  expect(row).toHaveAttribute('data-state', 'review');
  expect(within(row).getByTestId('lb-row-meta')).toHaveTextContent(
    [t('source.kind.web'), t('source.cards', { count: 35 }), t('date.monthDay', { month: 12, day: 1 })].join(' · '),
  );
  expect(within(row).getByTestId('lb-row-status')).toHaveTextContent(t('source.status.review', { pending: 1 }));
  const aqs = screen.getAllByTestId('lb-row').find((element) => element.textContent?.includes('AQS'))!;
  expect(within(aqs).getByTestId('lb-row-status')).toHaveTextContent(t('source.status.review', { pending: 5 }));
});

it('B-FU-01 locks one chip, ignores repeats and resolves to added', async () => {
  const user = userEvent.setup();
  const request = Promise.withResolvers<FollowupActionResult>();
  const generate = vi.fn(() => request.promise);
  const { card } = lessonCard('idle');
  render(<AnswerBlock card={card} sourceId="source-1" onGenerate={generate} />);
  const custom = card.followups[0]!;
  const first = screen.getAllByTestId('an-fu-chip')[0]!;
  expect(first).not.toHaveAttribute('aria-disabled');
  await user.click(first);
  expect(first).toHaveAttribute('data-state', 'generating');
  expect(first).toHaveAttribute('aria-busy', 'true');
  expect(first).toHaveAttribute('aria-disabled', 'true');
  expect(generate).toHaveBeenCalledExactlyOnceWith('source-1', card.id, custom);
  await user.click(first);
  await user.keyboard('{Enter}');
  expect(generate).toHaveBeenCalledTimes(1);
  await act(async () => request.resolve({ state: 'added' }));
  expect(first).toHaveAttribute('data-state', 'added');
  expect(first).toHaveAttribute('aria-disabled', 'true');
  expect(first).not.toHaveAttribute('aria-busy');
  expect(first).toHaveTextContent(custom);
  expect(within(first).getByTestId('fu-state')).toHaveTextContent(t('followup.added'));
});

it('B-FU-04 retries a failed chip and announces the state', async () => {
  const user = userEvent.setup();
  const generate = vi.fn().mockResolvedValue({ state: 'added' });
  const { card } = lessonCard('failed');
  render(<AnswerBlock card={card} sourceId="source-1" onGenerate={generate} />);
  const first = screen.getAllByTestId('an-fu-chip')[0]!;
  expect(first).toHaveAttribute('data-state', 'failed');
  expect(within(first).getByTestId('fu-state')).toHaveAttribute('aria-live', 'polite');
  await user.click(first);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(first).toHaveAttribute('data-state', 'added');
});

it('B-FU-08 triggers an idle chip with the keyboard', async () => {
  const user = userEvent.setup();
  const generate = vi.fn().mockResolvedValue({ state: 'added' });
  const { card } = lessonCard('idle');
  render(<AnswerBlock card={card} sourceId="source-1" onGenerate={generate} />);
  const first = screen.getAllByTestId('an-fu-chip')[0]!;
  first.focus();
  await user.keyboard('{Enter}');
  expect(generate).toHaveBeenCalledTimes(1);
  expect(first).toHaveAttribute('data-state', 'added');
});

it('B-FU-07 keeps the added state when the review card returns in the same session', async () => {
  const user = userEvent.setup();
  const card = fixtureView('review-question').review!.card!;
  const preview = (): Intervals => [60_000, 600_000, 86_400_000, 864_000_000];
  const rate = vi.fn().mockResolvedValue({ dueTomorrow: 0 });
  const generate = vi.fn().mockResolvedValue({ state: 'added' });
  render(<ReviewSession queue={[card]} preview={preview} rate={rate} nextDue={0} onGenerateFollowup={generate} />);
  await user.click(screen.getByTestId('rv-reveal'));
  const first = screen.getAllByTestId('an-fu-chip')[0]!;
  await user.click(first);
  expect(first).toHaveAttribute('data-state', 'added');
  await user.keyboard('1');
  expect(rate).toHaveBeenCalledWith(card.id, 1);
  expect(screen.getByTestId('rv-q')).toHaveTextContent(card.q);
  await user.click(screen.getByTestId('rv-reveal'));
  expect(screen.getAllByTestId('an-fu-chip')[0]).toHaveAttribute('data-state', 'added');
});
