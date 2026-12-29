import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Shell } from '@/components/shell/Shell';
import { t } from '@/copy/zh-CN';
import { fixtureView } from '@/lib/view/fixture';
import p1 from '@/lib/view/fixture/draft-edit.json';
import type { DraftEditValues, ImportView, ShellView } from '@/lib/view/types';
import { ImportScreen, type ImportScreenProps } from './ImportScreen';

type Callbacks = Omit<ImportScreenProps, 'view'>;
const by = (id: string) => screen.getByTestId('im-' + id);
const absent = (id: string) => expect(screen.queryByTestId('im-' + id)).toBeNull();

function insideShell(view: ImportView, shell: ShellView, callbacks: Callbacks = {}) {
  return <Shell view={shell}><ImportScreen view={view} {...callbacks} /></Shell>;
}
function mount(state: string, callbacks: Callbacks = {}) {
  const fixture = fixtureView('import-' + state);
  return { ...render(insideShell(fixture.import!, fixture.shell, callbacks)), view: fixture.import!, shell: fixture.shell };
}

it.each(['link', 'pdf', 'text', 'running', 'review', 'error'])('S-01 marks Import current in %s', state => {
  mount(state);
  expect(within(screen.getByTestId('sh-side')).getByRole('link', { current: 'page' })).toHaveAttribute('data-target', 'import');
});

it('S-10 renders the link form, options and initial log', () => {
  const { view } = mount('link');
  expect(by('title')).toHaveTextContent(t('import.title'));
  const modes = within(by('mode')).getAllByRole('button');
  expect(modes.map(el => el.dataset.mode)).toEqual(['link', 'pdf', 'text']);
  expect(modes.map(el => el.textContent)).toEqual([t('import.mode.link'), t('import.mode.pdf'), t('import.mode.text')]);
  expect(modes.map(el => el.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  expect(by('src-label')).toHaveTextContent(t('import.link.label'));
  expect(by('url')).toHaveValue(view.input.url);
  expect(by('url')).not.toHaveAttribute('placeholder');
  const options = within(by('opts')).getAllByRole('combobox') as HTMLSelectElement[];
  expect(options.map(el => el.labels?.[0].firstElementChild?.textContent)).toEqual([t('import.opt.deck'), t('import.opt.kind'), t('import.opt.size')]);
  expect(options.map(el => el.selectedOptions[0].textContent)).toEqual(['Redis', t('import.kind.auto'), t('import.size.standard')]);
  expect(Array.from(options[0].options, o => o.textContent)).toEqual([t('import.deck.auto'), ...view.options.decks.map(d => d.name)]);
  expect(Array.from(options[1].options, o => o.textContent)).toEqual([t('import.kind.auto'), t('material.qa'), t('material.article')]);
  expect(Array.from(options[2].options, o => o.textContent)).toEqual([t('import.size.small'), t('import.size.standard'), t('import.size.large')]);
  expect(by('run')).toHaveTextContent(t('import.run'));
  expect(by('run')).not.toHaveAttribute('data-busy');
  expect(by('log')).toHaveAttribute('data-phase', 'link');
  expect([...by('log').children]).toEqual([by('log-ph')]);
  expect(by('log-ph')).toHaveTextContent(t('import.log.placeholder'));
  for (const id of ['drafts', 'err', 'pdf', 'text']) absent(id);
});

it('S-11 renders the PDF drop zone and file picker', () => {
  mount('pdf');
  expect(by('mode-pdf')).toHaveAttribute('aria-pressed', 'true');
  expect(by('pdf-title')).toHaveTextContent(t('import.pdf.title'));
  expect(by('pdf-hint')).toHaveTextContent(t('import.pdf.hint'));
  expect(by('log')).toHaveAttribute('data-phase', 'pdf');
  for (const id of ['src-label', 'url', 'text']) absent(id);
});
it('S-12 renders the empty text area with its label and placeholder', () => {
  mount('text');
  expect(by('mode-text')).toHaveAttribute('aria-pressed', 'true');
  expect(by('src-label')).toHaveTextContent(t('import.text.label'));
  expect(by('text')).toHaveAttribute('placeholder', t('import.text.placeholder'));
  expect(by('log')).toHaveAttribute('data-phase', 'text');
  for (const id of ['url', 'pdf']) absent(id);
});
it('S-13 shows only steps reached by an active run', () => {
  mount('running');
  expect(by('run')).toHaveTextContent(t('import.run.busy'));
  expect(by('run')).toHaveAttribute('data-busy', 'true');
  expect(by('run')).toHaveAttribute('aria-disabled', 'true');
  expect(by('log')).toHaveAttribute('data-phase', 'running');
  const lines = screen.getAllByTestId('im-log-line');
  expect(lines.map(el => el.dataset.status)).toEqual(['ok', 'ok', 'ok', 'run']);
  expect(screen.getAllByTestId('im-log-key').map(el => el.textContent)).toEqual([t('import.step.fetch'), t('import.step.extract'), t('import.step.classify'), t('import.step.distill')]);
  expect(within(lines[3]).getByTestId('im-log-detail')).toHaveTextContent(t('import.log.distill.running', { chunk: 5, chunks: 9, count: 18 }));
  expect(within(lines[3]).queryByTestId('im-log-time')).toBeNull();
  for (const id of ['log-ph', 'log-sum', 'drafts', 'err']) absent(id);
});
it('S-14 shows the finished log and verified draft selection', () => {
  mount('review');
  expect(by('run')).toHaveTextContent(t('import.run.again'));
  expect(by('log')).toHaveAttribute('data-phase', 'review');
  expect(screen.getAllByTestId('im-log-line').map(el => el.dataset.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'warn', 'ok']);
  expect(screen.getAllByTestId('im-log-key').map(el => el.textContent)).toEqual([t('import.step.fetch'), t('import.step.extract'), t('import.step.classify'), t('import.step.distill'), t('import.step.verify'), t('import.step.lesson')]);
  expect(by('log-sum')).toHaveTextContent(t('import.log.done', { seconds: '46.8', cost: '0.31' }));
  expect(by('dr-title')).toHaveTextContent(t('import.drafts.title', { count: 34 }));
  expect(by('dr-hint')).toHaveTextContent(t('import.drafts.hint'));
  const rows = screen.getAllByTestId('im-dr-row');
  expect(rows.map(el => el.dataset.verified)).toEqual(['false', 'true', 'true', 'true']);
  rows.forEach((el, i) => {
    const row = within(el);
    expect(row.getByRole('checkbox')).toHaveAttribute('aria-checked', String(i > 0));
    expect(row.getByRole('checkbox')).toHaveAttribute('data-checked', String(i > 0));
    expect(row.getByTestId('im-dr-quote').textContent?.startsWith(t(i ? 'import.drafts.quote' : 'import.drafts.quote.missing'))).toBe(true);
    expect(row.getByTestId('im-dr-edit')).toHaveTextContent(t('import.drafts.edit'));
  });
  expect(by('dr-adopt')).toHaveAttribute('data-count', '33');
  expect(by('dr-adopt')).toHaveTextContent(t('import.drafts.adopt', { count: 33 }));
  expect(by('dr-open')).toHaveTextContent(t('import.drafts.open'));
  absent('err');
});
it('S-15 renders a stopped run, the link failure recovery and the browser action', () => {
  mount('error');
  expect(by('log')).toHaveAttribute('data-phase', 'error');
  expect(by('log-line')).toHaveAttribute('data-status', 'err');
  expect(by('log-key')).toHaveTextContent(t('import.step.fetch'));
  expect(by('log-detail-text')).toHaveTextContent(t('import.log.err.login', { status: 403 }));
  const action = by('log-browser-action');
  expect(action.tagName).toBe('BUTTON');
  expect(action).toHaveAttribute('type', 'button');
  expect(action).toHaveTextContent(t('import.log.browser.action'));
  expect(by('log-detail')).toContainElement(action);
  expect(by('log-time')).toHaveTextContent('1.4s');
  expect(by('log-sum')).toHaveTextContent(t('import.log.stopped'));
  expect(by('err-text')).toHaveTextContent(t('import.error.login'));
  expect(by('err-switch')).toHaveTextContent(t('import.error.switch'));
  expect(by('run')).toHaveTextContent(t('import.run.again'));
  absent('drafts');
  absent('log-browser-failed');
});

it.each(['link', 'pdf', 'text', 'running', 'review'])('P106-03 omits the browser action in %s', state => {
  mount(state);
  absent('log-browser-action');
});

it('P106-03 renders the browser running detail and the failed browser note without offering another action', () => {
  const { view, shell, rerender } = mount('error');
  rerender(insideShell({
    ...view, phase: 'running', browserAction: undefined, error: undefined, summary: undefined,
    log: [{ step: 'fetch', status: 'run', detail: t('import.log.browser.running') }],
  }, shell));
  expect(by('log')).toHaveAttribute('data-phase', 'running');
  expect(by('log-detail-text')).toHaveTextContent(t('import.log.browser.running'));
  absent('log-browser-action');
  absent('log-browser-failed');

  const failed: ImportView = {
    ...view,
    browserAction: undefined,
    log: view.log.map((line, index) => index === view.log.length - 1 ? { ...line, browserFailed: true } : line),
  };
  rerender(insideShell(failed, shell));
  expect(by('log-detail-text')).toHaveTextContent(t('import.log.err.login', { status: 403 }));
  expect(by('log-browser-failed')).toHaveTextContent(t('import.log.browser.failed'));
  expect(by('log-line')).toHaveAttribute('data-status', 'err');
  absent('log-browser-action');
  expect(by('err-switch')).toBeInTheDocument();
});

it('P106-03 invalidates the browser action when the link or mode changes', async () => {
  const user = userEvent.setup();
  const onBrowserRetry = vi.fn(async () => {});
  mount('error', { onBrowserRetry });
  expect(by('log-browser-action')).toBeInTheDocument();
  const original = (by('url') as HTMLInputElement).value;
  await user.clear(by('url'));
  await user.type(by('url'), 'https://example.org/another-link');
  absent('log-browser-action');
  expect(onBrowserRetry).not.toHaveBeenCalled();
  await user.click(by('mode-text'));
  absent('log-browser-action');
  await user.click(by('mode-link'));
  expect(by('url')).toHaveValue('https://example.org/another-link');
  absent('log-browser-action');
  await user.clear(by('url'));
  await user.type(by('url'), original);
  expect(by('log-browser-action')).toBeInTheDocument();
});

it('P106-03 triggers the browser action by click, Enter and Space once while the request is pending', async () => {
  const user = userEvent.setup();
  const request = Promise.withResolvers<void>();
  const onBrowserRetry = vi.fn(() => request.promise);
  mount('error', { onBrowserRetry });
  const action = by('log-browser-action');
  action.focus();
  expect(action).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onBrowserRetry).toHaveBeenCalledTimes(1);
  await user.click(action);
  await user.keyboard(' ');
  expect(onBrowserRetry).toHaveBeenCalledTimes(1);
  await act(async () => request.resolve());
  await user.keyboard(' ');
  expect(onBrowserRetry).toHaveBeenCalledTimes(2);
});

it('B-04 keeps input and all option values when changing mode', async () => {
  const user = userEvent.setup();
  mount('link');
  await user.clear(by('url'));
  await user.type(by('url'), 'https://example.org/path');
  await user.selectOptions(by('opt-deck-value'), 'auto');
  await user.selectOptions(by('opt-kind-value'), 'qa');
  await user.selectOptions(by('opt-size-value'), 'large');
  await user.click(by('mode-text'));
  await user.type(by('text'), 'saved');
  await user.click(by('mode-link'));
  expect(by('url')).toHaveValue('https://example.org/path');
  await user.click(by('mode-text'));
  expect(by('text')).toHaveValue('saved');
  expect(by('opt-deck-value')).toHaveValue('auto');
  expect(by('opt-kind-value')).toHaveValue('qa');
  expect(by('opt-size-value')).toHaveValue('large');
});

it('B-05 ignores invalid inputs and starts with the chosen PDF or pasted text', async () => {
  const user = userEvent.setup();
  const onStart = vi.fn().mockResolvedValue(undefined);
  const { container } = mount('link', { onStart });
  await user.clear(by('url'));
  await user.type(by('url'), '/relative');
  await user.click(by('run'));
  expect(by('run')).toHaveAttribute('aria-disabled', 'true');
  await user.click(by('mode-pdf'));
  const file = new File(['pdf'], 'test.pdf', { type: 'application/pdf' });
  fireEvent.drop(by('pdf'), { dataTransfer: { files: [new File([], 'wrong.txt', { type: 'text/plain' })] } });
  await user.click(by('run'));
  expect(by('run')).toHaveAttribute('aria-disabled', 'true');
  expect(onStart).not.toHaveBeenCalled();
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!;
  await user.upload(picker, file);
  expect(by('pdf-title')).toHaveTextContent('test.pdf');
  expect(by('pdf-hint')).toHaveTextContent(t('import.pdf.hint'));
  const dropped = new File([], 'drop.pdf', { type: 'application/pdf' });
  fireEvent.drop(by('pdf'), { dataTransfer: { files: [dropped] } });
  expect(by('pdf-title')).toHaveTextContent('drop.pdf');
  await user.click(by('run'));
  expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ mode: 'pdf', file: dropped }), { deck: 'Redis', kind: 'auto', size: 'standard' });
  await user.click(by('mode-text'));
  fireEvent.change(by('text'), { target: { value: 'a '.repeat(199) } });
  await user.click(by('run'));
  expect(onStart).toHaveBeenCalledTimes(1);
  fireEvent.change(by('text'), { target: { value: 'a '.repeat(200) } });
  await user.click(by('run'));
  expect(onStart).toHaveBeenCalledTimes(2);
});
it('B-05 shows Retry only for the PDF still held from the last run', async () => {
  const user = userEvent.setup();
  const onStart = vi.fn().mockResolvedValue(undefined);
  const { view, shell, rerender, container } = mount('pdf', { onStart });
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!;
  const original = new File(['one'], 'notes.pdf', { type: 'application/pdf' });
  await user.upload(picker, original);
  await user.click(by('run'));
  rerender(insideShell({ ...view, sourceId: 'pdf-1', phase: 'review', input: { ...view.input, fileName: original.name } }, shell, { onStart }));
  expect(by('run')).toHaveTextContent(t('import.run.again'));
  await user.upload(picker, new File(['two'], original.name, { type: 'application/pdf' }));
  expect(by('run')).toHaveTextContent(t('import.run'));
});

it.each([
  ['edit-open', 'ok', p1.edit.draft.q],
  ['edit-editing', 'changed', p1.edit.edited.q],
  ['edit-invalid', 'missing', p1.edit.edited.q],
])('S-ED-01 renders the %s dialog from the fixture', (state, quoteState, q) => {
  mount(state);
  expect(screen.getByTestId('ed-dialog')).toBeInTheDocument();
  expect(screen.getByTestId('ed-title')).toHaveTextContent(t('import.drafts.edit.title'));
  expect(screen.getByTestId('ed-q')).toHaveValue(q);
  const labels = ['ed-q-label', 'ed-one-label', 'ed-pts-label', 'ed-deep-label', 'ed-quote-label']
    .map((id) => screen.getByTestId(id).textContent);
  expect(labels).toEqual([
    t('import.drafts.edit.q'), t('import.drafts.edit.one'), t('import.drafts.edit.pts'),
    t('import.drafts.edit.deep'), t('import.drafts.edit.quote'),
  ]);
  expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', quoteState);
  expect(screen.getByTestId('ed-save')).not.toHaveAttribute('aria-disabled');
  expect(screen.getByTestId('ed-cancel')).toHaveTextContent(t('import.drafts.edit.cancel'));
  expect(screen.getByTestId('ed-save')).toHaveTextContent(t('import.drafts.edit.save'));
});

it('S-ED-03 renders the edited review row first and decreases adopt count', () => {
  mount('review-edited');
  expect(by('dr-title')).toHaveTextContent(t('import.drafts.title', { count: 34 }));
  const rows = screen.getAllByTestId('im-dr-row');
  expect(rows).toHaveLength(4);
  expect(rows[0]).toHaveAttribute('data-verified', 'false');
  expect(within(rows[0]).getByTestId('im-dr-q')).toHaveTextContent(p1.edit.edited.q);
  expect(within(rows[0]).getByTestId('im-dr-quote')).toHaveTextContent(t('import.drafts.quote.missing'));
  expect(rows[1]).toHaveAttribute('data-verified', 'false');
  expect(by('dr-adopt')).toHaveTextContent(t('import.drafts.adopt', { count: 32 }));
  expect(by('dr-adopt')).toHaveAttribute('data-count', '32');
  for (const row of rows) expect(within(row).getByTestId('im-dr-edit')).toHaveTextContent(t('import.drafts.edit'));
});

it('B-08 toggles by click and Space, keeps selection across updates and resets it for another source', async () => {
  const user = userEvent.setup();
  const { view, shell, rerender } = mount('review');
  const boxes = screen.getAllByRole('checkbox');
  await user.click(boxes[0]);
  expect(boxes[0]).toHaveAttribute('data-checked', 'true');
  expect(by('dr-adopt')).toHaveTextContent(t('import.drafts.adopt', { count: 34 }));
  await user.keyboard('[Space]');
  expect(boxes[0]).toHaveAttribute('aria-checked', 'false');
  for (const box of boxes.slice(1)) await user.click(box);
  const small = { ...view, drafts: { total: 4, rows: [...view.drafts!.rows] } };
  rerender(insideShell(small, shell));
  expect(by('dr-adopt')).toHaveAttribute('data-count', '0');
  expect(by('dr-adopt')).toHaveAttribute('aria-disabled', 'true');
  rerender(insideShell({ ...small, sourceId: 'another' }, shell));
  expect(by('dr-adopt')).toHaveAttribute('data-count', '3');
});
it('B-ED-01/B-ED-02 opens the edit dialog and closes without saving', async () => {
  const user = userEvent.setup();
  const save = vi.fn(async (cardId: string, values: { q: string; one: string; ptsText: string; deep: string; quote: string }) => ({
    id: cardId, q: values.q, a: values.one, one: values.one,
    pts: values.ptsText.split('\n').map(line => line.trim()).filter(Boolean),
    deep: values.deep, quote: values.quote, verified: true,
  }));
  const saved = vi.fn();
  mount('review', { onValidateQuote: vi.fn(async () => true), onSaveDraft: save, onDraftSaved: saved });
  const edit = screen.getAllByTestId('im-dr-edit')[0]!;
  expect(edit).not.toHaveAttribute('aria-disabled');
  await user.click(edit);
  expect(screen.getByTestId('ed-dialog')).toHaveAttribute('role', 'dialog');
  expect(screen.getByTestId('ed-dialog')).toHaveAttribute('aria-modal', 'true');
  expect(screen.getByTestId('ed-title')).toHaveTextContent(t('import.drafts.edit.title'));
  expect(screen.getByTestId('ed-keys')).toBeInTheDocument();
  expect(screen.getByTestId('ed-q')).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByTestId('ed-dialog')).toBeNull();
  expect(edit).toHaveFocus();
  expect(save).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();

  await user.click(edit);
  fireEvent.click(screen.getByTestId('ed-modal'));
  expect(screen.getByTestId('ed-dialog')).toBeInTheDocument();
  await user.click(screen.getByTestId('ed-cancel'));
  expect(screen.queryByTestId('ed-dialog')).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it('B-ED-03/B-ED-04 saves edited fields and rechecks the quote', async () => {
  const user = userEvent.setup();
  const save = vi.fn(async (cardId: string, values: { q: string; one: string; ptsText: string; deep: string; quote: string }) => ({
    id: cardId, q: values.q, a: values.one, one: values.one,
    pts: values.ptsText.split('\n').map(line => line.trim()).filter(Boolean),
    deep: values.deep, quote: values.quote, verified: false,
  }));
  const saved = vi.fn();
  mount('edit-open', { onValidateQuote: vi.fn(async () => false), onSaveDraft: save, onDraftSaved: saved });
  expect(screen.getByTestId('ed-q')).toHaveValue(p1.edit.draft.q);
  expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'ok');
  await user.clear(screen.getByTestId('ed-quote'));
  await user.type(screen.getByTestId('ed-quote'), 'not-in-source');
  expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'changed');
  await user.tab();
  expect(screen.getByTestId('ed-quote-state')).toHaveAttribute('data-state', 'missing');
  await user.click(screen.getByTestId('ed-save'));
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0]![1]).toMatchObject({ quote: 'not-in-source' });
  expect(saved).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('ed-dialog')).toBeNull();
});

it('B-ED-05 disables save for empty required fields and respects maxlength', async () => {
  const user = userEvent.setup();
  const save = vi.fn();
  mount('edit-open', { onValidateQuote: vi.fn(async () => true), onSaveDraft: save });
  const q = screen.getByTestId('ed-q');
  // The limit counts Unicode code points (P1-01 §5.1); the native maxlength counts UTF-16
  // units (at most two per code point), so its ceiling is twice the limit and the dialog
  // caps the value by code points on change (R1-04).
  expect(q).toHaveAttribute('maxlength', '400');
  expect(screen.getByTestId('ed-one')).toHaveAttribute('maxlength', '1000');
  expect(screen.getByTestId('ed-pts')).toHaveAttribute('maxlength', '2000');
  expect(screen.getByTestId('ed-deep')).toHaveAttribute('maxlength', '2000');
  expect(screen.getByTestId('ed-quote')).toHaveAttribute('maxlength', '600');
  await user.clear(q);
  expect(screen.getByTestId('ed-save')).toHaveAttribute('aria-disabled', 'true');
  await user.click(screen.getByTestId('ed-save'));
  await user.keyboard('{Meta>}{Enter}{/Meta}');
  expect(save).not.toHaveBeenCalled();
  await user.type(q, p1.edit.edited.q);
  expect(screen.getByTestId('ed-save')).not.toHaveAttribute('aria-disabled');
});

it('B-ED-03 saves with Meta+Enter from a valid edit dialog', async () => {
  const user = userEvent.setup();
  const save = vi.fn(async (cardId: string, values: DraftEditValues) => ({
    id: cardId, q: values.q, a: values.one, quote: values.quote, verified: true,
  }));
  mount('edit-open', { onValidateQuote: vi.fn(async () => true), onSaveDraft: save });
  expect(screen.getByTestId('ed-dialog')).toBeInTheDocument();
  expect(screen.getByTestId('ed-q')).toHaveFocus();
  await user.keyboard('{Meta>}{Enter}{/Meta}');
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0]![1]).toMatchObject({ q: p1.edit.draft.q, quote: p1.edit.draft.quote });
  expect(screen.queryByTestId('ed-dialog')).toBeNull();
});

it('B-ED-06 keeps the dialog and field values when saving fails, then retries', async () => {
  const user = userEvent.setup();
  const save = vi.fn(async (cardId: string, values: DraftEditValues) => ({
    id: cardId, q: values.q, a: values.one, quote: values.quote, verified: true,
  }));
  save.mockRejectedValueOnce(new Error('network down'));
  const saved = vi.fn();
  mount('review', { onValidateQuote: vi.fn(async () => true), onSaveDraft: save, onDraftSaved: saved });
  await user.click(screen.getAllByTestId('im-dr-edit')[0]!);
  await user.clear(screen.getByTestId('ed-q'));
  await user.type(screen.getByTestId('ed-q'), 'edited question after failure?');
  await user.clear(screen.getByTestId('ed-quote'));
  await user.type(screen.getByTestId('ed-quote'), p1.edit.draft.quote + ' (edited)');
  const fields = ['ed-q', 'ed-one', 'ed-pts', 'ed-deep', 'ed-quote'] as const;
  const values = fields.map((id) => (screen.getByTestId(id) as HTMLInputElement | HTMLTextAreaElement).value);
  await user.click(screen.getByTestId('ed-save'));
  expect(save).toHaveBeenCalledTimes(1);
  expect(await screen.findByTestId('ed-save-state')).toHaveTextContent(t('import.drafts.edit.saveFailed'));
  expect(screen.getByTestId('ed-dialog')).toBeInTheDocument();
  fields.forEach((id, index) => expect(screen.getByTestId(id)).toHaveValue(values[index]));
  expect(screen.getByTestId('ed-q')).toHaveValue('edited question after failure?');
  expect(screen.getByTestId('ed-save')).not.toHaveAttribute('aria-disabled');
  expect(saved).not.toHaveBeenCalled();
  await user.click(screen.getByTestId('ed-save'));
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1]![1]).toMatchObject({ q: 'edited question after failure?' });
  expect(saved).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('ed-dialog')).toBeNull();
});
it('B-12 switches from a failed link to a focused text area and retains options', async () => {
  const user = userEvent.setup();
  mount('error');
  await user.selectOptions(by('opt-deck-value'), 'auto');
  await user.selectOptions(by('opt-kind-value'), 'article');
  await user.selectOptions(by('opt-size-value'), 'small');
  await user.click(by('err-switch'));
  expect(by('text')).toHaveFocus();
  expect(by('mode-text')).toHaveAttribute('aria-pressed', 'true');
  for (const [key, value] of [['deck', 'auto'], ['kind', 'article'], ['size', 'small']]) expect(by('opt-' + key + '-value')).toHaveValue(value);
  expect(by('run')).toHaveTextContent(t('import.run'));
  absent('err-switch');
});
it('B-24 locks Start while the callback is pending and permits retry after settlement', async () => {
  const user = userEvent.setup();
  const request = Promise.withResolvers<void>();
  const onStart = vi.fn(() => request.promise);
  mount('link', { onStart });
  await user.click(by('run'));
  expect(by('run')).toHaveAttribute('data-busy', 'true');
  await user.click(by('run'));
  fireEvent.submit(by('form'));
  expect(onStart).toHaveBeenCalledTimes(1);
  await act(async () => request.reject(new Error('test failure')));
  await user.click(by('run'));
  expect(onStart).toHaveBeenCalledTimes(2);
});
it('B-09 B-10 forwards selected draft IDs only once and Open leaves them untouched', async () => {
  const user = userEvent.setup();
  const request = Promise.withResolvers<void>();
  const onAdopt = vi.fn(() => request.promise);
  const onOpenLesson = vi.fn();
  const { view } = mount('review', { onAdopt, onOpenLesson });
  await user.click(by('dr-open'));
  expect(onOpenLesson).toHaveBeenCalledTimes(1);
  expect(onAdopt).not.toHaveBeenCalled();
  await user.click(by('dr-adopt'));
  await user.click(by('dr-adopt'));
  expect(onAdopt).toHaveBeenCalledTimes(1);
  expect(onAdopt).toHaveBeenCalledWith(view.drafts!.rows.filter(row => row.verified).map(row => row.id), view.drafts!.rows.map(row => row.id));
  await act(async () => request.resolve());
});
