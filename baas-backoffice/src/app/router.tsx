import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppShell } from '@/layout/app-shell';
import { RequireAuth, RequireRoutePermission, RequireAnyRoutePermission } from './guards';
import { Login } from '@/features/auth/login';
import { AuthCallback } from '@/features/auth/callback';
import { Dashboard } from '@/features/dashboard/dashboard';
import { CustomersList } from '@/features/customers/customers-list';
import { CustomerDetail } from '@/features/customers/customer-detail';
import { AccountsList } from '@/features/accounts/accounts-list';
import { AccountDetail } from '@/features/accounts/account-detail';
import { ApprovalsInbox } from '@/features/approvals/approvals-inbox';
import { ApprovalDetail } from '@/features/approvals/approval-detail';
import { MakerCheckerConfig } from '@/features/approvals/maker-checker-config';
import { PERMISSIONS } from '@/lib/rbac';

// Exported so a test can mount these standalone with createMemoryRouter.
// Absolute paths resolve both on their own and when spread under the pathless
// AppShell layout route.
export const customerRoutes: RouteObject[] = [
  {
    path: '/customers',
    element: (
      <RequireRoutePermission code={PERMISSIONS.READ_CUSTOMER}>
        <CustomersList />
      </RequireRoutePermission>
    ),
  },
  {
    path: '/customers/:id',
    element: (
      <RequireRoutePermission code={PERMISSIONS.READ_CUSTOMER}>
        <CustomerDetail />
      </RequireRoutePermission>
    ),
  },
];

export const accountRoutes: RouteObject[] = [
  {
    path: '/accounts',
    element: (
      <RequireRoutePermission code={PERMISSIONS.READ_ACCOUNT}>
        <AccountsList />
      </RequireRoutePermission>
    ),
  },
  {
    path: '/accounts/:id',
    element: (
      <RequireRoutePermission code={PERMISSIONS.READ_ACCOUNT}>
        <AccountDetail />
      </RequireRoutePermission>
    ),
  },
];

export const approvalRoutes: RouteObject[] = [
  {
    path: '/approvals',
    element: (
      <RequireAnyRoutePermission codes={[PERMISSIONS.APPROVE_ACCOUNT, PERMISSIONS.MANAGE_MAKER_CHECKER]}>
        <ApprovalsInbox />
      </RequireAnyRoutePermission>
    ),
  },
  {
    path: '/approvals/config',
    element: (
      <RequireRoutePermission code={PERMISSIONS.MANAGE_MAKER_CHECKER}>
        <MakerCheckerConfig />
      </RequireRoutePermission>
    ),
  },
  {
    path: '/approvals/:taskId',
    element: (
      <RequireAnyRoutePermission codes={[PERMISSIONS.APPROVE_ACCOUNT, PERMISSIONS.MANAGE_MAKER_CHECKER]}>
        <ApprovalDetail />
      </RequireAnyRoutePermission>
    ),
  },
];

export const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/auth/callback', element: <AuthCallback /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [{ index: true, element: <Dashboard /> }, ...customerRoutes, ...accountRoutes, ...approvalRoutes],
      },
    ],
  },
]);
