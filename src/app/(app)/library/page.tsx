import { LibraryScreen } from '@/components/library/LibraryScreen';
import { getLibraryView } from '@/lib/view/live';

export const dynamic = 'force-dynamic';

export default function LibraryPage() {
  return <LibraryScreen view={getLibraryView()} />;
}