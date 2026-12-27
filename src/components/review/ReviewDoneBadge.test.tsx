import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppShell } from '@/app/(app)/AppShell';
import { fixtureView } from '@/lib/view/fixture';
import { ReviewScreen } from './ReviewScreen';

vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  usePathname: () => '/review',
}));

it('hides the today badge on the review done screen and brings it back on another screen', async () => {
  const done = fixtureView('review-done').review!;
  const question = fixtureView('review-question').review!;
  const { rerender } = render(<AppShell due={23}><ReviewScreen view={done} /></AppShell>);
  await waitFor(() => expect(screen.queryByTestId('sh-nav-badge')).toBeNull());

  rerender(<AppShell due={23}><ReviewScreen view={question} /></AppShell>);
  expect(screen.getByTestId('sh-nav-badge')).toHaveTextContent('23');

  rerender(<AppShell due={23}><div /></AppShell>);
  await waitFor(() => expect(screen.getByTestId('sh-nav-badge')).toHaveTextContent('23'));
});
