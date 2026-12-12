// /admin/review/<kind>/<id>. A thin lazy wrapper; P5.4, P5.6 and P5.7 replace the placeholder.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../../components/admin/AdminLoading';

const SubjectPlaceholder = lazy(
  () => import('../../../../../components/admin/review/SubjectPlaceholder'),
);

export default function AdminReviewSubject() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <SubjectPlaceholder />
    </Suspense>
  );
}
