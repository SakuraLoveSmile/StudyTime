import type { ReactNode } from 'react';
import styles from './EmptyBlock.module.css';

interface Props {
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  titleTestId?: string;
  bodyTestId?: string;
  titleAs?: 'h1' | 'h2';
  titleTabIndex?: number;
  className?: string;
}

export function EmptyBlock({ title, body, action, titleTestId, bodyTestId, titleAs: Tag = 'h2', titleTabIndex, className = '', ...props }: Props) {
  return <div className={`${styles.block} ${className}`.trim()} {...props}>
    <Tag data-testid={titleTestId} tabIndex={titleTabIndex}>{title}</Tag>
    {body !== undefined && body !== null && <p data-testid={bodyTestId}>{body}</p>}
    {action}
  </div>;
}
