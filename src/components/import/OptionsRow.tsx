import { t } from '@/copy/zh-CN';
import type { ImportOptions } from '@/lib/derive/import';
import type { ImportView } from '@/lib/view/types';
import styles from './OptionsRow.module.css';

interface Props {
  decks: ImportView['options']['decks'];
  options: ImportOptions;
  onChange: (options: ImportOptions) => void;
}

interface Choice<T extends string> { value: T; label: string }

function Option<T extends string>({ name, value, choices, select }: {
  name: keyof ImportOptions;
  value: T;
  choices: Choice<T>[];
  select: (value: T) => void;
}) {
  const id = 'im-opt-' + name;
  return <label className={styles.option} data-testid={id}>
    <span>{t(`import.opt.${name}`)}</span>
    <span className={styles.control}>
      <select data-testid={id + '-value'} value={value} aria-label={t(`import.opt.${name}`)}
        onChange={event => select(event.target.value as T)}>
        {choices.map(choice => <option value={choice.value} key={choice.value}>{choice.label}</option>)}
      </select>
    </span>
  </label>;
}

export function OptionsRow({ decks, options, onChange }: Props) {
  return <div className={styles.row} data-testid="im-opts">
    <Option name="deck" value={options.deck} select={deck => onChange({ ...options, deck })}
      choices={[{ value: 'auto', label: t('import.deck.auto') }, ...decks.map(deck => ({ value: deck.id, label: deck.name }))]} />
    <Option<ImportOptions['kind']> name="kind" value={options.kind} select={kind => onChange({ ...options, kind })}
      choices={[{ value: 'auto', label: t('import.kind.auto') }, { value: 'qa', label: t('material.qa') }, { value: 'article', label: t('material.article') }]} />
    <Option<ImportOptions['size']> name="size" value={options.size} select={size => onChange({ ...options, size })}
      choices={(['small', 'standard', 'large'] as const).map(value => ({ value, label: t(`import.size.${value}`) }))} />
  </div>;
}
