import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { t } from '@/copy/zh-CN';
import { monthDay } from '@/lib/format/date';
import { fixtureView } from '@/lib/view/fixture';
import { LessonScreen } from './LessonScreen';

function mount(state: string) {
  const { lesson, lessonOpen, shell } = fixtureView('lesson-' + state);
  render(<Shell view={shell}><LessonScreen view={lesson!} initialOpen={lessonOpen} /></Shell>);
  expect(screen.getByRole('link', { current: 'page', name: t('nav.library') })).toHaveAttribute('data-target', 'library');
  return lesson!;
}
const by = screen.getByTestId;
const all = screen.getAllByTestId;
it('S-01 S-18 B-15 B-16 renders the read header, anchors, mastery and closed cards', () => {
  const view = mount('read');
  expect(by('ls-crumb').textContent).toBe(t('lesson.crumb', { deck: 'Redis' }));
  expect(by('ls-src').textContent).toBe(t('lesson.source', { origin: 'blog.example.dev/redis-interview-30', type: t('material.qa'), date: monthDay('2026-12-01') }));
  expect(by('ls-view-read')).toHaveAttribute('aria-pressed','true');
  const path = '/lesson/' + encodeURIComponent(view.sourceId);
  expect(by('ls-view-read')).toHaveAttribute('href', path);
  expect(by('ls-view-cheat')).toHaveAttribute('href', path + '?view=cheat');
  expect(all('ls-toc-item').map(el => el.textContent)).toEqual(view.sections.map((s,i) => s.title + [6,7,5,6,6][i]));
  expect(all('ls-toc-item').map(el => el.getAttribute('href'))).toEqual(all('ls-sec').map(el => '#' + el.id));
  expect(by('ls-sum-title')).toHaveTextContent(t('lesson.summary.title'));
  expect(all('ls-sum-item').map(el => el.textContent)).toEqual(view.summary);
  expect(all('ls-mast-item').map(el => el.textContent)).toEqual([t('lesson.mastery.mastered',{count:12}),t('lesson.mastery.learning',{count:8}),t('lesson.mastery.new',{count:10})]);
  expect(by('ls-mast-total')).toHaveTextContent(t('lesson.mastery.total',{count:30}));
  expect(all('ls-card').map(el => el.dataset.open)).toEqual(Array(5).fill('false'));
  expect(all('ls-card-diff')[2].textContent).toBe('●●○');
  expect(screen.queryByTestId('ls-card-body')).toBeNull();
});
for (const direct of [true,false]) {
  it.each(['open','deep','source'])('S-19 S-20 S-21 B-14 B-17 renders %s ' + (direct ? 'from initialOpen' : 'by interaction'), async state => {
    const user = userEvent.setup();
    const view = mount(direct ? state : 'read');
    const card = view.sections[0].cards[0];
    const tab = state === 'open' ? 'one' : state === 'deep' ? 'deep' : 'pts';
    if (!direct) {
      await user.click(all('ls-card-head')[0]);
      await user.click(screen.getByRole('tab', { name: t(`answer.tab.${tab}`) }));
      if (state === 'source') await user.click(by('ls-srcbtn'));
    }
    expect(all('ls-card').map(el => el.dataset.open)).toEqual(['true','false','false','false','false']);
    expect(screen.getByRole('tab',{ selected: true })).toHaveAttribute('data-tab',tab);
    expect(by('an-pane')).toHaveAttribute('data-pane',tab);
    expect(by('an-fu-label')).toHaveTextContent(t('answer.followups'));
    expect(all('an-fu-chip').map(el => el.textContent)).toEqual(card.followups);
    expect(all('an-fu-chip')).toHaveLength(3);
    const where = t('source.where.section',{n:1,title:card.where.kind === 'section' ? card.where.title : ''});
    if (state === 'open') expect(by('an-pane').textContent).toBe(card.one);
    if (state === 'deep') {
      const snippets = [...card.deep.matchAll(/\x60([^\x60]+)\x60/g)].map(match => match[1]);
      expect(snippets.length).toBeGreaterThan(0);
      expect([...by('an-pane').querySelectorAll('code')].map(el => el.textContent)).toEqual(snippets);
    }
    expect(by('ls-srcbtn')).toHaveAttribute('data-open',String(state === 'source'));
    if (state === 'source') {
      expect(within(by('an-pane')).getAllByRole('listitem').map(el => el.textContent)).toEqual(card.pts);
      expect(by('ls-srcbtn')).toHaveTextContent(t('lesson.source.close'));
      expect(by('ls-orig-meta')).toHaveTextContent(t('lesson.orig.meta',{where}));
      expect(by('ls-orig-mark').textContent).toBe(card.quote.text);
      expect(by('ls-orig-link')).toHaveTextContent(t('lesson.orig.web'));
      expect(by('ls-orig-link').getAttribute('href')).toContain('#:~:text=');
      expect(by('ls-orig-link')).toHaveAttribute('target','_blank');
      expect(by('ls-orig-link')).toHaveAttribute('rel','noopener noreferrer');
    } else {
      expect(by('ls-srcbtn')).toHaveTextContent(t('lesson.source.open',{where}));
      expect(screen.queryByTestId('ls-orig')).toBeNull();
    }
  });
}
it('B-14 keeps tab and quote state independently across keyboard collapses', async () => {
  const user = userEvent.setup();
  mount('read');
  const [first, second] = all('ls-card-head');
  first.focus();
  await user.keyboard('{Enter}');
  const active = screen.getByRole('tab', { selected: true });
  active.focus();
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByRole('tab',{ selected: true })).toHaveAttribute('data-tab','deep');
  await user.keyboard('{ArrowRight}');
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab',{ selected: true })).toHaveAttribute('data-tab','pts');
  await user.click(by('ls-srcbtn'));
  expect(by('an-pane')).toHaveAttribute('data-pane','pts');
  await user.click(second);
  const cards = all('ls-card');
  expect(within(cards[1]).getByTestId('an-pane')).toHaveAttribute('data-pane','one');
  first.focus();
  await user.keyboard('[Space]');
  expect(first).toHaveAttribute('aria-expanded','false');
  expect(within(cards[0]).queryByRole('tabpanel')).toBeNull();
  expect(second).toHaveAttribute('aria-expanded','true');
  await user.keyboard('[Space]');
  expect(within(cards[0]).getByRole('tabpanel')).toHaveAttribute('data-pane','pts');
  expect(within(cards[0]).getByTestId('ls-orig')).toBeVisible();
});
it('S-22 B-16 lists every card in order in the cheat view', () => {
  const view = mount('cheat');
  expect(by('ls-view-cheat')).toHaveAttribute('aria-pressed','true');
  const cards = view.sections.flatMap(s => s.cards);
  expect(all('ls-cheat-row')).toHaveLength(5);
  expect(all('ls-cheat-q').map(el => el.textContent)).toEqual(cards.map(c => c.q));
  expect(all('ls-cheat-a').map(el => el.textContent)).toEqual(cards.map(c => c.one));
  expect(by('ls-cheat-note')).toHaveTextContent(t('lesson.cheat.note'));
  expect(by('ls-toc')).toBeVisible();
  for (const id of ['ls-sum','ls-mast','ls-sec']) expect(screen.queryByTestId(id)).toBeNull();
});

it('B-17 renders unverified and text source quotes and a PDF page link', async () => {
  const { lesson, lessonOpen } = fixtureView('lesson-source');
  const user = userEvent.setup();
  const sample = lesson!;
  const card = sample.sections[0].cards[0];
  const unverified = { ...card, quote: { ...card.quote, verified: false }, followups: [] };
  const section = { ...sample.sections[0], cards: [unverified, { ...card, id: 'second' }] };
  const sections = [section, { ...sample.sections[1], cards: [] }];
  const { rerender } = render(<LessonScreen view={{ ...sample, sections }} initialOpen={lessonOpen} />);
  expect(all('ls-sec')).toHaveLength(1);
  expect(all('ls-card')).toHaveLength(2);
  expect(by('ls-orig-text').textContent).toBe(card.quote.text);
  expect(screen.queryByTestId('ls-orig-mark')).toBeNull();
  expect(screen.queryByTestId('an-fu')).toBeNull();
  expect(by('ls-orig-link')).toHaveAttribute('href',sample.url);
  rerender(<LessonScreen view={{ ...sample, kind: 'text', sections }} initialOpen={lessonOpen} />);
  expect(screen.queryByTestId('ls-orig-link')).toBeNull();
  const pdfCard = { ...card, where: { kind: 'page' as const, page: 7 }, pdfPageLocation: { kind: 'known' as const, page: 7 } };
  rerender(<LessonScreen view={{ ...sample, sourceId: 'pdf-id', kind: 'pdf', sections: [{ ...section, cards: [pdfCard] }] }} initialOpen={lessonOpen} />);
  expect(by('ls-orig-link').tagName).toBe('BUTTON');
  expect(by('ls-orig-link')).toHaveTextContent(t('lesson.orig.pdf', { page: 7 }));
  expect(by('ls-orig-link')).not.toHaveAttribute('href');
  expect(by('ls-orig-link')).not.toHaveAttribute('target');
  expect(by('ls-orig-link')).not.toHaveAttribute('rel');
  await user.click(by('ls-srcbtn'));
  expect(screen.queryByTestId('ls-orig')).toBeNull();
});

it('S-ED-04 renders the edited pending card with an unverified plain source quote', () => {
  const view = mount('edited');
  const card = view.sections[2]!.cards[0]!;
  expect(card.id).toBe('rdb-aof');
  const row = screen.getAllByTestId('ls-card').find((element) => element.dataset.card === 'rdb-aof')!;
  expect(row).toHaveAttribute('data-card', 'rdb-aof');
  expect(row).toHaveAttribute('data-open', 'true');
  expect(screen.getByRole('tab', { selected: true })).toHaveAttribute('data-tab', 'pts');
  expect(within(screen.getByTestId('an-pane')).getAllByRole('listitem').map((item) => item.textContent)).toEqual(card.pts);
  expect(screen.getByTestId('ls-orig-text').textContent).toBe(card.quote.text);
  expect(screen.queryByTestId('ls-orig-mark')).toBeNull();
  const where = card.where.kind === 'section' ? t('source.where.section', { n: String(card.where.n), title: card.where.title }) : t('source.where.page', { page: String(card.where.page) });
  expect(screen.getByTestId('ls-orig-meta')).toHaveTextContent(t('lesson.orig.meta.unverified', { where }));
  const link = screen.getByTestId('ls-orig-link');
  expect(link.getAttribute('href')).toBe(view.url);
  expect(link.getAttribute('href')).not.toContain('#:~:text=');
  expect(link).toHaveTextContent(view.url!);
  expect(within(row).getByTestId('ls-card-mast')).toHaveTextContent(t('mastery.0'));
});
