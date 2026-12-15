import type { Theme } from '@/lib/settings/schema';
import styles from './SettingsScreen.module.css';

interface Props {
  value: Theme;
  label: string;
  testId: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: (value: Theme) => void;
}

export function ThemePreview({ value, label, testId, selected, disabled = false, onSelect }: Props) {
  const landClass = value === 'system' ? `${styles.land} ${styles.split}` : styles.land;
  return <button
    type="button"
    className={styles.theme}
    data-testid={testId}
    data-value={value}
    aria-pressed={selected}
    disabled={disabled}
    onClick={() => onSelect(value)}
  >
    <span aria-hidden="true" className={landClass}>
      {value !== 'dark' && <span className={styles.sky}><b /><i /></span>}
      {value !== 'light' && <span className={`${styles.sky} ${styles.night}`}><b /><i /></span>}
    </span>
    <span className={styles.cap}>{label}</span>
  </button>;
}
