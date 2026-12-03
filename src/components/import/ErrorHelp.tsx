import { Button } from '@/components/ui/Button';
import { t } from '@/copy/zh-CN';
import { errorHelp } from '@/lib/derive/import';
import type { FailReason, ImportMode } from '@/lib/view/types';
import styles from './ErrorHelp.module.css';

export function ErrorHelp({ reason, mode, onSwitch }: { reason: FailReason; mode: ImportMode; onSwitch: () => void }) {
  const help = errorHelp(reason, mode);
  return <div className={styles.help} data-testid="im-err">
    <span data-testid="im-err-text">{help.text}</span>
    {help.showSwitch && <Button data-testid="im-err-switch" variant="ghost" onClick={onSwitch}>{t('import.error.switch')}</Button>}
  </div>;
}
