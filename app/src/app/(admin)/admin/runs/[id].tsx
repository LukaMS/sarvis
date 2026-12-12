// /admin/runs/<id>: one ingestion run (P5.8). A thin lazy wrapper.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../components/admin/AdminLoading';

const RunDetailPage = lazy(() => import('../../../../components/admin/runs/RunDetailPage'));

export default function AdminRunDetailRoute() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <RunDetailPage />
    </Suspense>
  );
}
