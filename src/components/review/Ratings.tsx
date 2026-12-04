import { t } from '@/copy/zh-CN';
import { ratings, ratingInterval, type Rating, type Intervals } from '@/lib/derive/review';
import styles from './Ratings.module.css';

export function Ratings({ intervals, onRate }: { intervals: Intervals; onRate?: (rating: Rating) => void }) {
  return <div className={styles.rates} data-testid="rv-rates">
    {ratings.map(rating => <button key={rating} type="button" className={styles.rate} data-rating={rating}
      data-testid="rv-rate" onClick={() => onRate?.(rating)}>
      <b data-testid="rv-rate-label">{t(`review.rate.${rating}`)}</b>
      <span data-testid="rv-rate-int">{ratingInterval(rating, intervals)}</span>
    </button>)}
  </div>;
}
