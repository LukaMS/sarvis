// Placeholder body for an admin page whose task hasn't landed yet. Each task replaces its route's
// import of this with its own page component.
import { PageHeader, Banner } from './primitives';
import { ADMIN_NAV_ITEMS } from './nav';

export default function AdminPlaceholder({ navKey }: { navKey: string }) {
  const item = ADMIN_NAV_ITEMS.find((i) => i.key === navKey);
  if (!item) return null;
  return (
    <>
      <PageHeader title={item.label} testID={`admin-page-${item.key}`} />
      <Banner tone="info" testID={`admin-page-${item.key}-placeholder`}>
        {`This page is built in ${item.task}.`}
      </Banner>
    </>
  );
}
