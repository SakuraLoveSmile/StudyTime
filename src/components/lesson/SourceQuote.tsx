import { quoteLink, quoteParts, quoteMeta } from '@/lib/derive/lesson';
import type { CardView, LessonView } from '@/lib/view/types';
import styles from './SourceQuote.module.css';

export function SourceQuote({ card, view }: { card: CardView; view: LessonView }) {
  const quote = quoteParts(card);
  const link = quoteLink(view, card);
  return <div className={styles.quote} data-testid="ls-orig">
    <span className={styles.meta} data-testid="ls-orig-meta">{quoteMeta(card)}</span>
    <p data-testid="ls-orig-text">{quote.before}{card.quote.verified
      ? <mark data-testid="ls-orig-mark">{quote.text}</mark> : quote.text}{quote.after}</p>
    {link && <a href={link.href} target="_blank" rel="noopener noreferrer" data-testid="ls-orig-link">{link.label}</a>}
  </div>;
}
