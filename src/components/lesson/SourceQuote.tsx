import { quoteLink, quoteMarkdownParts, quoteMeta, safePreviewTitle, pdfLocation } from '@/lib/derive/lesson';
import { t } from '@/copy/zh-CN';
import type { CardView, LessonView } from '@/lib/view/types';
import type { PreviewRequest } from './PdfPreview';
import { renderQuoteMarkdown } from './renderQuoteMarkdown';
import styles from './SourceQuote.module.css';

export function SourceQuote({ card, view, onPreview }: {
  card: CardView;
  view: LessonView;
  onPreview?: (request: PreviewRequest, trigger: HTMLElement) => void;
}) {
  const quote = quoteMarkdownParts(card);
  const link = quoteLink(view, card);
  const location = pdfLocation(card);
  const isPdf = view.kind === 'pdf';
  const meta = isPdf && location.kind !== 'known'
    ? t(card.quote.verified ? 'lesson.orig.meta' : 'lesson.orig.meta.unverified', { where: t('lesson.pdf.noPage') })
    : quoteMeta(card);
  return <div className={styles.quote} data-testid="ls-orig">
    <span className={styles.meta} data-testid="ls-orig-meta">{meta}</span>
    <div className={styles.text} data-testid="ls-orig-text">
      {renderQuoteMarkdown(quote.before)}
      {card.quote.verified
        ? <mark data-testid="ls-orig-mark">{renderQuoteMarkdown(quote.text)}</mark>
        : renderQuoteMarkdown(quote.text)}
      {renderQuoteMarkdown(quote.after)}
    </div>
    {isPdf
      ? <button type="button" className={styles.link} data-testid="ls-orig-link"
          onClick={(event) => onPreview?.({
            sourceId: view.sourceId,
            cardId: card.id,
            location,
            title: safePreviewTitle(view.title),
            quote: { before: card.quote.before, text: card.quote.text, after: card.quote.after, verified: card.quote.verified },
          }, event.currentTarget)}>
          {location.kind === 'known'
            ? t('lesson.orig.pdf', { page: location.page })
            : t('lesson.pdf.browse')}
        </button>
      : link && <a href={link.href} target="_blank" rel="noopener noreferrer" data-testid="ls-orig-link">{link.label}</a>}
  </div>;
}
