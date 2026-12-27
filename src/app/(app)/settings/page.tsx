import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { getSettingsView } from '@/lib/view/live';

export const dynamic = 'force-dynamic';

export default function SettingsPage() {
  return <SettingsScreen view={getSettingsView()} />;
}
