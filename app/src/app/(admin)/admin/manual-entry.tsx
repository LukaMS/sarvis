// /admin/manual-entry. A thin lazy wrapper, like index.tsx; the page body replaces the placeholder in its task.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../components/admin/AdminLoading';

const AdminPlaceholder = lazy(() => import('../../../components/admin/AdminPlaceholder'));

export default function AdminManualEntryPage() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <AdminPlaceholder navKey="manual-entry" />
    </Suspense>
  );
}
