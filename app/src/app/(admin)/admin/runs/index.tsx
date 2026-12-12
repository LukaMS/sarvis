// /admin/runs: the ingestion runs list (P5.8). A thin lazy wrapper, like index.tsx.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../components/admin/AdminLoading';

const RunsPage = lazy(() => import('../../../../components/admin/runs/RunsPage'));

export default function AdminRunsPage() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <RunsPage />
    </Suspense>
  );
}
