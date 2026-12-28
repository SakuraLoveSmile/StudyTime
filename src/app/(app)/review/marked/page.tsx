import { MarkedList } from '@/components/review/MarkedList';
import { getMarkedCards } from '@/lib/view/live';

export const dynamic = 'force-dynamic';

export default function MarkedPage() {
  const cards = getMarkedCards();
  return <MarkedList place="page" cards={cards} />;
}
