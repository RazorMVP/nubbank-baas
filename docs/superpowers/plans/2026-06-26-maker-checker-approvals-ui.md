# Maker-Checker Approvals Inbox (Backoffice UI) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a bank-operator **Approvals inbox** to `baas-backoffice` that lists maker-checker tasks, shows a task's live validity, lets an operator approve/reject, configures per-command guarding, and proactively/reactively handles the operator-can't-be-a-maker case on account open.

**Architecture:** A new `features/approvals/` slice mirroring `features/accounts/`: TanStack Query hooks over the Spec B `/baas/v1/maker-checker/**` endpoints, a generic command-renderer registry (`ACCOUNT_OPEN` summary + JSON fallback), screens built from the shared `DataTable`/`CommandModal`/`StatusBadge`/`PageHeader`/`FormField`, a top-level "Approvals" nav item with a pending-count badge, and OR-capable route/nav permission gates.

**Tech Stack:** React 19, Vite, TypeScript, `@tanstack/react-query` v5, `openapi-fetch`, `react-router-dom`, `react-hook-form` + `zod`, `sonner` toasts, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-06-26-maker-checker-approvals-ui-design.md` — read it first.

## Global Constraints

- **Base dir for all paths:** `baas-backoffice/`. NEVER touch `/Users/razormvp/CoreBanking`.
- **Typed client escape hatch:** the `/baas/v1/maker-checker/**` paths are NOT in the generated `src/api/schema.d.ts`. Call them with the **`as never` path-cast** pattern (exactly like `useAccountTransition`): `client.GET('/baas/v1/maker-checker/tasks' as never, { params: { query } } as never)`. Do NOT run `npm run gen:api` (needs a live engine).
- **Errors:** a 4xx envelope makes `unwrapResult` throw `ApiError` (`Error` subclass) with flat fields `.code`, `.message`, `.field`, `.docsUrl`, `.httpStatus`. Read `err.code` / `err.httpStatus` — there is NO `.errors[]` on the thrown object.
- **Toasts:** success is **implicit** (modal closes + query invalidation refetches) — do NOT add `toast.success`. Failures auto-toast globally via `MutationCache.onError → toast.error(toToastMessage(error))`; customize a message by mapping its `code` inside `toToastMessage` (`src/api/query.ts`), never a per-mutation `onError` (double-toast).
- **`StatusBadge` variants:** `'success' | 'warning' | 'danger' | 'info' | 'neutral'` (it is `danger`, not `error`).
- **`DataTable`:** props are `{ columns, data, emptyMessage }`. No row-click/row-key — navigation is a `<Link>` inside a column `cell`. Columns built with `createColumnHelper<Row>()` + `col.display({ id, header, cell })`.
- **`FormField`:** `{ label, error?, children }` — clones ONE input child; no `required`/textarea props.
- **`CommandModal<T>`:** `{ open, onOpenChange, title, schema (Zod), defaultValues, onSubmit, submitLabel?, children:(form)=>ReactNode }`. Cancel is built in; async-submit errors propagate to the global toast.
- **Auth:** `useAuth()` returns an `AuthProvider` with `getAuthorities(): string[]`, `getUser()`, `isAuthenticated()`, `isReady()`. It does **NOT** expose environment/tier/org — no client-side PRODUCTION signal exists.
- **Query keys:** `qk.list(domain, params?)` → `[domain,'list',params]`; `qk.detail(domain, id)` → `[domain,'detail',id]`. Use domain `'maker-checker'`. Invalidate lists with the raw literal `['maker-checker','list']` (prefix match), details with `qk.detail('maker-checker', id)`.
- **Commands:** run one test file `npx vitest run <path>`; whole suite `npm test`; typecheck `npm run typecheck` (`tsc -b` — there is NO ESLint). Run from `baas-backoffice/`.
- **Tests:** no shared `renderWithProviders` — each test inlines its wrapper. Copy `accounts-list.test.tsx`'s `wrap()` (Auth+Api+Query+Router) for component tests and `use-accounts.test.tsx`'s `makeWrapper()` (Api+Query) for hook tests. API client = a plain object of `vi.fn()`s passed as `client as never`.
- **Icons:** from `lucide-react`.

---

### Task 1: Data layer — `use-approvals.ts` (hooks, types, config-403-tolerance, pending count)

**Files:**
- Create: `baas-backoffice/src/features/approvals/use-approvals.ts`
- Test: `baas-backoffice/src/features/approvals/use-approvals.test.tsx`

**Interfaces:**
- Consumes: `useApiClient` (`@/api/context`), `qk`/`toToastMessage` (`@/api/query`), `unwrapResult`, `ApiError` (`@/api/envelope`).
- Produces (later tasks rely on these EXACT names/types):
  - types `TaskStatus`, `ApprovalTask`, `ApprovalTaskDetail`, `MakerCheckerConfig`
  - `useApprovalTasks(filter: { status?: TaskStatus; type?: string }) → UseQueryResult<ApprovalTask[]>`
  - `useApprovalTask(id: string) → UseQueryResult<ApprovalTaskDetail>`
  - `useApproveTask(id: string) → UseMutationResult<ApprovalTask, unknown, void>`
  - `useRejectTask(id: string) → UseMutationResult<ApprovalTask, unknown, { reason: string }>`
  - `useMakerCheckerConfig() → UseQueryResult<MakerCheckerConfig[]>` (resolves `[]` on 403)
  - `useUpdateMakerCheckerConfig() → UseMutationResult<MakerCheckerConfig, unknown, { commandType: string; enabled: boolean }>`
  - `usePendingApprovalsCount() → number`

- [ ] **Step 1: Write the failing test**

`baas-backoffice/src/features/approvals/use-approvals.test.tsx`:

```tsx
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import {
  useApprovalTasks, useApprovalTask, useApproveTask, useRejectTask,
  useMakerCheckerConfig, useUpdateMakerCheckerConfig, usePendingApprovalsCount,
} from './use-approvals';

function makeWrapper(result: unknown) {
  const client = { GET: vi.fn(async () => result), POST: vi.fn(async () => result), PUT: vi.fn(async () => result) };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ApiClientProvider client={client as never}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </ApiClientProvider>
  );
  return { Wrapper, client };
}
const ok = (data: unknown) => ({
  data: { data, meta: { requestId: 'r', timestamp: 't' }, errors: null },
  error: undefined, response: new Response(null, { status: 200 }),
});
const errEnv = (status: number, code: string) => ({
  data: undefined,
  error: { data: null, meta: null, errors: [{ code, message: 'x', field: null, docsUrl: null }] },
  response: new Response(null, { status }),
});
const TASK = {
  id: 't1', commandType: 'ACCOUNT_OPEN', status: 'PENDING', madeBy: 'm1', madeAt: '2026-06-26T10:00:00Z',
  checkedBy: null, checkedAt: null, resultId: null, rejectReason: null,
};

describe('use-approvals', () => {
  it('useApprovalTasks lists tasks and sends only defined filter params', async () => {
    const { Wrapper, client } = makeWrapper(ok([TASK]));
    const { result } = renderHook(() => useApprovalTasks({ status: 'PENDING' }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].id).toBe('t1');
    expect(client.GET).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks', { params: { query: { status: 'PENDING' } } });
  });

  it('useApprovalTask returns detail with validity fields', async () => {
    const { Wrapper } = makeWrapper(ok({ ...TASK, payload: '{"customerId":"c1"}', valid: false, wouldFailBecause: 'gone' }));
    const { result } = renderHook(() => useApprovalTask('t1'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.valid).toBe(false);
    expect(result.current.data?.wouldFailBecause).toBe('gone');
  });

  it('useApproveTask POSTs to the approve path', async () => {
    const { Wrapper, client } = makeWrapper(ok({ ...TASK, status: 'APPROVED' }));
    const { result } = renderHook(() => useApproveTask('t1'), { wrapper: Wrapper });
    await result.current.mutateAsync();
    expect(client.POST).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks/t1/approve', {});
  });

  it('useRejectTask POSTs the reason', async () => {
    const { Wrapper, client } = makeWrapper(ok({ ...TASK, status: 'REJECTED' }));
    const { result } = renderHook(() => useRejectTask('t1'), { wrapper: Wrapper });
    await result.current.mutateAsync({ reason: 'nope' });
    expect(client.POST).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks/t1/reject', { body: { reason: 'nope' } });
  });

  it('useMakerCheckerConfig resolves [] on 403 instead of throwing', async () => {
    const { Wrapper } = makeWrapper(errEnv(403, 'ERR_FORBIDDEN'));
    const { result } = renderHook(() => useMakerCheckerConfig(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
  });

  it('useUpdateMakerCheckerConfig PUTs the body', async () => {
    const { Wrapper, client } = makeWrapper(ok({ commandType: 'ACCOUNT_OPEN', enabled: true }));
    const { result } = renderHook(() => useUpdateMakerCheckerConfig(), { wrapper: Wrapper });
    await result.current.mutateAsync({ commandType: 'ACCOUNT_OPEN', enabled: true });
    expect(client.PUT).toHaveBeenCalledWith('/baas/v1/maker-checker/config', { body: { commandType: 'ACCOUNT_OPEN', enabled: true } });
  });

  it('usePendingApprovalsCount returns the pending list length', async () => {
    const { Wrapper } = makeWrapper(ok([TASK, { ...TASK, id: 't2' }]));
    const { result } = renderHook(() => usePendingApprovalsCount(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current).toBe(2));
  });
});
```

- [ ] **Step 2: Run it — expect FAIL**

Run: `cd baas-backoffice && npx vitest run src/features/approvals/use-approvals.test.tsx`
Expected: FAIL (module `./use-approvals` does not exist).

- [ ] **Step 3: Implement `use-approvals.ts`**

```ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@/api/context';
import { qk } from '@/api/query';
import { unwrapResult, ApiError } from '@/api/envelope';

export type TaskStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

// Mirrors backend TaskResponse.
export interface ApprovalTask {
  id: string;
  commandType: string;
  status: TaskStatus;
  madeBy: string;
  madeAt: string;
  checkedBy: string | null;
  checkedAt: string | null;
  resultId: string | null;
  rejectReason: string | null;
}

// Mirrors backend TaskDetailResponse (adds payload + live validity).
export interface ApprovalTaskDetail extends ApprovalTask {
  payload: string;
  valid: boolean;
  wouldFailBecause: string | null;
}

// Mirrors backend ConfigResponse.
export interface MakerCheckerConfig {
  commandType: string;
  enabled: boolean;
}

const DOMAIN = 'maker-checker';

export function useApprovalTasks(filter: { status?: TaskStatus; type?: string }) {
  const client = useApiClient();
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.type) query.type = filter.type;
  return useQuery<ApprovalTask[]>({
    queryKey: qk.list(DOMAIN, query),
    queryFn: async () => {
      const result = await client.GET('/baas/v1/maker-checker/tasks' as never, { params: { query } } as never);
      return unwrapResult<ApprovalTask[]>(result);
    },
  });
}

export function useApprovalTask(id: string) {
  const client = useApiClient();
  return useQuery<ApprovalTaskDetail>({
    queryKey: qk.detail(DOMAIN, id),
    queryFn: async () => {
      const result = await client.GET('/baas/v1/maker-checker/tasks/{id}' as never,
        { params: { path: { id } } } as never);
      return unwrapResult<ApprovalTaskDetail>(result);
    },
  });
}

export function useApproveTask(id: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await client.POST('/baas/v1/maker-checker/tasks/{id}/approve' as never,
        { params: { path: { id } } } as never);
      return unwrapResult<ApprovalTask>(result);
    },
    onSuccess: () => invalidateTask(qc, id),
  });
}

export function useRejectTask(id: string) {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ reason }: { reason: string }) => {
      const result = await client.POST('/baas/v1/maker-checker/tasks/{id}/reject' as never,
        { params: { path: { id } }, body: { reason } } as never);
      return unwrapResult<ApprovalTask>(result);
    },
    onSuccess: () => invalidateTask(qc, id),
  });
}

export function useMakerCheckerConfig() {
  const client = useApiClient();
  return useQuery<MakerCheckerConfig[]>({
    queryKey: [DOMAIN, 'config'],
    queryFn: async () => {
      try {
        const result = await client.GET('/baas/v1/maker-checker/config' as never, {} as never);
        return unwrapResult<MakerCheckerConfig[]>(result);
      } catch (e) {
        // GET /config is admin-gated; a non-admin operator (reached via the accounts
        // guard-check) gets 403 → treat as "no config visible / not guarded".
        if (e instanceof ApiError && e.httpStatus === 403) return [];
        throw e;
      }
    },
  });
}

export function useUpdateMakerCheckerConfig() {
  const client = useApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ commandType, enabled }: { commandType: string; enabled: boolean }) => {
      const result = await client.PUT('/baas/v1/maker-checker/config' as never,
        { body: { commandType, enabled } } as never);
      return unwrapResult<MakerCheckerConfig>(result);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [DOMAIN, 'config'] }),
  });
}

// Badge count reuses the PENDING list query (same key ⇒ deduped with the inbox) plus a poll.
export function usePendingApprovalsCount(): number {
  const client = useApiClient();
  const q = useQuery<ApprovalTask[]>({
    queryKey: qk.list(DOMAIN, { status: 'PENDING' }),
    queryFn: async () => {
      const result = await client.GET('/baas/v1/maker-checker/tasks' as never,
        { params: { query: { status: 'PENDING' } } } as never);
      return unwrapResult<ApprovalTask[]>(result);
    },
    refetchInterval: 45_000,
  });
  return q.data?.length ?? 0;
}

function invalidateTask(qc: ReturnType<typeof useQueryClient>, id: string): void {
  qc.invalidateQueries({ queryKey: [DOMAIN, 'list'] });
  qc.invalidateQueries({ queryKey: qk.detail(DOMAIN, id) });
}
```

- [ ] **Step 4: Run it — expect PASS** (`npx vitest run src/features/approvals/use-approvals.test.tsx`). Then `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/features/approvals/use-approvals.ts baas-backoffice/src/features/approvals/use-approvals.test.tsx
git commit -m "feat(backoffice): maker-checker approvals data hooks"
```

---

### Task 2: RBAC additions + `RequireAnyRoutePermission` guard

**Files:**
- Modify: `baas-backoffice/src/lib/rbac.ts`
- Modify: `baas-backoffice/.env.example`
- Modify: `baas-backoffice/src/app/guards.tsx`
- Test: `baas-backoffice/src/lib/rbac.test.ts`
- Test: `baas-backoffice/src/app/guards.test.tsx` (extend existing)

**Interfaces:**
- Produces: `PERMISSIONS.APPROVE_ACCOUNT`, `PERMISSIONS.MANAGE_MAKER_CHECKER`; `hasAnyPermission(authorities, codes) → boolean`; `RequireAnyRoutePermission({ codes: string[], children })`.

- [ ] **Step 1: Write the failing test** — append to `baas-backoffice/src/lib/rbac.test.ts` (create if absent):

```ts
import { describe, it, expect } from 'vitest';
import { PERMISSIONS, hasAnyPermission } from './rbac';

describe('rbac maker-checker', () => {
  it('exposes the new permission codes', () => {
    expect(PERMISSIONS.APPROVE_ACCOUNT).toBe('APPROVE_ACCOUNT');
    expect(PERMISSIONS.MANAGE_MAKER_CHECKER).toBe('MANAGE_MAKER_CHECKER');
  });
  it('hasAnyPermission is true if any code is held, false if none, true if list empty', () => {
    expect(hasAnyPermission(['APPROVE_ACCOUNT'], ['APPROVE_ACCOUNT', 'MANAGE_MAKER_CHECKER'])).toBe(true);
    expect(hasAnyPermission(['READ_ACCOUNT'], ['APPROVE_ACCOUNT', 'MANAGE_MAKER_CHECKER'])).toBe(false);
    expect(hasAnyPermission([], [])).toBe(true);
  });
});
```

And append to `baas-backoffice/src/app/guards.test.tsx` a case for the new guard (mirror the existing `setup()` in that file):

```tsx
// (add inside the existing describe, reusing the file's AuthContextProvider/MemoryRouter pattern)
it('RequireAnyRoutePermission admits either code and 403s with neither', () => {
  const renderAt = (authorities: string[]) =>
    render(
      <AuthContextProvider provider={createDevAuthProvider({ token: 't', authorities, user: null })}>
        <MemoryRouter initialEntries={['/x']}>
          <Routes>
            <Route path="/x" element={
              <RequireAnyRoutePermission codes={['APPROVE_ACCOUNT', 'MANAGE_MAKER_CHECKER']}>
                <div>any-content</div>
              </RequireAnyRoutePermission>
            } />
          </Routes>
        </MemoryRouter>
      </AuthContextProvider>,
    );
  const a = renderAt(['MANAGE_MAKER_CHECKER']);
  expect(a.getByText('any-content')).toBeInTheDocument();
  a.unmount();
  const b = renderAt(['READ_ACCOUNT']);
  expect(b.getByText(/not permitted/i)).toBeInTheDocument();
});
```

Add `RequireAnyRoutePermission` to that file's imports from `'./guards'`.

- [ ] **Step 2: Run — expect FAIL** (`npx vitest run src/lib/rbac.test.ts src/app/guards.test.tsx`).
- [ ] **Step 3: Implement.**

In `src/lib/rbac.ts` add to the `PERMISSIONS` object (after `RUN_REPORT`):
```ts
  // Spec B (V8 migration) — maker-checker.
  APPROVE_ACCOUNT: 'APPROVE_ACCOUNT',
  MANAGE_MAKER_CHECKER: 'MANAGE_MAKER_CHECKER',
```
and add the helper (below `hasPermission`):
```ts
export function hasAnyPermission(
  authorities: readonly string[],
  required: readonly string[],
): boolean {
  return required.length === 0 || required.some((c) => authorities.includes(c));
}
```

In `.env.example` append `,APPROVE_ACCOUNT,MANAGE_MAKER_CHECKER` to the `VITE_DEV_AUTHORITIES=...` line.

In `src/app/guards.tsx` add (mirroring `RequireRoutePermission`, importing `hasAnyPermission`):
```ts
import { hasPermission, hasAnyPermission } from '@/lib/rbac';
```
```tsx
export function RequireAnyRoutePermission({
  codes,
  children,
}: {
  codes: string[];
  children: ReactNode;
}) {
  const auth = useAuth();
  if (hasAnyPermission(auth.getAuthorities(), codes)) return <>{children}</>;
  return (
    <div className="grid place-items-center py-24 text-center">
      <div>
        <h2 className="text-lg font-semibold">Not permitted</h2>
        <p className="text-sm text-muted">You don't have access to this area.</p>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run — expect PASS** + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/lib/rbac.ts baas-backoffice/src/lib/rbac.test.ts baas-backoffice/.env.example baas-backoffice/src/app/guards.tsx baas-backoffice/src/app/guards.test.tsx
git commit -m "feat(backoffice): APPROVE_ACCOUNT/MANAGE_MAKER_CHECKER perms + RequireAnyRoutePermission"
```

---

### Task 3: Task status badge + command-renderer registry

**Files:**
- Create: `baas-backoffice/src/features/approvals/task-status-badge.tsx`
- Create: `baas-backoffice/src/features/approvals/command-renderers.tsx`
- Test: `baas-backoffice/src/features/approvals/task-status-badge.test.tsx`
- Test: `baas-backoffice/src/features/approvals/command-renderers.test.tsx`

**Interfaces:**
- Consumes: `TaskStatus` (Task 1), `StatusBadge`/`StatusVariant`, `humanizeStatus`/`formatMoney` (`@/lib/format`).
- Produces: `<TaskStatusBadge status={TaskStatus} />`; `renderCommandLabel(commandType: string): string`; `<CommandSummary commandType={string} payload={string} />`.

- [ ] **Step 1: Write failing tests**

`task-status-badge.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { TaskStatusBadge } from './task-status-badge';

describe('TaskStatusBadge', () => {
  it('renders a humanized label for each status', () => {
    render(<TaskStatusBadge status="PENDING" />);
    expect(screen.getByText(/pending/i)).toBeInTheDocument();
  });
});
```

`command-renderers.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { renderCommandLabel, CommandSummary } from './command-renderers';

describe('command-renderers', () => {
  it('labels ACCOUNT_OPEN and falls back to the raw type', () => {
    expect(renderCommandLabel('ACCOUNT_OPEN')).toBe('Open account');
    expect(renderCommandLabel('WIRE_TRANSFER')).toBe('WIRE_TRANSFER');
  });
  it('summarizes ACCOUNT_OPEN payload fields', () => {
    render(<CommandSummary commandType="ACCOUNT_OPEN"
      payload='{"customerId":"c1","accountTypeLabel":"Savings","currencyCode":"NGN","openingDeposit":2500}' />);
    expect(screen.getByText('Savings')).toBeInTheDocument();
    expect(screen.getByText(/c1/)).toBeInTheDocument();
  });
  it('falls back to formatted JSON for unknown commands', () => {
    render(<CommandSummary commandType="WIRE_TRANSFER" payload='{"amount":10}' />);
    expect(screen.getByText(/"amount": 10/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement.**

`task-status-badge.tsx`:
```tsx
import { StatusBadge, type StatusVariant } from '@/components/status-badge';
import { humanizeStatus } from '@/lib/format';
import type { TaskStatus } from './use-approvals';

const VARIANT: Record<TaskStatus, StatusVariant> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <StatusBadge label={humanizeStatus(status)} variant={VARIANT[status]} />;
}
```

`command-renderers.tsx`:
```tsx
import { formatMoney } from '@/lib/format';

interface CommandRenderer {
  label: string;
  Summary: (props: { payload: Record<string, unknown> }) => JSX.Element;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between border-b border-border/50 py-1.5 text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  );
}

const ACCOUNT_OPEN: CommandRenderer = {
  label: 'Open account',
  Summary: ({ payload }) => {
    const currency = typeof payload.currencyCode === 'string' ? payload.currencyCode : 'NGN';
    const deposit = typeof payload.openingDeposit === 'number' ? payload.openingDeposit : null;
    return (
      <div>
        <Field label="Customer">{String(payload.customerId ?? '—')}</Field>
        <Field label="Account type">{String(payload.accountTypeLabel ?? '—')}</Field>
        <Field label="Currency">{currency}</Field>
        <Field label="Opening deposit">{deposit == null ? '—' : formatMoney(deposit, currency)}</Field>
      </div>
    );
  },
};

const REGISTRY: Record<string, CommandRenderer> = { ACCOUNT_OPEN };

export function renderCommandLabel(commandType: string): string {
  return REGISTRY[commandType]?.label ?? commandType;
}

export function CommandSummary({ commandType, payload }: { commandType: string; payload: string }) {
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(payload) as Record<string, unknown>; } catch { /* fall through to JSON view */ }
  const renderer = REGISTRY[commandType];
  if (renderer) return <renderer.Summary payload={parsed} />;
  return <pre className="overflow-x-auto rounded bg-border/20 p-3 text-xs">{JSON.stringify(parsed, null, 2)}</pre>;
}
```

- [ ] **Step 4: Run — expect PASS** + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/features/approvals/task-status-badge.tsx baas-backoffice/src/features/approvals/command-renderers.tsx baas-backoffice/src/features/approvals/task-status-badge.test.tsx baas-backoffice/src/features/approvals/command-renderers.test.tsx
git commit -m "feat(backoffice): approval status badge + command-renderer registry"
```

---

### Task 4: Approve/Reject action modal

**Files:**
- Create: `baas-backoffice/src/features/approvals/approval-action-modal.tsx`
- Test: `baas-backoffice/src/features/approvals/approval-action-modal.test.tsx`

**Interfaces:**
- Consumes: `CommandModal`, `FormField`, `Input` (`@/components/ui/input`).
- Produces: `<ApprovalActionModal open command={'approve'|'reject'} onOpenChange onConfirm={(reason?: string) => void | Promise<void>} />`.

- [ ] **Step 1: Write the failing test**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { ApprovalActionModal } from './approval-action-modal';

describe('ApprovalActionModal', () => {
  it('approve: confirms with no reason', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ApprovalActionModal open command="approve" onOpenChange={() => {}} onConfirm={onConfirm} />);
    expect(screen.getByRole('heading', { name: /approve/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    expect(onConfirm).toHaveBeenCalledWith(undefined);
  });

  it('reject: requires a reason then submits it', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ApprovalActionModal open command="reject" onOpenChange={() => {}} onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: /reject/i }));
    expect(await screen.findByText(/reason is required/i)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/reason/i), 'stale data');
    await userEvent.click(screen.getByRole('button', { name: /reject/i }));
    expect(onConfirm).toHaveBeenCalledWith('stale data');
  });
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** (approve uses an empty schema; reject captures a required reason):

```tsx
import { z } from 'zod';
import { CommandModal } from '@/components/command-modal';
import { FormField } from '@/components/form-field';
import { Input } from '@/components/ui/input';

export type ApprovalCommand = 'approve' | 'reject';

const approveSchema = z.object({});
const rejectSchema = z.object({ reason: z.string().trim().min(1, 'Reason is required') });

export function ApprovalActionModal({
  open,
  command,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  command: ApprovalCommand;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason?: string) => void | Promise<void>;
}) {
  if (command === 'reject') {
    return (
      <CommandModal
        open={open}
        onOpenChange={onOpenChange}
        title="Reject task"
        submitLabel="Reject"
        schema={rejectSchema}
        defaultValues={{ reason: '' }}
        onSubmit={async (v) => { await onConfirm(v.reason); }}
      >
        {(form) => (
          <FormField label="Reason" error={form.formState.errors.reason?.message}>
            <Input {...form.register('reason')} />
          </FormField>
        )}
      </CommandModal>
    );
  }
  return (
    <CommandModal
      open={open}
      onOpenChange={onOpenChange}
      title="Approve task"
      submitLabel="Approve"
      schema={approveSchema}
      defaultValues={{}}
      onSubmit={async () => { await onConfirm(undefined); }}
    >
      {() => (
        <p className="text-sm text-muted">
          Approving replays the command against current data and creates the resource, attributed to the maker.
        </p>
      )}
    </CommandModal>
  );
}
```

- [ ] **Step 4: Run — expect PASS** + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/features/approvals/approval-action-modal.tsx baas-backoffice/src/features/approvals/approval-action-modal.test.tsx
git commit -m "feat(backoffice): approval approve/reject action modal"
```

---

### Task 5: Approvals inbox screen

**Files:**
- Create: `baas-backoffice/src/features/approvals/approvals-inbox.tsx`
- Test: `baas-backoffice/src/features/approvals/approvals-inbox.test.tsx`

**Interfaces:**
- Consumes: `useApprovalTasks`, `ApprovalTask`, `TaskStatus` (Task 1); `TaskStatusBadge`, `renderCommandLabel` (Task 3); `DataTable`, `PageHeader`.
- Produces: `export function ApprovalsInbox()`.

- [ ] **Step 1: Write the failing test** (mirror `accounts-list.test.tsx`'s `wrap()` — Auth+Api+Query+Router):

```tsx
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import { AuthContextProvider } from '@/auth/context';
import { createDevAuthProvider } from '@/auth/dev-provider';
import { ApprovalsInbox } from './approvals-inbox';

function wrap(getResult: unknown, authorities = ['APPROVE_ACCOUNT']) {
  const client = { GET: vi.fn(async () => getResult), POST: vi.fn(), PUT: vi.fn() } as never;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = createDevAuthProvider({ token: 't', authorities, user: null });
  return ({ children }: { children: ReactNode }) => (
    <AuthContextProvider provider={auth}>
      <ApiClientProvider client={client}>
        <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
      </ApiClientProvider>
    </AuthContextProvider>
  );
}
const ok = (data: unknown) => ({
  data: { data, meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }),
});
const TASK = {
  id: 't1', commandType: 'ACCOUNT_OPEN', status: 'PENDING', madeBy: 'maker-1',
  madeAt: '2026-06-26T10:00:00Z', checkedBy: null, checkedAt: null, resultId: null, rejectReason: null,
};

describe('ApprovalsInbox', () => {
  it('renders task rows with a command label and status badge', async () => {
    render(<ApprovalsInbox />, { wrapper: wrap(ok([TASK])) });
    expect(await screen.findByRole('heading', { name: /approvals/i })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /open account/i })).toBeInTheDocument();
    expect(screen.getByText(/pending/i)).toBeInTheDocument();
  });
  it('shows an empty message when there are no tasks', async () => {
    render(<ApprovalsInbox />, { wrapper: wrap(ok([])) });
    expect(await screen.findByText(/no approvals/i)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement.**

```tsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { PageHeader } from '@/components/page-header';
import { DataTable } from '@/components/data-table';
import { useApprovalTasks, type ApprovalTask, type TaskStatus } from './use-approvals';
import { TaskStatusBadge } from './task-status-badge';
import { renderCommandLabel } from './command-renderers';

const STATUSES: TaskStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
const col = createColumnHelper<ApprovalTask>();
const columns = [
  col.display({
    id: 'command',
    header: 'Command',
    cell: (ctx) => (
      <Link to={`/approvals/${ctx.row.original.id}`} className="font-medium text-brand-primary">
        {renderCommandLabel(ctx.row.original.commandType)}
      </Link>
    ),
  }),
  col.display({ id: 'status', header: 'Status', cell: (ctx) => <TaskStatusBadge status={ctx.row.original.status} /> }),
  col.display({ id: 'maker', header: 'Maker', cell: (ctx) => <span className="font-mono text-xs">{ctx.row.original.madeBy}</span> }),
  col.display({ id: 'submitted', header: 'Submitted', cell: (ctx) => new Date(ctx.row.original.madeAt).toLocaleString() }),
];

export function ApprovalsInbox() {
  const [status, setStatus] = useState<TaskStatus | ''>('PENDING');
  const query = useApprovalTasks({ status: status || undefined });
  return (
    <div className="space-y-4">
      <PageHeader title="Approvals" />
      <select
        aria-label="Filter by status"
        className="h-9 rounded-[var(--radius-control)] border border-border px-3 text-sm"
        value={status}
        onChange={(e) => setStatus(e.target.value as TaskStatus | '')}
      >
        <option value="">All</option>
        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      {query.isError ? (
        <p className="px-4 py-10 text-center text-sm text-danger">Couldn't load approvals.</p>
      ) : (
        <DataTable
          columns={columns}
          data={query.data ?? []}
          emptyMessage={query.isLoading ? 'Loading…' : 'No approvals'}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run — expect PASS** + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/features/approvals/approvals-inbox.tsx baas-backoffice/src/features/approvals/approvals-inbox.test.tsx
git commit -m "feat(backoffice): approvals inbox screen"
```

---

### Task 6: Task detail screen (live validity + summary + actions)

**Files:**
- Create: `baas-backoffice/src/features/approvals/approval-detail.tsx`
- Test: `baas-backoffice/src/features/approvals/approval-detail.test.tsx`

**Interfaces:**
- Consumes: `useApprovalTask`, `useApproveTask`, `useRejectTask` (Task 1); `TaskStatusBadge`, `CommandSummary`, `renderCommandLabel` (Task 3); `ApprovalActionModal` (Task 4); `RequirePermission`, `PageHeader`, `PERMISSIONS`; `useParams`/`Link` from `react-router-dom`.
- Produces: `export function ApprovalDetail()` (reads `:taskId` from the route).

- [ ] **Step 1: Write the failing test** (route param provided via `MemoryRouter initialEntries` + a `Routes`/`Route`):

```tsx
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import { AuthContextProvider } from '@/auth/context';
import { createDevAuthProvider } from '@/auth/dev-provider';
import { ApprovalDetail } from './approval-detail';

const detail = (over: Record<string, unknown> = {}) => ({
  data: {
    data: {
      id: 't1', commandType: 'ACCOUNT_OPEN', status: 'PENDING', madeBy: 'maker-1',
      madeAt: '2026-06-26T10:00:00Z', checkedBy: null, checkedAt: null, resultId: null, rejectReason: null,
      payload: '{"customerId":"c1","accountTypeLabel":"Savings","currencyCode":"NGN"}',
      valid: true, wouldFailBecause: null, ...over,
    }, meta: null, errors: null,
  }, error: undefined, response: new Response(null, { status: 200 }),
});

function wrap(getResult: unknown, authorities = ['APPROVE_ACCOUNT']) {
  const client = { GET: vi.fn(async () => getResult), POST: vi.fn(async () => getResult), PUT: vi.fn() } as never;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = createDevAuthProvider({ token: 't', authorities, user: null });
  return ({ children }: { children: ReactNode }) => (
    <AuthContextProvider provider={auth}>
      <ApiClientProvider client={client}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/approvals/t1']}>
            <Routes><Route path="/approvals/:taskId" element={children} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>
    </AuthContextProvider>
  );
}

describe('ApprovalDetail', () => {
  it('renders the command summary and a green validity banner', async () => {
    render(<ApprovalDetail />, { wrapper: wrap(detail()) });
    expect(await screen.findByText('Savings')).toBeInTheDocument();
    expect(screen.getByText(/would succeed/i)).toBeInTheDocument();
  });
  it('shows an amber banner with the failure reason', async () => {
    render(<ApprovalDetail />, { wrapper: wrap(detail({ valid: false, wouldFailBecause: 'Customer c1 not found' })) });
    expect(await screen.findByText(/would currently fail/i)).toBeInTheDocument();
    expect(screen.getByText(/customer c1 not found/i)).toBeInTheDocument();
  });
  it('hides Approve/Reject without APPROVE_ACCOUNT', async () => {
    render(<ApprovalDetail />, { wrapper: wrap(detail(), ['READ_ACCOUNT']) });
    expect(await screen.findByText('Savings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
  });
  it('approve opens the modal and confirms', async () => {
    render(<ApprovalDetail />, { wrapper: wrap(detail()) });
    await userEvent.click(await screen.findByRole('button', { name: /^approve$/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^approve$/i })); // modal confirm
    // no throw ⇒ mutation fired; detail refetch keeps rendering
    expect(await screen.findByText('Savings')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement.**

```tsx
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { Button } from '@/components/ui/button';
import { PERMISSIONS } from '@/lib/rbac';
import { useApprovalTask, useApproveTask, useRejectTask } from './use-approvals';
import { TaskStatusBadge } from './task-status-badge';
import { CommandSummary, renderCommandLabel } from './command-renderers';
import { ApprovalActionModal, type ApprovalCommand } from './approval-action-modal';

export function ApprovalDetail() {
  const { taskId = '' } = useParams();
  const query = useApprovalTask(taskId);
  const approve = useApproveTask(taskId);
  const reject = useRejectTask(taskId);
  const [action, setAction] = useState<ApprovalCommand | null>(null);

  if (query.isError) return <p className="px-4 py-10 text-center text-sm text-danger">Couldn't load this task.</p>;
  if (!query.data) return <p className="px-4 py-10 text-center text-sm text-muted">Loading…</p>;
  const task = query.data;
  const isPending = task.status === 'PENDING';

  return (
    <div className="space-y-4">
      <PageHeader
        title={renderCommandLabel(task.commandType)}
        action={<Link to="/approvals" className="text-sm text-brand-primary">← Back to Approvals</Link>}
      />
      <div className="flex items-center gap-3">
        <TaskStatusBadge status={task.status} />
        {isPending && (
          task.valid
            ? <span className="text-sm text-success">✓ Would succeed if approved now</span>
            : <span className="text-sm text-warning">⚠ Would currently fail: {task.wouldFailBecause}</span>
        )}
      </div>

      <section className="rounded-[var(--radius-control)] border border-border p-4">
        <CommandSummary commandType={task.commandType} payload={task.payload} />
      </section>

      <section className="rounded-[var(--radius-control)] border border-border p-4 text-sm">
        <p><span className="text-muted">Maker: </span><span className="font-mono text-xs">{task.madeBy}</span></p>
        <p><span className="text-muted">Submitted: </span>{new Date(task.madeAt).toLocaleString()}</p>
        {task.checkedBy && <p><span className="text-muted">Checked by: </span><span className="font-mono text-xs">{task.checkedBy}</span></p>}
        {task.resultId && task.commandType === 'ACCOUNT_OPEN' && (
          <p><span className="text-muted">Result: </span><Link to={`/accounts/${task.resultId}`} className="text-brand-primary">View account</Link></p>
        )}
        {task.rejectReason && <p><span className="text-muted">Reason: </span>{task.rejectReason}</p>}
      </section>

      {isPending && (
        <RequirePermission code={PERMISSIONS.APPROVE_ACCOUNT}>
          <div className="flex gap-2">
            <Button onClick={() => setAction('approve')}>Approve</Button>
            <Button variant="outline" onClick={() => setAction('reject')}>Reject</Button>
          </div>
        </RequirePermission>
      )}

      {action && (
        <ApprovalActionModal
          open
          command={action}
          onOpenChange={(o) => !o && setAction(null)}
          onConfirm={async (reason) => {
            if (action === 'approve') await approve.mutateAsync();
            else await reject.mutateAsync({ reason: reason ?? '' });
            setAction(null);
          }}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run — expect PASS** + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/features/approvals/approval-detail.tsx baas-backoffice/src/features/approvals/approval-detail.test.tsx
git commit -m "feat(backoffice): approval task detail — live validity, summary, approve/reject"
```

---

### Task 7: Maker-checker config screen

**Files:**
- Create: `baas-backoffice/src/features/approvals/maker-checker-config.tsx`
- Test: `baas-backoffice/src/features/approvals/maker-checker-config.test.tsx`

**Interfaces:**
- Consumes: `useMakerCheckerConfig`, `useUpdateMakerCheckerConfig` (Task 1); `renderCommandLabel` (Task 3); `PageHeader`, `Button`, `ApiError`.
- Produces: `export function MakerCheckerConfig()`.

- [ ] **Step 1: Write the failing test**

```tsx
import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import { MakerCheckerConfig } from './maker-checker-config';

function wrap(getResult: unknown, putResult: unknown) {
  const client = { GET: vi.fn(async () => getResult), PUT: vi.fn(async () => putResult), POST: vi.fn() } as never;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ApiClientProvider client={client}><QueryClientProvider client={qc}>{children}</QueryClientProvider></ApiClientProvider>
  );
  return { Wrapper, client };
}
const ok = (data: unknown) => ({ data: { data, meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }) });
const err = (status: number, code: string, message: string) => ({
  data: undefined, error: { data: null, meta: null, errors: [{ code, message, field: null, docsUrl: null }] },
  response: new Response(null, { status }),
});

describe('MakerCheckerConfig', () => {
  it('renders a toggle per command and enables one', async () => {
    const { Wrapper, client } = wrap(ok([{ commandType: 'ACCOUNT_OPEN', enabled: false }]), ok({ commandType: 'ACCOUNT_OPEN', enabled: true }));
    render(<MakerCheckerConfig />, { wrapper: Wrapper });
    const toggle = await screen.findByRole('button', { name: /enable open account/i });
    await userEvent.click(toggle);
    expect(client.PUT).toHaveBeenCalledWith('/baas/v1/maker-checker/config', { body: { commandType: 'ACCOUNT_OPEN', enabled: true } });
  });
  it('shows the viability error inline on 409', async () => {
    const { Wrapper } = wrap(ok([{ commandType: 'ACCOUNT_OPEN', enabled: false }]),
      err(409, 'NO_ELIGIBLE_APPROVER', 'no eligible approver'));
    render(<MakerCheckerConfig />, { wrapper: Wrapper });
    await userEvent.click(await screen.findByRole('button', { name: /enable open account/i }));
    await waitFor(() => expect(screen.getByText(/no eligible approver/i)).toBeInTheDocument());
  });
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement.**

```tsx
import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/api/envelope';
import { useMakerCheckerConfig, useUpdateMakerCheckerConfig, type MakerCheckerConfig as Cfg } from './use-approvals';
import { renderCommandLabel } from './command-renderers';

export function MakerCheckerConfig() {
  const query = useMakerCheckerConfig();
  const update = useUpdateMakerCheckerConfig();
  const [error, setError] = useState<string | null>(null);

  const toggle = async (cfg: Cfg) => {
    setError(null);
    try {
      await update.mutateAsync({ commandType: cfg.commandType, enabled: !cfg.enabled });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update configuration');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Maker-Checker Config" />
      <p className="text-sm text-muted">
        Guarding defers a command to four-eyes approval. It applies only to partner-user submitters in production.
      </p>
      {error && <p className="text-sm text-danger">{error}</p>}
      <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border">
        {(query.data ?? []).map((cfg) => (
          <li key={cfg.commandType} className="flex items-center justify-between p-3">
            <span className="font-medium">{renderCommandLabel(cfg.commandType)}</span>
            <Button
              variant={cfg.enabled ? 'default' : 'outline'}
              disabled={update.isPending}
              onClick={() => toggle(cfg)}
              aria-label={`${cfg.enabled ? 'Disable' : 'Enable'} ${renderCommandLabel(cfg.commandType)}`}
            >
              {cfg.enabled ? 'Enabled' : 'Disabled'}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

> Note: `toggle` catches the mutation error to render it inline; because the global `MutationCache.onError` also fires, the user additionally gets a toast — acceptable (same message). This is the one place a component reads the error locally, and it's justified by the inline-next-to-toggle requirement.

- [ ] **Step 4: Run — expect PASS** + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/features/approvals/maker-checker-config.tsx baas-backoffice/src/features/approvals/maker-checker-config.test.tsx
git commit -m "feat(backoffice): maker-checker config screen (viability guard surfaced)"
```

---

### Task 8: Nav entry + pending-count badge + router wiring

**Files:**
- Modify: `baas-backoffice/src/layout/nav-config.ts`
- Modify: `baas-backoffice/src/layout/sidebar.tsx`
- Modify: `baas-backoffice/src/app/router.tsx`
- Create: `baas-backoffice/src/features/approvals/approvals-nav-badge.tsx`
- Test: `baas-backoffice/src/layout/nav-config.test.ts` (extend)
- Test: `baas-backoffice/src/features/approvals/approvals-nav-badge.test.tsx`

**Interfaces:**
- Consumes: `usePendingApprovalsCount` (Task 1); `hasAnyPermission`, `PERMISSIONS` (Task 2); the four screens (Tasks 5–7); `RequireAnyRoutePermission`, `RequireRoutePermission`.
- Produces: `NavItem.requiredAnyPermission?`, `NavItem.badgeKey?`; `approvalRoutes: RouteObject[]`; `<ApprovalsNavBadge/>`.

- [ ] **Step 1: Write the failing tests**

Extend `src/layout/nav-config.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { visibleNav } from './nav-config';

describe('nav-config approvals', () => {
  it('shows Approvals for an approver and for a config admin, hides it for neither', () => {
    const approver = visibleNav(['APPROVE_ACCOUNT']).flatMap((g) => g.items).map((i) => i.to);
    const admin = visibleNav(['MANAGE_MAKER_CHECKER']).flatMap((g) => g.items).map((i) => i.to);
    const none = visibleNav(['READ_ACCOUNT']).flatMap((g) => g.items).map((i) => i.to);
    expect(approver).toContain('/approvals');
    expect(admin).toContain('/approvals');
    expect(none).not.toContain('/approvals');
  });
  it('shows the config sub-item only with MANAGE_MAKER_CHECKER', () => {
    expect(visibleNav(['MANAGE_MAKER_CHECKER']).flatMap((g) => g.items).map((i) => i.to)).toContain('/approvals/config');
    expect(visibleNav(['APPROVE_ACCOUNT']).flatMap((g) => g.items).map((i) => i.to)).not.toContain('/approvals/config');
  });
});
```

`src/features/approvals/approvals-nav-badge.test.tsx`:
```tsx
import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import { ApprovalsNavBadge } from './approvals-nav-badge';

const ok = (data: unknown) => ({ data: { data, meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }) });
function wrap(getResult: unknown) {
  const client = { GET: vi.fn(async () => getResult), POST: vi.fn(), PUT: vi.fn() } as never;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <ApiClientProvider client={client}><QueryClientProvider client={qc}>{children}</QueryClientProvider></ApiClientProvider>
  );
}
describe('ApprovalsNavBadge', () => {
  it('renders the pending count when > 0', async () => {
    render(<ApprovalsNavBadge />, { wrapper: wrap(ok([{ id: 't1' }, { id: 't2' }])) });
    expect(await screen.findByText('2')).toBeInTheDocument();
  });
  it('renders nothing when zero', async () => {
    const { container } = render(<ApprovalsNavBadge />, { wrapper: wrap(ok([])) });
    // count 0 ⇒ empty
    expect(container.textContent).toBe('');
  });
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement.**

`src/features/approvals/approvals-nav-badge.tsx`:
```tsx
import { usePendingApprovalsCount } from './use-approvals';

export function ApprovalsNavBadge() {
  const count = usePendingApprovalsCount();
  if (count <= 0) return null;
  return (
    <span className="ml-auto rounded-full bg-brand-primary px-1.5 py-0.5 text-[10px] font-semibold text-white">
      {count > 9 ? '9+' : count}
    </span>
  );
}
```

`src/layout/nav-config.ts` — extend `NavItem`, `visibleNav`, and add the group. Add imports `ClipboardCheck, SlidersHorizontal` to the `lucide-react` import.
```ts
export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  requiredPermission?: string;
  requiredAnyPermission?: readonly string[];
  badgeKey?: string;
}
```
Add a new group to `NAV_GROUPS` (place it right after the Overview group so it sits high):
```ts
  {
    title: 'Approvals',
    items: [
      { label: 'Approvals', to: '/approvals', icon: ClipboardCheck,
        requiredAnyPermission: [PERMISSIONS.APPROVE_ACCOUNT, PERMISSIONS.MANAGE_MAKER_CHECKER], badgeKey: 'approvals' },
      { label: 'Maker-Checker Config', to: '/approvals/config', icon: SlidersHorizontal,
        requiredPermission: PERMISSIONS.MANAGE_MAKER_CHECKER },
    ],
  },
```
Update `visibleNav` filter to honour the OR-gate (import `hasAnyPermission`):
```ts
import { hasPermission, hasAnyPermission, PERMISSIONS } from '@/lib/rbac';
// ...
    items: g.items.filter((i) =>
      hasPermission(authorities, i.requiredPermission) &&
      (!i.requiredAnyPermission || hasAnyPermission(authorities, i.requiredAnyPermission)),
    ),
```
(Note: an item with neither gate stays visible — `hasPermission(…, undefined)` is `true` and the `requiredAnyPermission` clause is skipped. An item with only `requiredAnyPermission` passes the first clause via `undefined`.)

`src/layout/sidebar.tsx` — render the badge for items carrying a `badgeKey`. Add the import + a registry, and render inside the item map:
```tsx
import { ApprovalsNavBadge } from '@/features/approvals/approvals-nav-badge';
const NAV_BADGES: Record<string, () => JSX.Element> = { approvals: ApprovalsNavBadge };
```
Inside the `<NavLink>` children, after `{!collapsed && <span>{item.label}</span>}`, add:
```tsx
{!collapsed && item.badgeKey && NAV_BADGES[item.badgeKey] && (() => { const B = NAV_BADGES[item.badgeKey!]; return <B />; })()}
```

`src/app/router.tsx` — add imports + `approvalRoutes` + spread into the AppShell children:
```tsx
import { RequireAuth, RequireRoutePermission, RequireAnyRoutePermission } from './guards';
import { ApprovalsInbox } from '@/features/approvals/approvals-inbox';
import { ApprovalDetail } from '@/features/approvals/approval-detail';
import { MakerCheckerConfig } from '@/features/approvals/maker-checker-config';
```
```tsx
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
```
Add `...approvalRoutes` to the AppShell `children` array (after `...accountRoutes`). **Order matters:** list `/approvals/config` before `/approvals/:taskId` (already the case above) so the static segment wins over the param.

- [ ] **Step 4: Run — expect PASS** (`npx vitest run src/layout/nav-config.test.ts src/features/approvals/approvals-nav-badge.test.tsx`) + `npm run typecheck`.
- [ ] **Step 5: Commit**

```bash
git add baas-backoffice/src/layout/nav-config.ts baas-backoffice/src/layout/nav-config.test.ts baas-backoffice/src/layout/sidebar.tsx baas-backoffice/src/app/router.tsx baas-backoffice/src/features/approvals/approvals-nav-badge.tsx baas-backoffice/src/features/approvals/approvals-nav-badge.test.tsx
git commit -m "feat(backoffice): Approvals nav group + pending-count badge + routes"
```

---

### Task 9: Account-open guard integration (proactive note + reactive message)

**Files:**
- Modify: `baas-backoffice/src/api/query.ts` (map the friendly message)
- Modify: `baas-backoffice/src/features/accounts/accounts-list.tsx` (proactive gate on the Open-account action)
- Test: `baas-backoffice/src/api/query.test.ts` (create/extend)
- Test: `baas-backoffice/src/features/accounts/accounts-list.test.tsx` (extend)

**Interfaces:**
- Consumes: `useMakerCheckerConfig` (Task 1); `toToastMessage`/`ApiError`.
- Produces: `toToastMessage` mapping for `MAKER_MUST_BE_PARTNER_USER`; a guarded-state note in the accounts list.

- [ ] **Step 1: Write the failing tests**

`src/api/query.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { toToastMessage } from './query';
import { ApiError } from './envelope';

describe('toToastMessage', () => {
  it('maps MAKER_MUST_BE_PARTNER_USER to a friendly message', () => {
    const e = new ApiError({ code: 'MAKER_MUST_BE_PARTNER_USER', message: 'raw', field: null, docsUrl: null }, 403);
    expect(toToastMessage(e)).toMatch(/partner user/i);
    expect(toToastMessage(e)).toMatch(/approv/i);
  });
  it('passes through other ApiError messages', () => {
    const e = new ApiError({ code: 'ERR_X', message: 'boom', field: null, docsUrl: null }, 400);
    expect(toToastMessage(e)).toBe('boom');
  });
});
```

Extend `src/features/accounts/accounts-list.test.tsx` — when config shows `ACCOUNT_OPEN` enabled, the Open-account action is replaced by a guarded note. The list wrapper's mock `client.GET` is called for BOTH `/accounts` and `/maker-checker/config`; make the mock branch on the path:
```tsx
it('replaces Open account with a note when ACCOUNT_OPEN is guarded', async () => {
  const client = {
    GET: vi.fn(async (path: string) =>
      path.includes('maker-checker/config')
        ? { data: { data: [{ commandType: 'ACCOUNT_OPEN', enabled: true }], meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }) }
        : { data: { data: { content: [], number: 0, size: 20, totalElements: 0, totalPages: 1 }, meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }) },
    ),
    POST: vi.fn(), PUT: vi.fn(),
  } as never;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = createDevAuthProvider({ token: 't', authorities: ['READ_ACCOUNT', 'CREATE_ACCOUNT', 'MANAGE_MAKER_CHECKER'], user: null });
  render(<AccountsList />, { wrapper: ({ children }) => (
    <AuthContextProvider provider={auth}><ApiClientProvider client={client}>
      <QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>
    </ApiClientProvider></AuthContextProvider>
  ) });
  expect(await screen.findByText(/maker-checker control/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /open account/i })).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement.**

In `src/api/query.ts`, update `toToastMessage`:
```ts
const FRIENDLY: Record<string, string> = {
  MAKER_MUST_BE_PARTNER_USER:
    'Account opening is under maker-checker control for this partner. It must be initiated by a partner user; a bank operator then approves it under Approvals.',
};

export function toToastMessage(error: unknown): string {
  if (error instanceof ApiError) return FRIENDLY[error.code] ?? error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}
```

In `src/features/accounts/accounts-list.tsx`, gate the header action on the guarded state (add the import + a small check). Add:
```tsx
import { useMakerCheckerConfig } from '@/features/approvals/use-approvals';
```
Inside `AccountsList`, before the return:
```tsx
  const mcConfig = useMakerCheckerConfig();
  const accountOpenGuarded = (mcConfig.data ?? []).some((c) => c.commandType === 'ACCOUNT_OPEN' && c.enabled);
```
Replace the `PageHeader` `action` prop with a guarded-aware version:
```tsx
        action={
          accountOpenGuarded ? (
            <p className="max-w-sm text-right text-xs text-muted">
              Account opening is under maker-checker control. It must be initiated by a partner user and approved under{' '}
              <Link to="/approvals" className="text-brand-primary">Approvals</Link>.
            </p>
          ) : (
            <RequirePermission code={PERMISSIONS.CREATE_ACCOUNT}>
              <Button onClick={() => setAccountModalOpen(true)}>Open account</Button>
            </RequirePermission>
          )
        }
```
Add `import { Link } from 'react-router-dom';` if not already imported.

> The proactive note only renders for operators who can read `GET /config` (admins) — non-admins get `[]` (Task 1's 403-tolerant hook) so `accountOpenGuarded` is `false` and they see the normal button; if they submit while genuinely guarded, the reactive `toToastMessage` mapping shows the friendly message. There is no client-side environment signal (confirmed), so this cannot additionally gate on PRODUCTION — documented as a known limitation in the spec (§7).

- [ ] **Step 4: Run — expect PASS** (`npx vitest run src/api/query.test.ts src/features/accounts/accounts-list.test.tsx`) + `npm run typecheck`.
- [ ] **Step 5: Run the FULL suite** to confirm no regressions: `cd baas-backoffice && npm test`. Expect all green.
- [ ] **Step 6: Commit**

```bash
git add baas-backoffice/src/api/query.ts baas-backoffice/src/api/query.test.ts baas-backoffice/src/features/accounts/accounts-list.tsx baas-backoffice/src/features/accounts/accounts-list.test.tsx
git commit -m "feat(backoffice): account-open maker-checker guard — proactive note + friendly 403"
```

---

## Self-Review

**1. Spec coverage** (spec § → task):
- §4 data layer (all hooks incl. 403-tolerant config, pending count) → Task 1.
- §5.1 inbox → Task 5; §5.2 detail + live validity → Task 6; §5.3 approve/reject → Tasks 4+6; §5.4 config + viability → Task 7.
- §6 renderer registry → Task 3.
- §7 proactive note + reactive message + environment limitation → Task 9.
- §8.1 rbac + `hasAnyPermission` → Task 2; §8.2 `.env.example` → Task 2; §8.3 nav OR-gate + group → Task 8; §8.4 badge → Tasks 1+8; §8.5 routes + `RequireAnyRoutePermission` → Tasks 2+8.
- §9 reused components → used throughout. §10 testing → each task's test. §11 out-of-scope respected (no withdraw hook, no pagination, UUIDs shown raw). §12 file list → matches Tasks 1–9.
✅ No gaps.

**2. Placeholder scan:** every code step is complete; no TBD/"handle errors"/"similar to". The one product limitation (no client env → proactive note can't gate on PRODUCTION) is stated explicitly with the reactive backstop, not deferred.

**3. Type consistency:** `ApprovalTask`/`ApprovalTaskDetail`/`MakerCheckerConfig`/`TaskStatus` defined in Task 1 and consumed unchanged in Tasks 3–9. Hook names (`useApprovalTasks`/`useApprovalTask`/`useApproveTask`/`useRejectTask`/`useMakerCheckerConfig`/`useUpdateMakerCheckerConfig`/`usePendingApprovalsCount`) match across producer (Task 1) and consumers (Tasks 5–9). `renderCommandLabel`/`CommandSummary`/`TaskStatusBadge` (Task 3) used identically in Tasks 5–7. `ApprovalCommand` + `<ApprovalActionModal onConfirm={(reason?)=>…}>` (Task 4) matches Task 6's usage. `hasAnyPermission`/`RequireAnyRoutePermission`/`PERMISSIONS.APPROVE_ACCOUNT`/`PERMISSIONS.MANAGE_MAKER_CHECKER` (Task 2) used in Tasks 8. `qk.list('maker-checker',…)` / `['maker-checker','list']` invalidation consistent (Task 1) with the badge's shared key (Task 1/8). ✅
