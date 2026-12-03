import { useId, useRef, type RefObject } from 'react';
import { t } from '@/copy/zh-CN';
import type { ImportInput } from '@/lib/derive/import';
import styles from './SourceField.module.css';

interface Props {
  input: ImportInput;
  initialFileName?: string;
  onChange: (patch: Partial<ImportInput>) => void;
  textRef: RefObject<HTMLTextAreaElement | null>;
}

export function SourceField({ input, initialFileName, onChange, textRef }: Props) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  function choose(file?: File) {
    if (file?.type === 'application/pdf') onChange({ file });
  }
  if (input.mode === 'pdf') {
    return <div>
      <button className={styles.pdf} type="button" data-testid="im-pdf"
        onClick={() => picker.current?.click()}
        onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
        <strong data-testid="im-pdf-title">{input.file?.name || initialFileName || t('import.pdf.title')}</strong>
        <span data-testid="im-pdf-hint">{t('import.pdf.hint')}</span>
      </button>
      <input key="pdf-picker" ref={picker} type="file" accept="application/pdf" hidden onChange={event => choose(event.target.files?.[0])} />
    </div>;
  }
  return <div className={styles.field}>
    <label htmlFor={id} data-testid="im-src-label">
      {t(input.mode === 'link' ? 'import.link.label' : 'import.text.label')}
    </label>
    {input.mode === 'link'
      ? <input className={styles.url} id={id} type="url" value={input.url} data-testid="im-url"
          onChange={event => onChange({ url: event.target.value })} />
      : <textarea className={styles.text} ref={textRef} id={id} value={input.text} data-testid="im-text"
          placeholder={t('import.text.placeholder')} onChange={event => onChange({ text: event.target.value })} />}
  </div>;
}
