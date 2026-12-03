import type { ReactNode } from 'react';
import styles from './EmptyBlock.module.css';

interface Props {
  title: ReactNode;
  body: ReactNode;
  action: ReactNode;
  titleTestId?: string;
  bodyTestId?: string;
}

export function EmptyBlock({ title, body, action, titleTestId, bodyTestId, ...props }: Props) {
  return <div className={styles.block} {...props}>
    <h2 data-testid={titleTestId}>{title}</h2>
    <p data-testid={bodyTestId}>{body}</p>
    {action}
  </div>;
}
