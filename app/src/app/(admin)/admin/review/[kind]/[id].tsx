// /admin/review/<kind>/<id>. A thin lazy wrapper: brands have their screen (P5.4); P5.6 and P5.7
// replace the placeholder for companies and products.
import { useLocalSearchParams } from 'expo-router';
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../../components/admin/AdminLoading';

const BrandReviewPage = lazy(
  () => import('../../../../../components/admin/review/BrandReviewPage'),
);
const CompanyReviewPage = lazy(
  () => import('../../../../../components/admin/review/CompanyReviewPage'),
);
const SubjectPlaceholder = lazy(
  () => import('../../../../../components/admin/review/SubjectPlaceholder'),
);

export default function AdminReviewSubject() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const Screen =
    kind === 'brand'
      ? BrandReviewPage
      : kind === 'company'
        ? CompanyReviewPage
        : SubjectPlaceholder;
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <Screen />
    </Suspense>
  );
}
