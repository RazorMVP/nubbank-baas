import {
  LayoutDashboard, Users, Wallet, PiggyBank, Landmark, ArrowLeftRight,
  Banknote, Receipt, BookOpenCheck, FileBarChart, ShieldCheck, Building2,
  KeyRound, ScrollText, ClipboardCheck, SlidersHorizontal, type LucideIcon,
} from 'lucide-react';
import { hasPermission, hasAnyPermission, PERMISSIONS } from '@/lib/rbac';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** undefined → always visible (e.g. Dashboard). */
  requiredPermission?: string;
  /** any-of gate — item visible when the operator holds at least one of these. */
  requiredAnyPermission?: readonly string[];
  /** keys a live badge component rendered next to the label (see sidebar). */
  badgeKey?: string;
}
export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard }],
  },
  {
    title: 'Approvals',
    items: [
      { label: 'Approvals', to: '/approvals', icon: ClipboardCheck,
        requiredAnyPermission: [PERMISSIONS.APPROVE_ACCOUNT, PERMISSIONS.MANAGE_MAKER_CHECKER], badgeKey: 'approvals' },
      { label: 'Maker-Checker Config', to: '/approvals/config', icon: SlidersHorizontal,
        requiredPermission: PERMISSIONS.MANAGE_MAKER_CHECKER },
    ],
  },
  {
    title: 'Banking',
    items: [
      { label: 'Customers', to: '/customers', icon: Users, requiredPermission: PERMISSIONS.READ_CUSTOMER },
      { label: 'Accounts', to: '/accounts', icon: Wallet, requiredPermission: PERMISSIONS.READ_ACCOUNT },
      { label: 'Deposits', to: '/deposits', icon: PiggyBank, requiredPermission: PERMISSIONS.READ_ACCOUNT },
      { label: 'Loans', to: '/loans', icon: Landmark, requiredPermission: PERMISSIONS.READ_LOAN },
      { label: 'Payments', to: '/payments', icon: ArrowLeftRight, requiredPermission: PERMISSIONS.INITIATE_PAYMENT },
      { label: 'Teller / Cash', to: '/teller', icon: Banknote, requiredPermission: PERMISSIONS.DEPOSIT },
      { label: 'Charges', to: '/charges', icon: Receipt, requiredPermission: PERMISSIONS.READ_ACCOUNT },
    ],
  },
  {
    title: 'Finance',
    items: [
      { label: 'Accounting', to: '/accounting', icon: BookOpenCheck, requiredPermission: PERMISSIONS.RUN_REPORT },
      { label: 'Reports', to: '/reports', icon: FileBarChart, requiredPermission: PERMISSIONS.RUN_REPORT },
      { label: 'Compliance', to: '/compliance', icon: ShieldCheck, requiredPermission: PERMISSIONS.RUN_REPORT },
    ],
  },
  {
    title: 'Admin',
    items: [
      { label: 'Offices / Staff', to: '/offices', icon: Building2, requiredPermission: PERMISSIONS.UPDATE_CUSTOMER },
      { label: 'Roles', to: '/roles', icon: KeyRound, requiredPermission: PERMISSIONS.UPDATE_CUSTOMER },
      { label: 'Audit', to: '/audit', icon: ScrollText, requiredPermission: PERMISSIONS.RUN_REPORT },
    ],
  },
];

export function visibleNav(authorities: readonly string[]): NavGroup[] {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) =>
      hasPermission(authorities, i.requiredPermission) &&
      (!i.requiredAnyPermission || hasAnyPermission(authorities, i.requiredAnyPermission)),
    ),
  })).filter((g) => g.items.length > 0);
}
