// /admin/sources: the sources page (P5.9). A thin lazy wrapper, like index.tsx.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../components/admin/AdminLoading';

const SourcesPage = lazy(() => import('../../../components/admin/sources/SourcesPage'));

export default function AdminSourcesPage() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <SourcesPage />
    </Suspense>
  );
}
