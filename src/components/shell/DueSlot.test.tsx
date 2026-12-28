import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/(app)/AppShell';
import { fixtureView } from '@/lib/view/fixture';
import { ReviewScreen } from '@/components/review/ReviewScreen';
import { useSetDue } from './DueSlot';

const refresh = vi.fn();
let pathname = '/review';
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => pathname,
  useRouter: () => ({ refresh }),
}));

beforeEach(() => { pathname = '/review'; refresh.mockClear(); });

it('D-1 setDue checks the current pathname when a response arrives after leaving a page', () => {
  let setDue!: (due: number) => void;
  function Grab() { setDue = useSetDue(); return <div data-testid="grab" />; }
  pathname = '/review';
  const view = render(<AppShell base={{ due: 23 }}><Grab /></AppShell>);
  const oldSetDue = setDue;
  pathname = '/';
  view.rerender(<AppShell base={{ due: 23 }}><Grab /></AppShell>);
  oldSetDue(22);
  expect(refresh).toHaveBeenCalledTimes(1);

  pathname = '/review/marked';
  refresh.mockClear();
  view.rerender(<AppShell base={{ due: 23 }}><Grab /></AppShell>);
  pathname = '/review';
  const markedSetDue = setDue;
  view.rerender(<AppShell base={{ due: 23 }}><Grab /></AppShell>);
  markedSetDue(21);
  expect(refresh).not.toHaveBeenCalled();
  view.unmount();
});

it('B-FX-35 shows the number of cards left on a finished page and updates with the next card', async () => {
  const done = fixtureView('fx-done-cleared').review!;
  const question = fixtureView('fx-review-question').review!;
  const { rerender } = render(
    <AppShell base={{ due: 0 }}><ReviewScreen view={{ ...done, left: 0, step: undefined }} /></AppShell>);
  expect(screen.queryByTestId('sh-nav-badge')).toBeNull();

  rerender(<AppShell base={{ due: 2 }}><ReviewScreen view={done} /></AppShell>);
  expect(screen.getByTestId('sh-nav-badge')).toHaveTextContent('2');

  rerender(<AppShell base={{ due: 24 }}><ReviewScreen view={{ ...question, step: undefined }} /></AppShell>);
  expect(screen.getByTestId('sh-nav-badge')).toHaveTextContent('24');
  await waitFor(() => expect(refresh).not.toHaveBeenCalled());
});
