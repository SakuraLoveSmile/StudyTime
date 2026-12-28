import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppShell } from '@/app/(app)/AppShell';
import { fixtureView } from '@/lib/view/fixture';
import { ReviewScreen } from '@/components/review/ReviewScreen';

const refresh = vi.fn();
const pathname = '/review';
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => pathname,
  useRouter: () => ({ refresh }),
}));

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
