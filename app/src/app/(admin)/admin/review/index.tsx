// /admin/review. A thin lazy wrapper, like index.tsx.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../components/admin/AdminLoading';

const QueuePage = lazy(() => import('../../../../components/admin/review/QueuePage'));

export default function AdminReviewIndex() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <QueuePage />
    </Suspense>
  );
}
