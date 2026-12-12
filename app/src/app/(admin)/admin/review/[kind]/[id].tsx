// /admin/review/<kind>/<id>. A thin lazy wrapper: brands (P5.4), companies (P5.6) and products
// (P5.7) have their screens; other subjects get the placeholder.
import { useLocalSearchParams } from 'expo-router';
import { lazy, Suspense } from 'react';

import { AdminLoading } from '../../../../../components/admin/AdminLoading';

const BrandReviewPage = lazy(
  () => import('../../../../../components/admin/review/BrandReviewPage'),
);
const CompanyReviewPage = lazy(
  () => import('../../../../../components/admin/review/CompanyReviewPage'),
);
const ProductReviewPage = lazy(
  () => import('../../../../../components/admin/review/ProductReviewPage'),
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
        : kind === 'product'
          ? ProductReviewPage
          : SubjectPlaceholder;
  return (
    <Suspense fallback={<AdminLoading testID="admin-loading" />}>
      <Screen />
    </Suspense>
  );
}
