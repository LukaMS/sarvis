// /admin/companies/<id>: a thin lazy wrapper, like index.tsx (P5.10).
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../components/admin/AdminLoading';

const Page = lazy(() => import('../../../../components/admin/catalog/CompanyDetailPage'));

export default function Route() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <Page />
    </Suspense>
  );
}
