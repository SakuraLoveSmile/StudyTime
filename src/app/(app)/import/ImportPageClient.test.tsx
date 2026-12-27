import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fixtureView } from '@/lib/view/fixture';
import { t } from '@/copy/zh-CN';
import type { ImportView } from '@/lib/view/types';
import { ImportPageClient } from './ImportPageClient';

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
}));

class FakeEventSource {
  static last: FakeEventSource | undefined;
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;
  constructor(public url: string) { FakeEventSource.last = this; }
  close() { this.closed = true; }
}

const TEXT = 'a '.repeat(200);
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakeEventSource.last = undefined;
  nav.replace.mockClear();
  nav.push.mockClear();
  vi.stubGlobal('EventSource', FakeEventSource);
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function oldView(mode: 'link' | 'pdf' | 'text', phase: 'review' | 'error'): ImportView {
  const base = fixtureView(`import-${mode}`).import!;
  return {
    ...base,
    sourceId: 'source-old',
    phase,
    input: mode === 'pdf'
      ? { ...base.input, fileName: 'old.pdf' }
      : mode === 'text' ? { ...base.input, text: TEXT } : { ...base.input, url: 'https://example.dev/old' },
    drafts: phase === 'review' ? base.drafts : undefined,
    error: phase === 'error' ? { reason: 'unexpected' } : undefined,
    summary: phase === 'review' ? { kind: 'stopped' } : undefined,
  };
}

function jsonResponse(body: unknown, status = 202): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

it.each([['link', 'review'], ['link', 'error'], ['text', 'review'], ['text', 'error']] as const)(
  'starts a new import when the %s form changed after %s',
  async (mode, phase) => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(jsonResponse({ sourceId: 'source-new' }));
    render(<ImportPageClient initialView={oldView(mode, phase)} />);
    if (mode === 'link') {
      await user.clear(screen.getByTestId('im-url'));
      await user.type(screen.getByTestId('im-url'), 'https://example.dev/new');
    } else {
      fireEvent.change(screen.getByTestId('im-text'), { target: { value: `${TEXT}new` } });
    }
    await user.click(screen.getByTestId('im-run'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/import');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    const form = init.body as FormData;
    expect(form.get('mode')).toBe(mode);
    expect(form.get(mode === 'link' ? 'url' : 'text')).toBe(mode === 'link' ? 'https://example.dev/new' : `${TEXT}new`);
    expect(await screen.findByTestId('im-run')).toHaveAttribute('data-busy', 'true');
    expect(screen.getByTestId('im-run')).toHaveTextContent(t('import.run.busy'));
    expect(nav.replace).toHaveBeenCalledWith('/import?source=source-new');
    expect(screen.queryAllByTestId('im-dr-row')).toHaveLength(0);
  },
);

it.each([['link', 'review'], ['link', 'error'], ['text', 'review'], ['text', 'error']] as const)(
  'reruns when the %s form is unchanged after %s',
  async (mode, phase) => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(new Response(null, { status: 202 }));
    render(<ImportPageClient initialView={oldView(mode, phase)} />);
    await user.click(screen.getByTestId('im-run'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/import/source-old/rerun');
    expect(init.method).toBe('POST');
    expect(await screen.findByTestId('im-run')).toHaveAttribute('data-busy', 'true');
  },
);

it('starts a new import for a newly chosen PDF from a finished source', async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValue(jsonResponse({ sourceId: 'source-new' }));
  const { container } = render(<ImportPageClient initialView={oldView('pdf', 'review')} />);
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File(['new'], 'new.pdf', { type: 'application/pdf' });
  await user.upload(picker, file);
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('/api/import');
  const form = init.body as FormData;
  expect(form.get('mode')).toBe('pdf');
  expect((form.get('file') as File).name).toBe('new.pdf');
  expect(await screen.findByTestId('im-run')).toHaveAttribute('data-busy', 'true');
});

it('does not label a failed new PDF upload as a rerun', async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
  const { container } = render(<ImportPageClient initialView={oldView('pdf', 'error')} />);
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!;
  await user.upload(picker, new File(['new'], 'old.pdf', { type: 'application/pdf' }));
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByTestId('im-run')).not.toHaveAttribute('data-busy'));
  expect(screen.getByTestId('im-run')).toHaveTextContent(t('import.run'));
  expect(screen.getByTestId('im-run')).not.toHaveTextContent(t('import.run.again'));
});

it('keeps the selected PDF after the new import URL updates and can rerun it', async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(jsonResponse({ sourceId: 'source-new' }))
    .mockResolvedValueOnce(new Response(null, { status: 202 }));
  const idle = fixtureView('import-pdf').import!;
  const { container, rerender } = render(<ImportPageClient initialView={idle} />);
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = new File(['new'], 'new.pdf', { type: 'application/pdf' });
  await user.upload(picker, file);
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(nav.replace).toHaveBeenCalledWith('/import?source=source-new');
  expect(await screen.findByTestId('im-run')).toHaveAttribute('data-busy', 'true');

  rerender(<ImportPageClient initialView={{ ...idle, sourceId: 'source-new', phase: 'running', input: { ...idle.input, fileName: 'new.pdf' } }} />);
  expect(screen.getByTestId('im-pdf-title')).toHaveTextContent('new.pdf');
  expect(screen.queryAllByTestId('im-dr-row')).toHaveLength(0);

  act(() => {
    FakeEventSource.last!.onmessage?.({
      data: JSON.stringify({ ...oldView('pdf', 'review'), sourceId: 'source-new', input: { ...oldView('pdf', 'review').input, fileName: 'new.pdf' } }),
    } as MessageEvent);
  });
  expect(await screen.findByTestId('im-run')).toHaveTextContent(t('import.run.again'));
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(fetchMock.mock.calls[1]![0]).toBe('/api/import/source-new/rerun');
});

it('adopts a new source view when the server initial view changes but not after replace', async () => {
  const user = userEvent.setup();
  const review = oldView('link', 'review');
  const { rerender } = render(<ImportPageClient initialView={review} />);
  fireEvent.change(screen.getByTestId('im-url'), { target: { value: 'https://example.dev/edited' } });
  expect(screen.getByTestId('im-url')).toHaveValue('https://example.dev/edited');

  rerender(<ImportPageClient initialView={fixtureView('import-link').import!} />);
  expect(await screen.findByTestId('im-url')).toHaveValue('https://blog.example.dev/redis-interview-30');
  expect(screen.getByTestId('im-url')).not.toHaveValue('https://example.dev/edited');

  rerender(<ImportPageClient initialView={review} />);
  expect(await screen.findByTestId('im-url')).toHaveValue('https://example.dev/old');

  fetchMock.mockResolvedValue(jsonResponse({ sourceId: 'source-new' }));
  await user.clear(screen.getByTestId('im-url'));
  await user.type(screen.getByTestId('im-url'), 'https://example.dev/new');
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  rerender(<ImportPageClient initialView={{ ...review, sourceId: 'source-new', phase: 'running' }} />);
  expect(screen.getByTestId('im-run')).toHaveAttribute('data-busy', 'true');
  expect(nav.replace).toHaveBeenCalledWith('/import?source=source-new');
});
it('ignores a late rerun response after the server initial view switched away', async () => {
  const user = userEvent.setup();
  const request = Promise.withResolvers<Response>();
  fetchMock.mockReturnValue(request.promise);
  const review = oldView('link', 'review');
  const { rerender } = render(<ImportPageClient initialView={review} />);
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(fetchMock.mock.calls[0]![0]).toBe('/api/import/source-old/rerun');

  rerender(<ImportPageClient initialView={fixtureView('import-link').import!} />);
  expect(await screen.findByTestId('im-url')).toHaveValue('https://blog.example.dev/redis-interview-30');
  await act(async () => request.resolve(new Response(null, { status: 202 })));
  expect(screen.getByTestId('im-run')).not.toHaveAttribute('data-busy');
  expect(screen.getByTestId('im-run')).toHaveTextContent(t('import.run'));
  expect(screen.getByTestId('im-url')).toHaveValue('https://blog.example.dev/redis-interview-30');
  expect(nav.replace).not.toHaveBeenCalled();
});

it('ignores a late start response after the server initial view switched away', async () => {
  const user = userEvent.setup();
  const request = Promise.withResolvers<Response>();
  fetchMock.mockReturnValue(request.promise);
  const { container, rerender } = render(<ImportPageClient initialView={fixtureView('import-pdf').import!} />);
  const picker = container.querySelector<HTMLInputElement>('input[type=file]')!;
  await user.upload(picker, new File(['new'], 'new.pdf', { type: 'application/pdf' }));
  await user.click(screen.getByTestId('im-run'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

  const other = fixtureView('import-pdf').import!;
  rerender(<ImportPageClient initialView={{ ...other, sourceId: 'other-source', phase: 'review', input: { ...other.input, fileName: 'other.pdf' } }} />);
  expect(await screen.findByTestId('im-pdf-title')).toHaveTextContent('other.pdf');
  await act(async () => request.resolve(jsonResponse({ sourceId: 'source-new' })));
  expect(screen.getByTestId('im-run')).not.toHaveAttribute('data-busy');
  expect(nav.replace).not.toHaveBeenCalled();
});
