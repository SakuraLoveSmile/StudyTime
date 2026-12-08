import { quoteLink, quoteMarkdownParts, quoteMeta } from '@/lib/derive/lesson';
import type { CardView, LessonView } from '@/lib/view/types';
import { renderQuoteMarkdown } from './renderQuoteMarkdown';
import styles from './SourceQuote.module.css';

export function SourceQuote({ card, view }: { card: CardView; view: LessonView }) {
  const quote = quoteMarkdownParts(card);
  const link = quoteLink(view, card);
  return <div className={styles.quote} data-testid="ls-orig">
    <span className={styles.meta} data-testid="ls-orig-meta">{quoteMeta(card)}</span>
    <div className={styles.text} data-testid="ls-orig-text">
      {renderQuoteMarkdown(quote.before)}
      {card.quote.verified
        ? <mark data-testid="ls-orig-mark">{renderQuoteMarkdown(quote.text)}</mark>
        : renderQuoteMarkdown(quote.text)}
      {renderQuoteMarkdown(quote.after)}
    </div>
    {link && <a href={link.href} target="_blank" rel="noopener noreferrer" data-testid="ls-orig-link">{link.label}</a>}
  </div>;
}