import { TodayScreen } from '@/components/today/TodayScreen';
import { getTodayView } from '@/lib/view/live';

export const dynamic = 'force-dynamic';

export default function TodayPage() {
  return <TodayScreen view={getTodayView()} />;
}