import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { BigNumber } from './BigNumber';
import { Box } from './Box';
import { Button } from './Button';
import { Chip } from './Chip';
import { EmptyBlock } from './EmptyBlock';
import { KeyCap } from './KeyCap';
import { ListRow } from './ListRow';
import { ProgressBar } from './ProgressBar';
import { Segment } from './Segment';
import { StatusText } from './StatusText';

it('buttons, links and chips expose their roles and block disabled activation', async () => {
  const user = userEvent.setup();
  const click = vi.fn();
  render(<>
    <Button onClick={click}>active</Button><Button disabled onClick={click}>inactive</Button>
    <Button href="/review">go</Button><Button href="/review" disabled onClick={click}>stay</Button>
    <Chip>label</Chip><Chip onClick={click}>edit</Chip><Chip disabled onClick={click}>locked</Chip>
  </>);
  for (const name of ['inactive', 'locked']) {
    const button = screen.getByRole('button', { name });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.click(button);
    await user.keyboard('{Enter} ');
  }
  expect(screen.getByRole('link', { name: 'go' })).toHaveAttribute('href', '/review');
  const link = screen.getByRole('link', { name: 'stay' });
  expect(link).not.toHaveAttribute('href');
  expect(link).toHaveAttribute('aria-disabled', 'true');
  await user.click(link);
  expect(click).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'active' }));
  await user.click(screen.getByRole('button', { name: 'edit' }));
  expect(click).toHaveBeenCalledTimes(2);
  expect(screen.getByText('label').tagName).toBe('SPAN');
});

it('renders semantic empty, list, numeric and keyboard content with caller hooks', () => {
  render(<Box data-testid="box">
    <EmptyBlock title="Welcome" body="Start here" action={<Button>Start</Button>} />
    <ListRow href="/lesson/id" title="Lesson" meta="web" status={<StatusText state="ready">Ready</StatusText>} />
    <ListRow title="Static" meta="pdf" status={null} />
    <BigNumber>123</BigNumber><KeyCap>Space</KeyCap>
  </Box>);
  expect(screen.getByTestId('box')).toContainElement(screen.getByRole('heading', { name: 'Welcome' }));
  expect(screen.getByText('Start here')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Start' })).toBeVisible();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/lesson/id');
  expect(screen.getByText('Ready')).toHaveAttribute('data-state', 'ready');
  expect(screen.getByText('Static').closest('a')).toBeNull();
  expect(screen.getByText('123')).toBeVisible();
  expect(screen.getByText('Space').tagName).toBe('KBD');
});

it('exposes progress and segment selection', async () => {
  const change = vi.fn();
  render(<><ProgressBar value={34} /><Segment options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]}
    value="a" onChange={change} /></>);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '34');
  expect(screen.getByRole('button', { name: 'A', pressed: true })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'B', pressed: false }));
  expect(change).toHaveBeenCalledWith('b');
});
