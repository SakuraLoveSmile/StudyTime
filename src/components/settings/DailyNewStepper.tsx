import type { KeyboardEvent } from 'react';
import { t } from '@/copy/zh-CN';
import { DAILY_NEW_LIMIT_MAX, DAILY_NEW_LIMIT_MIN } from '@/lib/settings/schema';
import styles from './SettingsScreen.module.css';

interface Props {
  value: number;
  draft: string;
  invalid: boolean;
  onDraftChange: (value: string) => void;
  onCommit: () => void;
  onEscape: () => void;
  onStep: (delta: 1 | -1) => void;
}

export function DailyNewStepper({ value, draft, invalid, onDraftChange, onCommit, onEscape, onStep }: Props) {
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onEscape();
    } else if (event.key === 'Enter') {
      onCommit();
    }
  }

  return <div className={styles.step} data-testid="st-daily-stepper">
    <button
      type="button"
      aria-label={t('settings.dailyNew.decrease')}
      data-testid="st-daily-minus"
      disabled={value <= DAILY_NEW_LIMIT_MIN}
      onClick={() => onStep(-1)}
    >{t('settings.dailyNew.minus')}</button>
    <input
      id="daily"
      data-testid="st-daily-new"
      aria-describedby="dailyError"
      aria-invalid={invalid ? 'true' : 'false'}
      inputMode="numeric"
      maxLength={5}
      value={draft}
      onChange={event => onDraftChange(event.target.value)}
      onBlur={onCommit}
      onKeyDown={handleKeyDown}
    />
    <button
      type="button"
      aria-label={t('settings.dailyNew.increase')}
      data-testid="st-daily-plus"
      disabled={value >= DAILY_NEW_LIMIT_MAX}
      onClick={() => onStep(1)}
    >{t('settings.dailyNew.plus')}</button>
  </div>;
}
