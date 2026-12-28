import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrameScreen } from '@/app/dev/frames/screens';
import { fixtureView } from '@/lib/view/fixture';
import { t } from '@/copy/zh-CN';
import type { CardView, ReviewView } from '@/lib/view/types';
import { AnswerBlock } from '@/components/answer/AnswerBlock';
import { ReviewScreen } from './ReviewScreen';
import rawCards from '@/lib/view/fixture/review-edit.json';

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/review/marked',
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

function mountFx(state: string) {
  const view = fixtureView(`fx-${state}`);
  render(<FrameScreen view={view} />);
  return view;
}
function mount(state: string) {
  const view = fixtureView(state);
  render(<FrameScreen view={view} />);
  return view;
}
afterEach(() => cleanup());

describe('SPEC §7.2 structural assertions (fx frames)', () => {
  it('S-FX-01 puts rv-reveal then fx-mark in the last row on the question side', () => {
    for (const state of ['review-question', 'review-rated', 'review-marked', 'review-refused', 'review-undo-failed']) {
      mountFx(state);
      const card = screen.getByTestId('rv-card');
      const foot = screen.getByTestId('fx-foot');
      expect(card.lastElementChild).toBe(foot);
      expect(childrenIds(foot)).toEqual(['rv-reveal', 'fx-mark']);
      expect(screen.getByTestId('fx-mark')).toHaveTextContent(t('review.mark'));
      expect(screen.queryByTestId('rv-src')).toBeNull();
      expect(screen.queryByTestId('rv-rates')).toBeNull();
      cleanup();
    }
  });

  it('S-FX-02 puts rv-src then fx-mark on the answer side with tabs and ratings below', () => {
    const expectedSrc: Record<string, string> = {
      'review-answer': '\u51fa\u5904\uff1aJava \u5e76\u53d1 AQS \u6e90\u7801\u7b14\u8bb0 · \u7b2c 1 \u8282\u300c\u5e76\u53d1\u57fa\u7840\u300d',
      'review-undone': '\u51fa\u5904\uff1aJava \u5e76\u53d1 AQS \u6e90\u7801\u7b14\u8bb0 · \u7b2c 1 \u8282\u300c\u5e76\u53d1\u57fa\u7840\u300d',
      'review-mark-failed': '\u51fa\u5904\uff1aRedis \u9ad8\u9891\u9762\u8bd5\u9898 30 \u95ee · \u7b2c 1 \u8282\u300c\u57fa\u7840\u300d',
    };
    for (const state of ['review-answer', 'review-undone', 'review-mark-failed']) {
      mountFx(state);
      const foot = screen.getByTestId('fx-foot');
      expect(screen.getByTestId('rv-card').lastElementChild).toBe(foot);
      expect(childrenIds(foot)).toEqual(['rv-src', 'fx-mark']);
      expect(screen.getByTestId('rv-src')).toHaveTextContent(expectedSrc[state]!);
      expect(screen.getAllByTestId('an-tab')).toHaveLength(3);
      expect(screen.getAllByTestId('rv-rate')).toHaveLength(4);
      cleanup();
    }
  });

  it('S-FX-03 S-FX-05 renders the step line texts, last step and undo', () => {
    const rows: [string, string, string, boolean, string | null][] = [
      ['review-rated', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u79d2\u7b54\u300d', true, null],
      ['review-own', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u8bb0\u5f97\u300d', true, null],
      ['done-marked', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u8bb0\u5f97\u300d', true, null],
      ['done-cleared', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u8bb0\u5f97\u300d', true, null],
      ['done-plain', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u8bb0\u5f97\u300d', true, null],
      ['done-more', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u5fd8\u4e86\u300d', true, null],
      ['done-more-failed', 'rated', '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u5fd8\u4e86\u300d', true, null],
      ['review-marked', 'marked', '\u4e0a\u4e00\u5f20\u6807\u4e86\u300c\u6709\u95ee\u9898\u300d\uff0c\u590d\u4e60\u5b8c\u518d\u5904\u7406', true, null],
      ['done-all-marked', 'marked', '\u4e0a\u4e00\u5f20\u6807\u4e86\u300c\u6709\u95ee\u9898\u300d', true, null],
      ['done-next', 'marked', '\u4e0a\u4e00\u5f20\u6807\u4e86\u300c\u6709\u95ee\u9898\u300d', true, null],
      ['review-undo-failed', 'undo-failed', '\u64a4\u56de\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5', true, null],
      ['review-mark-failed', 'mark-failed', '\u6807\u8bb0\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5', true, '\u4e0a\u4e00\u5f20\u8bc4\u4e86\u300c\u79d2\u7b54\u300d'],
      ['review-undone', 'undone', '\u5df2\u64a4\u56de\u300c\u79d2\u7b54\u300d\uff0c\u91cd\u65b0\u8bc4\u4e00\u6b21', false, null],
      ['review-refused', 'refused', '\u64a4\u4e0d\u56de\u6765\u4e86\uff1a\u540e\u6765\u53c8\u6709\u522b\u7684\u6539\u52a8', false, null],
    ];
    for (const [state, dataState, text, undo, last] of rows) {
      mountFx(state);
      const steps = screen.queryAllByTestId('fx-step');
      expect(steps).toHaveLength(1);
      expect(steps[0]).toHaveAttribute('data-state', dataState);
      expect(screen.getByTestId('fx-step-text').textContent).toBe(text);
      if (undo) {
        const button = screen.getByTestId('fx-undo');
        expect(button).toHaveTextContent('\u64a4\u56de');
        expect(within(button).getByTestId('fx-undo-kbd')).toHaveTextContent('⌘Z');
        expect(steps[0].lastElementChild).toBe(button);
      } else {
        expect(screen.queryByTestId('fx-undo')).toBeNull();
      }
      if (last) expect(screen.getByTestId('fx-step-last')).toHaveTextContent(last);
      else expect(screen.queryByTestId('fx-step-last')).toBeNull();
      cleanup();
    }
    for (const state of ['review-question', 'review-answer', 'done-empty', 'fix-list', 'today-marked', 'lesson-menu']) {
      mountFx(state);
      expect(screen.queryByTestId('fx-step')).toBeNull();
      cleanup();
    }
  });

  it('S-FX-04 places fx-step directly before rv-keys or directly after rv-done/rv-empty', () => {
    for (const state of ['review-rated', 'review-marked', 'review-refused']) {
      mountFx(state);
      const step = screen.getByTestId('fx-step');
      expect(step.nextElementSibling).toBe(screen.getByTestId('rv-keys'));
      cleanup();
    }
    mountFx('review-mark-failed');
    expect(screen.getByTestId('fx-step').previousElementSibling).toBe(screen.getByTestId('rv-rates'));
    expect(screen.getByTestId('fx-step').nextElementSibling).toBe(screen.getByTestId('rv-keys'));
    cleanup();
    for (const state of ['done-marked', 'done-next', 'done-more-failed', 'done-all-marked']) {
      mountFx(state);
      const step = screen.getByTestId('fx-step');
      expect((step.previousElementSibling as HTMLElement | null)?.dataset.testid).toMatch(/^rv-(done|empty)$/);
      cleanup();
    }
  });

  it('S-FX-06 renders an own card without tabs, follow-up chips or source quote link', () => {
    mountFx('review-own');
    expect(screen.queryByTestId('an-tabs')).toBeNull();
    expect(screen.queryByTestId('an-fu')).toBeNull();
    expect(screen.queryByTestId('an-pane')).not.toHaveAttribute('role');
    expect(screen.getByTestId('rv-src')).toHaveTextContent('\u81ea\u5df1\u5199\u7684 · Java \u5e76\u53d1 AQS \u6e90\u7801\u7b14\u8bb0\u300c\u9501\u4e0e\u961f\u5217\u300d');
  });

  it('S-FX-07 shows progress and sidebar numbers of each state row', () => {
    const rows: [string, string | null, string | null][] = [
      ['review-question', '1 / 24', '24'], ['review-answer', '1 / 24', '24'],
      ['review-rated', '2 / 24', '23'], ['review-undone', '1 / 24', '24'],
      ['review-marked', '1 / 23', '23'], ['review-refused', '2 / 24', '23'],
      ['review-undo-failed', '2 / 24', '23'], ['review-mark-failed', '2 / 24', '23'],
      ['review-own', '20 / 25', '6'], ['done-cleared', null, '2'], ['done-more', null, '1'],
      ['done-more-failed', null, '1'], ['done-next', null, '1'], ['fix-list', null, '21'],
      ['fix-said', null, '22'], ['fix-delete', null, '21'], ['fix-edge', null, '21'],
      ['fix-cleared', null, '22'], ['today-marked', null, '21'], ['lesson-menu', null, '24'],
      ['lesson-marked', null, '23'], ['lesson-own', null, '25'], ['edit-card', null, '21'],
      ['edit-missing', null, '21'], ['write-card', null, '24'], ['write-failed', null, '24'],
      ['write-gone', null, '24'], ['source-delete', null, '25'],
    ];
    for (const [state, progress, badge] of rows) {
      mountFx(state);
      if (progress) {
        expect(screen.getByTestId('rv-prog-text')).toHaveTextContent(
          t('review.progress', { index: progress.split(' / ')[0]!, total: progress.split(' / ')[1]! }));
      }
      if (badge) expect(screen.getByTestId('sh-nav-badge')).toHaveTextContent(badge);
      else expect(screen.queryByTestId('sh-nav-badge')).toBeNull();
      cleanup();
    }
    for (const state of ['done-marked', 'done-plain', 'done-empty', 'done-all-marked', 'fix-empty', 'today-clear']) {
      mountFx(state);
      expect(screen.queryByTestId('sh-nav-badge')).toBeNull();
      cleanup();
    }
  });

  it('S-FX-08 renders done statistics, home and fx-more with its error', () => {
    const nums: Record<string, string[]> = {
      'done-marked': ['21', '16', '22'], 'done-cleared': ['21', '16', '22'], 'done-plain': ['24', '18', '21'],
      'done-more': ['24', '17', '21'], 'done-more-failed': ['24', '17', '21'],
    };
    for (const [state, expected] of Object.entries(nums)) {
      mountFx(state);
      expect(screen.getAllByTestId('rv-done-num').map((el) => el.textContent)).toEqual(expected);
      const done = screen.getByTestId('rv-done');
      const buttons = [...done.querySelectorAll('[data-testid="rv-done-home"], [data-testid="fx-more"]')];
      expect(buttons[0]).toHaveTextContent('\u56de\u5230\u4eca\u65e5');
      if (state === 'done-plain' || state === 'done-marked') expect(buttons).toHaveLength(1);
      if (state === 'done-cleared') expect(buttons[1]).toHaveTextContent('\u63a5\u7740\u590d\u4e60 2 \u5f20');
      if (state === 'done-more' || state === 'done-more-failed') expect(buttons[1]).toHaveTextContent('\u63a5\u7740\u590d\u4e60 1 \u5f20');
      if (state === 'done-more-failed') {
        expect(screen.getByTestId('fx-more-err')).toHaveTextContent('\u6253\u5f00\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5');
        expect(screen.getByTestId('fx-more-err').previousElementSibling).toBe(screen.getByTestId('fx-more'));
      } else expect(screen.queryByTestId('fx-more-err')).toBeNull();
      cleanup();
    }
  });

  it('S-FX-09 renders the empty card for done-empty/all-marked and done-next', () => {
    for (const state of ['done-empty', 'done-all-marked']) {
      mountFx(state);
      expect(screen.getByTestId('rv-empty-title')).toHaveTextContent('\u4eca\u5929\u6ca1\u6709\u8981\u590d\u4e60\u7684\u5361\u7247');
      expect(screen.getByTestId('rv-empty-body')).toHaveTextContent('\u4e0b\u4e00\u6279 22 \u5f20\u660e\u5929\u5230\u671f\u3002\u53ef\u4ee5\u5148\u5bfc\u5165\u65b0\u7684\u8d44\u6599\u3002');
      expect(screen.getByTestId('rv-empty-import')).toBeInTheDocument();
      expect(screen.getByTestId('rv-empty-home')).toBeInTheDocument();
      expect(screen.queryByTestId('fx-more')).toBeNull();
      cleanup();
    }
    mountFx('done-next');
    expect(screen.getByTestId('rv-empty-title')).toHaveTextContent('\u4eca\u5929\u6709 1 \u5f20\u5361\u7247\u8be5\u590d\u4e60\u4e86');
    expect(screen.getByTestId('fx-more')).toHaveTextContent('\u63a5\u7740\u590d\u4e60 1 \u5f20');
    expect(screen.getByTestId('rv-empty-home')).toBeInTheDocument();
    expect(screen.queryByTestId('rv-empty-body')).toBeNull();
    expect(screen.queryByTestId('rv-empty-import')).toBeNull();
  });

  it('S-FX-10 S-FX-11 S-FX-12 S-FX-13 S-FX-14 S-FX-15 lists waiting cards with title, hint, rows, source and error', () => {
    const lists: Record<string, [string, number, string[]]> = {
      'done-marked': ['part', 3, ['java-size', 'bigkey', 'tx']],
      'done-empty': ['part', 3, ['java-size', 'bigkey', 'tx']],
      'done-all-marked': ['part', 2, ['bigkey', 'tx']],
      'done-next': ['part', 2, ['bigkey', 'own-reject']],
      'fix-list': ['page', 3, ['java-size', 'bigkey', 'tx']],
      'fix-delete': ['page', 3, ['java-size', 'bigkey', 'tx']],
      'edit-card': ['page', 3, ['java-size', 'bigkey', 'tx']],
      'edit-missing': ['page', 3, ['java-size', 'bigkey', 'tx']],
      'fix-said': ['page', 2, ['java-size', 'tx']],
      'fix-edge': ['page', 12, ['long', 'own-reject', 'java-size', 'bigkey', 'tx', 'repl', 'sentinel', 'cluster', 'penetrate', 'avalanche', 'breakdown', 'lock']],
    };
    for (const [state, [place, count, order]] of Object.entries(lists)) {
      mountFx(state);
      const list = screen.getByTestId('fx-list');
      expect(list).toHaveAttribute('data-place', place);
      expect(list).toHaveAttribute('data-count', String(count));
      expect(screen.getByTestId('fx-title')).toHaveTextContent(`${count} \u5f20\u5361\u7b49\u4f60\u5904\u7406`);
      expect(screen.getByTestId('fx-hint').textContent).toBe(t('marked.hint'));
      const rows = screen.getAllByTestId('fx-row');
      expect(rows.map((row) => row.dataset.card)).toEqual(order);
      for (const row of rows) {
        expect(childrenIds(row)).toEqual(['fx-row-q', 'fx-row-a', 'fx-row-src', 'fx-row-acts']);
        expect(within(row).getByTestId('fx-row-q').textContent).toBeTruthy();
        expect(within(row).queryByTestId('an-tabs')).toBeNull();
        expect(within(row).queryByTestId('an-fu')).toBeNull();
        expect(within(row).queryByTestId('ls-card-mast')).toBeNull();
        expect(within(row).queryByTestId('mg-card-manage')).toBeNull();
        expect([...within(row).getByTestId('fx-row-acts').querySelectorAll('button')].map((el) => el.textContent))
          .toEqual([t('import.drafts.edit'), t('marked.back'), t('marked.pause'), t('action.delete')]);
      }
      const silent = rowCardsWithoutQuestion(order);
      expect(rows.map((row) => within(row).getByTestId('fx-row-a').textContent)).toEqual(silent.one);
      expect(rows.map((row) => within(row).getByTestId('fx-row-src').textContent)).toEqual(silent.src);
      cleanup();
    }
    mountFx('fix-list');
    const srcByCard = Object.fromEntries(screen.getAllByTestId('fx-row').map((row) => [row.dataset.card, within(row).getByTestId('fx-row-src').textContent]));
    expect(srcByCard.bigkey).toBe('\u51fa\u5904\uff1aRedis \u9ad8\u9891\u9762\u8bd5\u9898 30 \u95ee · \u7b2c 3 \u8282\u300c\u7f13\u5b58\u6cbb\u7406\u300d');
    expect(srcByCard.tx).toBe('\u51fa\u5904\uff1aRedis \u9ad8\u9891\u9762\u8bd5\u9898 30 \u95ee · \u7b2c 2 \u8282\u300c\u6301\u4e45\u5316\u300d');
    expect(srcByCard['own-reject']).toBeUndefined();
    cleanup();
    mountFx('done-next');
    expect(screen.getAllByTestId('fx-row-src').map((el) => el.textContent))
      .toContain('\u81ea\u5df1\u5199\u7684 · Java \u5e76\u53d1 AQS \u6e90\u7801\u7b14\u8bb0\u300c\u9501\u4e0e\u961f\u5217\u300d');
    cleanup();
    mountFx('fix-edge');
    expect(screen.getAllByTestId('fx-row-src').find((el) => el.textContent?.includes('.pdf'))?.textContent)
      .toMatch(/\.pdf · \u7b2c 214 \u9875$/);
    const said = screen.getByTestId('fx-said');
    expect(said).toHaveAttribute('data-state', 'back');
    expect(said).toHaveTextContent('\u5df2\u653e\u56de\u590d\u4e60');
    const sentinelRow = screen.getAllByTestId('fx-row').find((row) => row.dataset.card === 'sentinel')!;
    expect(said.nextElementSibling).toBe(sentinelRow);
    const errors = screen.getAllByTestId('fx-row-err');
    expect(errors).toHaveLength(1);
    const failedRow = screen.getAllByTestId('fx-row').find((row) => row.dataset.card === 'own-reject')!;
    expect(within(failedRow).getByTestId('fx-row-err')).toHaveTextContent('\u6682\u505c\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5');
    const acts = within(failedRow).getByTestId('fx-row-acts');
    expect((acts.lastElementChild as HTMLElement | null)?.dataset.testid).toBe('fx-row-err');
    expect(screen.getAllByTestId('fx-said')).toHaveLength(1);
    cleanup();
    mountFx('fix-said');
    expect(screen.getByTestId('fx-said')).toHaveAttribute('data-state', 'edited');
    expect(screen.getByTestId('fx-said')).toHaveTextContent('\u6539\u597d\u4e86\uff0c\u5df2\u653e\u56de\u590d\u4e60');
    const txRow = screen.getAllByTestId('fx-row').find((row) => row.dataset.card === 'tx')!;
    expect(screen.getByTestId('fx-said').nextElementSibling).toBe(txRow);
  });

  it('S-FX-16 renders FX-CLEAR in its three states', () => {
    mountFx('done-cleared');
    let clear = screen.getByTestId('fx-clear');
    expect(clear).toHaveAttribute('data-place', 'part');
    expect(clear).toHaveAttribute('data-state', 'handled');
    expect(clear.textContent).toBe('\u90fd\u5904\u7406\u5b8c\u4e86');
    expect(screen.queryByTestId('fx-list')).toBeNull();
    cleanup();
    mountFx('fix-cleared');
    clear = screen.getByTestId('fx-clear');
    expect(clear).toHaveAttribute('data-place', 'page');
    expect(clear).toHaveAttribute('data-state', 'handled');
    expect(screen.getByTestId('fx-clear-title')).toHaveTextContent('\u90fd\u5904\u7406\u5b8c\u4e86');
    expect(screen.getByTestId('fx-clear-go')).toHaveTextContent('\u63a5\u7740\u590d\u4e60 22 \u5f20');
    expect(screen.queryByTestId('fx-clear-body')).toBeNull();
    cleanup();
    mountFx('fix-empty');
    clear = screen.getByTestId('fx-clear');
    expect(clear).toHaveAttribute('data-state', 'none');
    expect(screen.getByTestId('fx-clear-title')).toHaveTextContent('\u6ca1\u6709\u7b49\u4f60\u5904\u7406\u7684\u5361');
    expect(screen.getByTestId('fx-clear-body')).toHaveTextContent('\u590d\u4e60\u65f6\u9047\u5230\u4e0d\u5bf9\u7684\u5361\uff0c\u70b9\u300c\u8fd9\u5f20\u6709\u95ee\u9898\u300d\uff0c\u5c31\u4f1a\u6392\u5230\u8fd9\u91cc\u3002');
    expect(screen.getByTestId('fx-clear-home')).toHaveTextContent('\u56de\u5230\u4eca\u65e5');
  });

  it('S-FX-17 opens the delete dialog over the same list', () => {
    mountFx('fix-delete');
    const dialog = screen.getByTestId('mg-card-confirm');
    expect(within(dialog).getByTestId('mg-card-confirm-target')).toHaveTextContent('\u8fd9\u4efd Java \u5e76\u53d1\u7f16\u7a0b\u9762\u6e23\u9006\u88ad\u8d44\u6599\u7684\u7bc7\u5e45\u548c\u9898\u91cf\u662f\u591a\u5c11\uff1f');
    expect(within(dialog).getByTestId('mg-card-confirm-warn')).toHaveTextContent(t('card.delete.warning'));
    expect(within(dialog).getByTestId('mg-confirm-keys')).toHaveTextContent(t('confirm.keys'));
    expect(within(dialog).getByTestId('mg-card-confirm-cancel')).toHaveTextContent('\u53d6\u6d88');
    expect(within(dialog).getByTestId('mg-card-confirm-ok')).toHaveTextContent('\u5220\u9664');
    expect(screen.getAllByTestId('fx-row').map((row) => row.dataset.card)).toEqual(['java-size', 'bigkey', 'tx']);
  });

  it('S-FX-18 shows the today notice between head and boxes', () => {
    mountFx('today-marked');
    const notice = screen.getByTestId('fx-notice');
    expect(notice).toHaveAttribute('data-count', '3');
    expect(notice).toHaveTextContent('3 \u5f20\u5361\u7b49\u4f60\u5904\u7406');
    expect(within(notice).getByTestId('fx-notice-hint')).toHaveTextContent('\u6807\u4e86\u300c\u6709\u95ee\u9898\u300d\uff0c\u5904\u7406\u5b8c\u624d\u4f1a\u518d\u51fa\u9898');
    expect(within(notice).getByTestId('fx-notice-go')).toHaveTextContent('\u53bb\u5904\u7406');
    const main = screen.getByTestId('sh-main');
    const head = screen.getByTestId('td-head');
    expect(head.nextElementSibling).toBe(notice);
    expect(main.children[0]).toBe(head);
    expect(main.children[1]).toBe(notice);
    expect(screen.getByTestId('td-title')).toHaveTextContent('\u4eca\u5929\u6709 21 \u5f20\u5361\u7247\u8be5\u590d\u4e60\u4e86');
    expect(screen.getByTestId('td-sub')).toHaveTextContent('16 \u5f20\u590d\u4e60 + 5 \u5f20\u65b0\u5361 · \u9884\u8ba1 11 \u5206\u949f');
    cleanup();
    mountFx('today-clear');
    expect(screen.getByTestId('fx-notice')).toHaveAttribute('data-count', '3');
    expect(screen.queryByTestId('td-start')).toBeNull();
  });

  it('S-FX-19 lists the management menu items for normal, waiting and paused cards', () => {
    mountFx('lesson-menu');
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['\u7f16\u8f91\u5361\u7247', '\u6682\u505c\u5361\u7247', '\u5220\u9664\u5361\u7247']);
    cleanup();
    mountFx('lesson-marked');
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['\u7f16\u8f91\u5361\u7247', '\u653e\u56de\u590d\u4e60', '\u6682\u505c\u5361\u7247', '\u5220\u9664\u5361\u7247']);
    cleanup();
    const paused = fixtureView('lesson-card-paused');
    render(<FrameScreen view={{ ...paused, manage: { kind: 'card-menu', cardId: 'java-meta' } }} />);
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['\u7f16\u8f91\u5361\u7247', '\u6062\u590d\u5361\u7247', '\u5220\u9664\u5361\u7247']);
  });

  it('S-FX-20 marks only the waiting card chip and keeps it beside the difficulty dots', () => {
    mountFx('lesson-marked');
    const marked = document.querySelectorAll('[data-testid="ls-card"][data-marked="true"]');
    expect(marked).toHaveLength(1);
    const head = marked[0]!.querySelector('[data-testid="ls-card-head"]')!;
    expect([...head.querySelectorAll<HTMLElement>('[data-testid="fx-card-marked"], [data-testid="ls-card-diff"], [data-testid="ls-card-mast"]')]
      .map((el) => el.dataset.testid)).toEqual(['fx-card-marked', 'ls-card-diff', 'ls-card-mast']);
    expect(within(marked[0] as HTMLElement).getByTestId('fx-card-marked')).toHaveTextContent('\u6709\u95ee\u9898');
    cleanup();
    for (const state of ['lesson-menu', 'lesson-own']) {
      mountFx(state);
      expect(document.querySelectorAll('[data-testid="ls-card"][data-marked="true"]')).toHaveLength(0);
      expect(screen.queryByTestId('fx-card-marked')).toBeNull();
      cleanup();
    }
  });

  it('S-FX-21 renders \u5199\u4e00\u5f20\u5361 in every section head of \u7cbe\u8bfb only', () => {
    mountFx('lesson-menu');
    for (const section of screen.getAllByTestId('ls-sec')) {
      const head = section.firstElementChild as HTMLElement;
      expect(head.dataset.testid).toBe('fx-sec-head');
      const children = [...head.children] as HTMLElement[];
      expect(children.map((el) => el.dataset.testid)).toEqual(['ls-sec-title', 'fx-write']);
      expect(children[0]!.textContent).toBeTruthy();
      expect(children[1]).toHaveTextContent('\u5199\u4e00\u5f20\u5361');
    }
    cleanup();
    mount('lesson-cheat');
    expect(screen.queryByTestId('fx-sec-head')).toBeNull();
    expect(screen.queryByTestId('fx-write')).toBeNull();
    cleanup();
    mount('lesson');
    expect(screen.queryByTestId('fx-sec-head')).toBeNull();
    expect(screen.queryByTestId('fx-write')).toBeNull();
  });

  it('S-FX-22 opens the own card as the last card of its section without tabs or quote', () => {
    mountFx('lesson-own');
    const sections = screen.getAllByTestId('ls-sec');
    const target = sections.find((section) => within(section).getByTestId('ls-sec-title').textContent === '\u9501\u4e0e\u961f\u5217')!;
    const cards = within(target).getAllByTestId('ls-card');
    const own = cards.at(-1)!;
    expect(own).toHaveAttribute('data-open', 'true');
    const head = within(own).getByTestId('ls-card-head');
    expect([...head.querySelectorAll<HTMLElement>('[data-testid="fx-own"], [data-testid="ls-card-diff"], [data-testid="ls-card-mast"]')]
      .map((el) => el.dataset.testid)).toEqual(['fx-own', 'ls-card-mast']);
    expect(within(own).getByTestId('fx-own')).toHaveTextContent('\u81ea\u5df1\u5199\u7684');
    expect(within(own).getByTestId('ls-card-mast')).toHaveTextContent('\u672a\u5b66');
    expect(within(own).queryByTestId('an-tabs')).toBeNull();
    expect(within(own).queryByTestId('ls-srcbtn')).toBeNull();
    expect(within(own).queryByTestId('an-fu')).toBeNull();
    expect(within(own).getByTestId('mg-card-manage')).toBeInTheDocument();
  });

  it('S-FX-23 renders only answer tabs that have content on lesson and review', () => {
    const base: CardView = {
      id: 'c', q: '\u95ee\u9898', one: '\u4e00\u53e5\u8bdd', pts: [], deep: '', followups: [],
      status: 'adopted', paused: false, difficulty: 1, level: 0,
      where: { kind: 'section', n: 1, title: '\u8282' }, quote: { before: '', text: '', after: '', verified: false },
    };
    const cases: [Pick<CardView, 'pts' | 'deep'>, string[]][] = [
      [{ pts: ['\u70b9\u4e00'], deep: '\u6df1\u6316' }, ['\u4e00\u53e5\u8bdd', '\u8981\u70b9', '\u6df1\u6316']],
      [{ pts: [], deep: '\u6df1\u6316' }, ['\u4e00\u53e5\u8bdd', '\u6df1\u6316']],
      [{ pts: ['\u70b9\u4e00'], deep: ' ' }, ['\u4e00\u53e5\u8bdd', '\u8981\u70b9']],
    ];
    for (const [variant, tabs] of cases) {
      const card = { ...base, ...variant };
      render(<AnswerBlock card={card} sourceId="s" />);
      if (tabs.length > 1) {
        expect(screen.getAllByTestId('an-tab').map((el) => el.textContent)).toEqual(tabs);
        expect(screen.getByTestId('an-pane')).toHaveAttribute('role', 'tabpanel');
      } else {
        expect(screen.queryByTestId('an-tabs')).toBeNull();
        expect(screen.getByTestId('an-pane')).not.toHaveAttribute('role');
      }
      cleanup();
      const review: ReviewView = {
        phase: 'answer', index: 1, total: 1, intervals: [600000, 86400000, 259200000, 691200000],
        card: { ...card, sourceId: 's', deck: 'D', section: '\u8282', sourceTitle: '\u8d44\u6599' },
      };
      render(<ReviewScreen view={review} />);
      if (tabs.length > 1) expect(screen.getAllByTestId('an-tab').map((el) => el.textContent)).toEqual(tabs);
      else {
        expect(screen.queryByTestId('an-tabs')).toBeNull();
        expect(screen.getByTestId('an-pane')).not.toHaveAttribute('role');
      }
      cleanup();
    }
  });

  it('S-FX-24 S-FX-25 renders the edit dialog and quote states', () => {
    mountFx('edit-card');
    const dialog = screen.getByTestId('ed-dialog');
    expect(dialog).toHaveAttribute('data-mode', 'edit');
    expect(screen.getByTestId('ed-title')).toHaveTextContent('\u7f16\u8f91\u5361\u7247');
    expect(screen.getByTestId('ed-q-label')).toHaveTextContent('\u9898\u76ee');
    expect(screen.getByTestId('ed-one-label')).toHaveTextContent('\u4e00\u53e5\u8bdd\u7b54\u6848');
    expect(screen.getByTestId('ed-pts-label')).toHaveTextContent('\u8981\u70b9\uff08\u6bcf\u884c\u4e00\u6761\uff09');
    expect(screen.getByTestId('ed-deep-label')).toHaveTextContent('\u6df1\u6316');
    expect(screen.getByTestId('ed-quote-label')).toHaveTextContent('\u539f\u6587\u5f15\u7528');
    expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'ok');
    expect(screen.getByTestId('ed-quote-state')).toHaveTextContent('\u5f15\u7528\u5df2\u6821\u9a8c');
    expect(screen.queryByTestId('fx-where')).toBeNull();
    cleanup();
    mountFx('edit-missing');
    expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'missing');
    expect(screen.getByTestId('ed-quote-state')).toHaveTextContent('\u5f15\u7528\u672a\u901a\u8fc7\uff1a\u539f\u6587\u4e2d\u627e\u4e0d\u5230\u8fd9\u6bb5\u5f15\u7528\uff0c\u4fdd\u5b58\u540e\u8bfe\u7a0b\u9875\u4f1a\u6807\u51fa\u6765');
    expect(screen.getByTestId('ed-save')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('S-FX-26 renders the write dialog and its failure states', () => {
    mountFx('write-card');
    expect(screen.getByTestId('ed-dialog')).toHaveAttribute('data-mode', 'write');
    expect(screen.getByTestId('ed-title')).toHaveTextContent('\u5199\u4e00\u5f20\u5361');
    const body = screen.getByTestId('ed-body');
    expect(body.firstElementChild).toBe(screen.getByTestId('fx-where'));
    expect(screen.getByTestId('fx-where')).toHaveTextContent('\u653e\u8fdb\u300cJava \u5e76\u53d1 AQS \u6e90\u7801\u7b14\u8bb0\u300d\u7684\u300c\u9501\u4e0e\u961f\u5217\u300d\uff0c\u4fdd\u5b58\u540e\u76f4\u63a5\u8fdb\u590d\u4e60');
    expect(screen.getByTestId('ed-q-label')).toHaveTextContent('\u9898\u76ee');
    expect(screen.getByTestId('ed-one-label')).toHaveTextContent('\u4e00\u53e5\u8bdd\u7b54\u6848');
    expect(screen.getByTestId('ed-pts-label')).toHaveTextContent('\u8981\u70b9\uff08\u6bcf\u884c\u4e00\u6761\uff0c\u53ef\u4ee5\u4e0d\u586b\uff09');
    expect(screen.getByTestId('ed-deep-label')).toHaveTextContent('\u6df1\u6316\uff08\u53ef\u4ee5\u4e0d\u586b\uff09');
    expect(screen.queryByTestId('ed-quote')).toBeNull();
    expect(screen.getByTestId('ed-q')).toHaveValue('');
    expect(screen.getByTestId('ed-one')).toHaveValue('');
    expect(screen.getByTestId('ed-save')).toHaveAttribute('aria-disabled', 'true');
    cleanup();
    mountFx('write-failed');
    expect(screen.getByTestId('ed-q')).toHaveValue('\u7ebf\u7a0b\u6c60\u62d2\u7edd\u7b56\u7565\u6709\u54ea\u51e0\u79cd\uff1f\u4ec0\u4e48\u65f6\u5019\u4f1a\u89e6\u53d1\uff1f');
    expect(screen.getByTestId('ed-save')).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('ed-save-state')).toHaveTextContent('\u4fdd\u5b58\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5');
    expect(screen.queryByTestId('ed-keys')).toBeNull();
    cleanup();
    mountFx('write-gone');
    expect(screen.getByTestId('ed-save-state')).toHaveTextContent('\u4fdd\u5b58\u5931\u8d25\uff1a\u8fd9\u4e00\u8282\u5df2\u7ecf\u4e0d\u5728\u4e86\u3002\u5173\u6389\u540e\u5230\u522b\u7684\u8282\u5199\uff0c\u5185\u5bb9\u8fd8\u5728');
    expect(screen.getAllByTestId('ls-sec-title').map((el) => el.textContent)).not.toContain('\u9501\u4e0e\u961f\u5217');
  });

  it('S-FX-27 renders exactly one h1 on the waiting page', () => {
    for (const state of ['fix-list', 'fix-said', 'fix-delete', 'fix-edge', 'fix-cleared', 'fix-empty', 'edit-card', 'edit-missing']) {
      mountFx(state);
      const headings = [...document.querySelectorAll('h1')];
      expect(headings).toHaveLength(1);
      expect(['fx-title', 'fx-clear-title']).toContain(headings[0]!.dataset.testid);
      cleanup();
    }
  });

  it('S-FX-30 adds no svg/img inside fx elements and no undocumented fx hook', () => {
    const fxIds = new Set([
      'FX-FOOT', 'FX-MARK', 'FX-STEP', 'FX-STEP-TEXT', 'FX-STEP-LAST', 'FX-UNDO', 'FX-UNDO-KBD',
      'FX-LIST', 'FX-TITLE', 'FX-HINT', 'FX-SAID', 'FX-ROW', 'FX-ROW-Q', 'FX-ROW-A', 'FX-ROW-SRC',
      'FX-ROW-ACTS', 'FX-ROW-EDIT', 'FX-ROW-BACK', 'FX-ROW-PAUSE', 'FX-ROW-DELETE', 'FX-ROW-ERR',
      'FX-MORE', 'FX-MORE-ERR', 'FX-CLEAR', 'FX-CLEAR-TITLE', 'FX-CLEAR-BODY', 'FX-CLEAR-GO', 'FX-CLEAR-HOME',
      'FX-NOTICE', 'FX-NOTICE-TEXT', 'FX-NOTICE-HINT', 'FX-NOTICE-GO', 'FX-SEC-HEAD', 'FX-WRITE',
      'FX-CARD-MARKED', 'FX-OWN', 'FX-MENU-EDIT', 'FX-MENU-BACK', 'FX-WHERE', 'FX-SOURCE-OWN',
    ]);
    for (const state of [
      'review-question', 'review-answer', 'review-rated', 'review-undone', 'review-marked', 'review-refused',
      'review-undo-failed', 'review-mark-failed', 'review-own', 'done-marked', 'done-cleared', 'done-plain',
      'done-more', 'done-more-failed', 'done-empty', 'done-all-marked', 'done-next', 'fix-list', 'fix-said',
      'fix-delete', 'fix-edge', 'fix-cleared', 'fix-empty', 'today-marked', 'today-clear', 'lesson-menu',
      'lesson-marked', 'lesson-own', 'edit-card', 'edit-missing', 'write-card', 'write-failed', 'write-gone',
      'source-delete',
    ]) {
      mountFx(state);
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid^="fx-"]')) {
        expect(fxIds.has(el.dataset.testid!.toUpperCase())).toBe(true);
        expect(el.querySelector('svg, img')).toBeNull();
      }
      cleanup();
    }
  });

  it('S-FX-32 shows FX-SOURCE-OWN after the warning on the delete-source dialog only when own cards exist', () => {
    mountFx('source-delete');
    const body = screen.getByTestId('mg-source-confirm-body');
    expect(childrenIds(body)).toEqual([
      'mg-source-confirm-target', 'mg-source-confirm-warn', 'fx-source-own',
    ]);
    expect(screen.getByTestId('mg-source-confirm-target')).toHaveTextContent('Java \u5e76\u53d1 AQS \u6e90\u7801\u7b14\u8bb0');
    expect(screen.getByTestId('mg-source-confirm-warn')).toHaveTextContent('\u6765\u6e90\u3001\u5b83\u7684 13 \u5f20\u5361\u7247\u4e0e\u5168\u90e8\u590d\u4e60\u8bb0\u5f55\u5c06\u6c38\u4e45\u5220\u9664\uff1b\u4e0d\u53ef\u64a4\u9500\u3002');
    expect(screen.getByTestId('fx-source-own')).toHaveTextContent('\u5176\u4e2d 1 \u5f20\u662f\u4f60\u81ea\u5df1\u5199\u7684\uff0c\u91cd\u65b0\u5bfc\u5165\u4e5f\u627e\u4e0d\u56de\u6765\u3002');
    cleanup();
    mount('library-delete-source');
    expect(screen.queryByTestId('fx-source-own')).toBeNull();
  });
});

function rowCardsWithoutQuestion(order: string[]): { one: string[]; src: string[] } {
  const raw = rawCards as {
    cards: Record<string, { one: string; src: string; own?: boolean; sec: string; where: string }>;
  };
  return {
    one: order.map((id) => raw.cards[id]!.one),
    src: order.map((id) => {
      const card = raw.cards[id]!;
      return card.own
        ? `\u81ea\u5df1\u5199\u7684 · ${card.src}\u300c${card.sec}\u300d`
        : `\u51fa\u5904\uff1a${card.src} · ${card.where}`;
    }),
  };
}

function childrenIds(parent: Element): (string | undefined)[] {
  return [...parent.children].map((el) => (el as HTMLElement).dataset.testid);
}
