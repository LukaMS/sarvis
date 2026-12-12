// /admin/manual-entry: the manual-entry page (P5.19). A thin lazy wrapper, like index.tsx.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../components/admin/AdminLoading';

const ManualEntryPage = lazy(() => import('../../../components/admin/entry/ManualEntryPage'));

export default function AdminManualEntryPage() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <ManualEntryPage />
    </Suspense>
  );
}
