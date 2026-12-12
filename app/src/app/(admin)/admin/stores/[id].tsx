// /admin/stores/<id> (P5.13): a thin lazy wrapper, like brands/[id].tsx.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../components/admin/AdminLoading';

const Page = lazy(() => import('../../../../components/admin/catalog/StoreDetailPage'));

export default function Route() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <Page />
    </Suspense>
  );
}
