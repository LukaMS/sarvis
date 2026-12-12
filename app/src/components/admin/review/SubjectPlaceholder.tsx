// The review screen of one subject, until its task builds it: P5.4 (brand), P5.6 (company), P5.7 (product).
import { useLocalSearchParams, useRouter } from 'expo-router';

import { AdminButton, Banner, PageHeader } from '../primitives';

const TASKS: Record<string, string> = { brand: 'P5.4', company: 'P5.6', product: 'P5.7' };

export default function SubjectPlaceholder() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const router = useRouter();
  return (
    <>
      <PageHeader
        title={`Review ${kind ?? 'subject'}`}
        subtitle={id}
        testID="admin-review-subject"
        actions={
          <AdminButton
            label="Back to the queue"
            variant="secondary"
            icon="arrow-left"
            onPress={() => router.push('/admin/review' as never)}
            testID="review-subject-back"
          />
        }
      />
      <Banner tone="info" testID="review-subject-placeholder">
        {`This screen is built in ${TASKS[kind ?? ''] ?? 'a later task'}.`}
      </Banner>
    </>
  );
}
