// /admin/review/articles (?company=<id> or ?brand=<id>). A thin lazy wrapper, like index.tsx.
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../components/admin/AdminLoading';

const ArticlesPage = lazy(() => import('../../../../components/admin/review/ArticlesPage'));

export default function AdminReviewArticles() {
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <ArticlesPage />
    </Suspense>
  );
}
