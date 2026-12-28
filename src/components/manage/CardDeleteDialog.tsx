'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { ManageModal } from './ManageModal';
import styles from './CardManage.module.css';

export function CardDeleteDialog({ q, onConfirm, onClose }: {
  q: string;
  onConfirm: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  async function confirm() {
    if (deleting) return;
    setDeleting(true);
    setFailed(false);
    let ok = false;
    try {
      ok = await onConfirm();
    } catch {
      ok = false;
    }
    if (!ok) {
      setDeleting(false);
      setFailed(true);
      return;
    }
    onClose();
  }

  return <ManageModal testId="mg-card-confirm" title={t('card.delete.title')}
    titleTestId="mg-card-confirm-title" bodyTestId="mg-card-confirm-body"
    keys={t('confirm.keys')} keysTestId="mg-confirm-keys" actionsTestId="mg-card-confirm-actions"
    initialFocusRef={cancelRef} onClose={onClose}
    actions={<>
      <Button variant="ghost" data-testid="mg-card-confirm-cancel" onClick={onClose}>{t('action.cancel')}</Button>
      <Button variant="danger" data-testid="mg-card-confirm-ok" onClick={() => void confirm()}>{t('action.delete')}</Button>
    </>}>
    <div className={styles.target} data-testid="mg-card-confirm-target">{q}</div>
    <p className={styles.warning} data-testid="mg-card-confirm-warn">{t('card.delete.warning')}</p>
    {failed && <p className={styles.error}>{t('card.delete.failed')}</p>}
  </ManageModal>;
}
