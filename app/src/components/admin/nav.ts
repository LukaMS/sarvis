// The admin sidebar: sections and pages (P5.1). Each page's route is a thin lazy wrapper under
// app/(admin)/admin/. `task` names the task that built the page.
import type { ComponentProps } from 'react';
import type { MaterialCommunityIcons } from '@expo/vector-icons';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export type NavItem = { key: string; label: string; href: string; icon: IconName; task: string };
export type NavSection = { title: string; items: NavItem[] };

export const ADMIN_NAV: NavSection[] = [
  {
    title: 'Overview',
    items: [
      {
        key: 'quality',
        label: 'Quality',
        href: '/admin',
        icon: 'view-dashboard-outline',
        task: 'P5.5',
      },
    ],
  },
  {
    title: 'Review',
    items: [
      { key: 'queue', label: 'Queue', href: '/admin/review', icon: 'tray-full', task: 'P5.3' },
    ],
  },
  {
    title: 'Catalog',
    items: [
      {
        key: 'companies',
        label: 'Companies',
        href: '/admin/companies',
        icon: 'domain',
        task: 'P5.10',
      },
      { key: 'brands', label: 'Brands', href: '/admin/brands', icon: 'tag-outline', task: 'P5.10' },
      {
        key: 'products',
        label: 'Products',
        href: '/admin/products',
        icon: 'package-variant-closed',
        task: 'P5.10',
      },
      {
        key: 'stores',
        label: 'Stores and prices',
        href: '/admin/stores',
        icon: 'storefront-outline',
        task: 'P5.13',
      },
      {
        key: 'manual-entry',
        label: 'Manual entry',
        href: '/admin/manual-entry',
        icon: 'pencil-plus-outline',
        task: 'P5.14',
      },
    ],
  },
  {
    title: 'Pipeline',
    items: [
      {
        key: 'runs',
        label: 'Runs',
        href: '/admin/runs',
        icon: 'play-circle-outline',
        task: 'P5.8',
      },
      {
        key: 'sources',
        label: 'Sources',
        href: '/admin/sources',
        icon: 'database-outline',
        task: 'P5.9',
      },
    ],
  },
];

export const ADMIN_NAV_ITEMS = ADMIN_NAV.flatMap((s) => s.items);

/** The nav item a pathname belongs to: the longest matching href, so /admin/brands/x is Brands. */
export function activeNavItem(pathname: string): NavItem | undefined {
  const path = pathname.replace(/\/+$/, '') || '/';
  return [...ADMIN_NAV_ITEMS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((i) => path === i.href || path.startsWith(`${i.href}/`));
}
