# Maker-Checker Approvals Inbox (Backoffice UI) — Design Spec

**Date:** 2026-06-26
**Status:** Approved (design) — ready for implementation plan
**Closes:** the UI half of **DEF-1C-13** (the engine framework shipped in Spec B, PR #41 / `55b1529`).
**Depends on:** Spec B — Maker-Checker / Four-Eyes engine framework (`2026-06-18-maker-checker-design.md`), now on `main`. Consumes its `/baas/v1/maker-checker/**` endpoints and the `APPROVE_ACCOUNT` / `MANAGE_MAKER_CHECKER` permissions.

---

## 1. Problem & context

Spec B added a command-first maker-checker engine: a guarded command (first: `ACCOUNT_OPEN`) is deferred as a `PENDING` task that a *different* authorised user approves, replaying the real `AccountService.open`. Today that machinery has **no operator-facing surface** — a bank operator cannot see the pending queue, approve/reject a task, see whether a deferred command would still succeed, or configure which commands are guarded. This spec adds that surface to `baas-backoffice`.

**Who does what (the flow this UI serves).** Because Spec B's I-1 fix requires a **partner-user maker**, and the backoffice operator authenticates as `OPERATOR_JWT` (a distinct identity space), the flow is inherently cross-actor:

```
Partner user (partner API / developer portal, 1D)
   └─ POST /baas/v1/accounts on a guarded partner  →  202 + PENDING task
                                                        │
Bank operator (this backoffice)                         ▼
   └─ Approvals inbox  →  review live validity  →  approve  →  account created (replayed)
                                              └→  reject (reason)
```

`checker ≠ maker` is satisfied trivially (operator UUID ≠ partner-user UUID). The backoffice inbox is therefore the **bank's oversight queue** over partner-initiated guarded commands — not a self-service tool.

---

## 2. Goals / Non-goals

**Goals**
- An **Approvals inbox** (top-level nav) listing maker-checker tasks, filterable by status (default `PENDING`) and command type, with a live **pending-count badge** on the nav item.
- A **task detail** view showing the command summary and a **live-validity** indicator (would this still succeed if approved now?), with **Approve** / **Reject** actions.
- A **config screen** to enable/disable guarding per command type (admin-only), surfacing the viability guard (`NO_ELIGIBLE_APPROVER`).
- **Proactive open-account handling:** when `ACCOUNT_OPEN` is guarded, the operator's "Open account" action is replaced with an explanation instead of letting them hit `403 MAKER_MUST_BE_PARTNER_USER`; the same 403 is also handled reactively as a friendly message.
- Built **generically** (render any task by `commandType` + payload via a small renderer registry) so future guarded commands need only a renderer.

**Non-goals**
- **Withdraw** (maker-only) — belongs to the partner developer portal (1D), not the bank backoffice.
- **The partner-side 202 submit experience** (partner portal, 1D).
- **Name resolution** for `madeBy`/`checkedBy` — no directory endpoint exists; show the partner-user UUID (labelled), like the existing status-history `changedBy`.
- **Pagination of the inbox** — the engine's `GET /tasks` returns a plain `List<TaskResponse>` (not a `Page`); v1 renders the list as returned. (If volume grows, add server paging later — engine change.)
- **New engine endpoints or a schema-generation step** — the UI consumes existing Spec B endpoints via the typed client's `as never` path-cast escape hatch (see §4).

---

## 3. Architecture / approach

**Generic command-first UI + renderer registry.** The inbox and detail render tasks by `commandType`; a small `commandType → summary component` registry gives `ACCOUNT_OPEN` a friendly summary and falls back to a formatted-JSON view for unknown types. Future commands register a renderer — no rework. (Alternative — hard-coding account-open semantics — was rejected: it diverges from the generic engine and needs a rewrite at the second command.)

**Data access mirrors `features/accounts/`.** Hooks live in `features/approvals/use-approvals.ts`, use `useApiClient()` (the `openapi-fetch` `Client<paths>`), `qk` query keys, and the `unwrapResult` / envelope helpers. Endpoints not yet in the generated `./api/schema` are called with the **`as never` path-cast** pattern already used by `useAccountTransition` (`client.POST('/baas/v1/…' as never, { … } as never)`) — so no OpenAPI regeneration is required for this track.

**Everything reuses existing shared components:** `DataTable`, `CommandModal`, `StatusBadge`, `PageHeader`, `RequireRoutePermission`, `FormField`.

---

## 4. Data layer — `features/approvals/use-approvals.ts`

**Types (mirror the Spec B DTOs):**

```ts
export type TaskStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

// Mirrors backend TaskResponse.
export interface ApprovalTask {
  id: string;
  commandType: string;          // e.g. 'ACCOUNT_OPEN'
  status: TaskStatus;
  madeBy: string;               // partner-user UUID (no name resolution — §2)
  madeAt: string;
  checkedBy: string | null;
  checkedAt: string | null;
  resultId: string | null;      // created resource id once approved
  rejectReason: string | null;
}

// Mirrors backend TaskDetailResponse (adds payload + live validity).
export interface ApprovalTaskDetail extends ApprovalTask {
  payload: string;              // JSON string of the original request DTO
  valid: boolean;               // dry-run of the handler's validation against current state
  wouldFailBecause: string | null;
}

// Mirrors backend ConfigResponse.
export interface MakerCheckerConfig {
  commandType: string;
  enabled: boolean;
}
```

**Query/mutation hooks** (endpoints from Spec B — see `docs/api-reference.html`):

| Hook | Method + path | Notes |
|------|---------------|-------|
| `useApprovalTasks({status?, type?})` | `GET /baas/v1/maker-checker/tasks?status=&type=` | Returns `ApprovalTask[]` via `unwrapResult<ApprovalTask[]>` (NOT `extractPage` — plain list). Omit `undefined` params (mirror `useAccounts`). |
| `useApprovalTask(id)` | `GET /baas/v1/maker-checker/tasks/{id}` | `unwrapResult<ApprovalTaskDetail>`. The GET runs the engine's live-validity dry-run. |
| `useApproveTask(id)` | `POST /baas/v1/maker-checker/tasks/{id}/approve` | On success invalidate `['maker-checker','tasks']` (list) + this task's detail. |
| `useRejectTask(id)` | `POST /baas/v1/maker-checker/tasks/{id}/reject` body `{ reason }` | Same invalidation. |
| `useMakerCheckerConfig()` | `GET /baas/v1/maker-checker/config` | `unwrapResult<MakerCheckerConfig[]>`. Requires `MANAGE_MAKER_CHECKER`; also read by the accounts guard-check (§7) — callers without it must tolerate a 403 (return `[]`). |
| `useUpdateMakerCheckerConfig()` | `PUT /baas/v1/maker-checker/config` body `{ commandType, enabled }` | On success invalidate the config query. Surfaces `409 NO_ELIGIBLE_APPROVER`. |
| `usePendingApprovalsCount()` | reuses `useApprovalTasks({status:'PENDING'})` with `refetchInterval: 45_000` | Returns `data?.length ?? 0`. Same query key ⇒ TanStack dedupes with the inbox; the badge is not a second data path. |

**Query keys:** add an approvals namespace to `api/query.ts`'s `qk` if a helper exists, else key literally: list `['maker-checker','tasks', {status,type}]`, detail `['maker-checker','tasks', id]`, config `['maker-checker','config']`.

**Guard-check tolerance:** `useMakerCheckerConfig()` is called by the accounts flow for operators who may **not** hold `MANAGE_MAKER_CHECKER`. The engine's `GET /config` is admin-gated, so a non-admin operator gets `403`. The hook must treat 403 as "unknown / not guarded" and resolve to `[]` rather than throwing — see §7 for why this is acceptable and the alternative.

> **Open item for the plan (§7):** confirm whether `GET /config` is reachable by a plain `CREATE_ACCOUNT` operator. If it is admin-only (likely), the proactive check needs a non-admin-readable signal. Options: (a) accept that only admins get the proactive note and everyone else falls back to the reactive 403 message; (b) add a lightweight public-ish `GET /maker-checker/config/{commandType}` in the engine (out of scope here — would be a Spec B follow-up). **Decision for v1: option (a)** — proactive note for admins, reactive friendly-403 for everyone (both are implemented; §7).

---

## 5. Screens

### 5.1 Inbox — `approvals-inbox.tsx` (`/approvals`)
- `PageHeader` "Approvals".
- Status filter (segmented: All / PENDING (default) / APPROVED / REJECTED / WITHDRAWN) + command-type filter (only `ACCOUNT_OPEN` today; render from the distinct set present, plus "All").
- `DataTable` columns: **Command** (human label via renderer registry, e.g. "Open account"), **Status** (`TaskStatusBadge`), **Maker** (`madeBy`, truncated UUID + copy), **Submitted** (`madeAt`, relative), **→** (row navigates to detail).
- Empty state per filter ("No pending approvals").
- Gated (nav + route) on `APPROVE_ACCOUNT ∨ MANAGE_MAKER_CHECKER` (§8).

### 5.2 Task detail — `approval-detail.tsx` (`/approvals/:taskId`)
- Header: command label + `TaskStatusBadge`; back link to inbox.
- **Live-validity banner** (only meaningful while `PENDING`): from `valid`/`wouldFailBecause` — green "Would succeed if approved now"; amber "Would currently fail: {wouldFailBecause}" (e.g. the customer was deleted since submission). This is the spec's "informed approval" — the checker decides against today's reality.
- **Command summary** via the renderer registry (`command-renderers.tsx`): for `ACCOUNT_OPEN`, parse `payload` JSON and show Customer (link to `/customers/{customerId}` when `READ_CUSTOMER` held), Account type, Currency, Opening deposit; unknown types → `<pre>` formatted JSON.
- **Metadata:** maker (`madeBy`), submitted (`madeAt`); once resolved, checker (`checkedBy`), decided (`checkedAt`), `resultId` (link to `/accounts/{resultId}` for `ACCOUNT_OPEN`), `rejectReason`.
- **Actions** (only when status is `PENDING`, gated on `APPROVE_ACCOUNT`): **Approve**, **Reject**.

### 5.3 Approve / Reject — `approval-action-modal.tsx`
- Built on the shared `CommandModal`.
- **Approve:** confirmation ("Approve this account-open? The account will be created and attributed to the maker."). If the live-validity is currently failing, the modal shows the amber reason and still allows proceeding (the engine re-validates and will 4xx if it truly fails — surfaced as an error toast; task stays `PENDING`).
- **Reject:** `FormField` textarea **reason (required)** → `POST …/reject { reason }`.
- On success: toast + `useApprove/RejectTask` invalidations; navigate back to inbox (or stay with refreshed status). On engine error (e.g. `409 TASK_NOT_PENDING` from a concurrent decision, or an approve-time re-validation failure), show the engine's `errors[0].message`.

### 5.4 Config — `maker-checker-config.tsx` (`/approvals/config`)
- Gated on `MANAGE_MAKER_CHECKER` (nav sub-entry + route).
- Lists guardable commands from `useMakerCheckerConfig()` with an enable/disable **toggle** per command (`ACCOUNT_OPEN` today).
- Enabling calls `useUpdateMakerCheckerConfig()`; a `409 NO_ELIGIBLE_APPROVER` is shown inline next to the toggle ("Cannot enable — no user holds APPROVE_ACCOUNT") and the toggle reverts.
- A short explainer: what guarding does (defers the command to four-eyes; PRODUCTION-only) and that it only affects partner-user submitters.

---

## 6. Command renderer registry — `command-renderers.tsx`

```ts
export interface CommandRenderer {
  label: string;                                   // 'Open account'
  Summary: (props: { payload: unknown }) => JSX.Element;
}
export const COMMAND_RENDERERS: Record<string, CommandRenderer>;  // { ACCOUNT_OPEN: {...} }
export function renderCommandLabel(commandType: string): string;  // registry label or the raw type
export function CommandSummary(props: { commandType: string; payload: string }): JSX.Element; // parses JSON, dispatches, JSON fallback
```

`ACCOUNT_OPEN` summary consumes the parsed `OpenAccountRequest` (`customerId`, `accountTypeLabel`, `currencyCode`, `openingDeposit`). Unknown `commandType` → labelled `<pre>` of the pretty-printed payload.

---

## 7. Proactive open-account guard handling

**Where:** the accounts "Open account" entry point (`open-account-modal.tsx` and/or the accounts-list button) + `useOpenAccount` in `features/accounts/use-accounts.ts`.

**Proactive (admin operators):** the open-account surface calls `useMakerCheckerConfig()`. If `ACCOUNT_OPEN` is `enabled`, replace the form with an explanatory note — "Account opening is under maker-checker control for this partner. It must be initiated by a partner user (developer portal / partner API); a bank operator then approves it in Approvals." The button becomes a link to `/approvals`. (Per §4's decision (a), non-admins get `[]` from the 403-tolerant hook and therefore no proactive note — they get the reactive path below.)

**Reactive (all operators):** `useOpenAccount`'s error handling detects the engine error code `MAKER_MUST_BE_PARTNER_USER` (from `errors[0].code`) and renders the same friendly explanation instead of a generic failure toast. This covers the config-toggled-mid-session race and non-admin operators uniformly.

**Environment nuance:** guarding is PRODUCTION-only in the engine; a SANDBOX operator is never actually blocked. If the backoffice auth context exposes the environment, gate the *proactive* note on `enabled && environment === 'PRODUCTION'`; otherwise gate on `enabled` alone (worst case: a sandbox admin sees a note that doesn't strictly apply — harmless, and the reactive path is always correct because it keys off the actual engine response). The plan verifies whether the auth context carries environment.

---

## 8. RBAC, navigation & the pending-count badge

### 8.1 `lib/rbac.ts`
- Add to `PERMISSIONS`: `APPROVE_ACCOUNT: 'APPROVE_ACCOUNT'`, `MANAGE_MAKER_CHECKER: 'MANAGE_MAKER_CHECKER'` (note in the comment: seeded by Spec B `V8`, not V2).
- Add helper:
  ```ts
  export function hasAnyPermission(authorities: readonly string[], required: readonly string[]): boolean {
    return required.length === 0 || required.some((c) => authorities.includes(c));
  }
  ```

### 8.2 `.env.example`
- Append `APPROVE_ACCOUNT,MANAGE_MAKER_CHECKER` to `VITE_DEV_AUTHORITIES` so local dev-auth exercises the new screens.

### 8.3 Nav — `layout/nav-config.ts`
- Extend `NavItem` with two optional fields: `requiredAnyPermission?: readonly string[]` (OR-gate) and `badgeKey?: string` (drives the count badge).
- Update `visibleNav` to also honour `requiredAnyPermission` via `hasAnyPermission` (an item is visible if it has neither gate, or passes `requiredPermission`, or passes `requiredAnyPermission`).
- Add a new top-level group **"Approvals"** (its own group, above or beside Banking) with:
  - `{ label: 'Approvals', to: '/approvals', icon: <ClipboardCheck>, requiredAnyPermission: [PERMISSIONS.APPROVE_ACCOUNT, PERMISSIONS.MANAGE_MAKER_CHECKER], badgeKey: 'approvals' }`
  - `{ label: 'Maker-Checker Config', to: '/approvals/config', icon: <SlidersHorizontal>, requiredPermission: PERMISSIONS.MANAGE_MAKER_CHECKER }`

### 8.4 Badge — `layout/sidebar.tsx`
- Add a tiny badge registry: `const NAV_BADGES: Record<string, () => JSX.Element> = { approvals: ApprovalsNavBadge }`.
- In the item render, when `item.badgeKey` is set and `!collapsed`, render `NAV_BADGES[item.badgeKey]?.()` after the label.
- `ApprovalsNavBadge` calls `usePendingApprovalsCount()` and renders a small pill with the count (hidden when `0`, "9+" when `> 9`). Collapsed sidebar: render a dot indicator instead of the number (optional).

### 8.5 Routes — `app/router.tsx`
- `export const approvalsRoutes: RouteObject[]`:
  - `/approvals` → `<RequireAnyRoutePermission codes={[APPROVE_ACCOUNT, MANAGE_MAKER_CHECKER]}><ApprovalsInbox/></…>`
  - `/approvals/:taskId` → same gate → `<ApprovalDetail/>`
  - `/approvals/config` → `<RequireRoutePermission code={MANAGE_MAKER_CHECKER}><MakerCheckerConfig/></…>`
- Spread `...approvalsRoutes` into the AppShell children (alongside `...accountRoutes`).
- **Guard component:** `RequireRoutePermission` currently takes a single `code`. Add a sibling `RequireAnyRoutePermission({ codes })` in `app/guards.tsx` (uses `hasAnyPermission`), mirroring the existing guard's redirect/403 behaviour. (Do not overload the existing prop — keep the single-code guard unchanged.)

---

## 9. Design system / components reused
- `components/data-table.tsx` (inbox table), `components/command-modal.tsx` (approve/reject), `components/status-badge.tsx` (base for `TaskStatusBadge`), `components/page-header.tsx`, `components/form-field.tsx` (reject reason), `components/require-permission.tsx` (button-level gating of Approve/Reject).
- New `task-status-badge.tsx` maps `PENDING`→amber, `APPROVED`→green, `REJECTED`→red, `WITHDRAWN`→neutral (reuse `StatusBadge` variants, mirroring `account-status-badge.tsx`).

---

## 10. Testing strategy (vitest + Testing Library — co-located `*.test.tsx`, mock the API client per `accounts-list.test.tsx`)
- `use-approvals.test.tsx`: each hook hits the right path/params, unwraps the envelope (list vs detail), mutations invalidate the right keys; `useMakerCheckerConfig` maps a 403 to `[]`; `usePendingApprovalsCount` returns the list length.
- `approvals-inbox.test.tsx`: renders rows from mocked tasks; status filter changes the query; empty state; row → detail nav.
- `approval-detail.test.tsx`: renders the `ACCOUNT_OPEN` summary from payload JSON; shows green vs amber live-validity banner from `valid`/`wouldFailBecause`; Approve/Reject buttons render only when `PENDING` and only with `APPROVE_ACCOUNT`; unknown commandType → JSON fallback.
- `approval-action-modal.test.tsx`: approve fires the approve call + invalidations; reject requires a non-empty reason and sends it; engine error message surfaces.
- `maker-checker-config.test.tsx`: toggle posts `{commandType, enabled}`; `409 NO_ELIGIBLE_APPROVER` shows inline + reverts.
- Accounts guard: `open-account-modal.test.tsx` (extend) — when config has `ACCOUNT_OPEN enabled`, the note replaces the form; a `MAKER_MUST_BE_PARTNER_USER` mutation error renders the friendly message.
- Nav/guards: `nav-config.test.ts` — Approvals visible with either `APPROVE_ACCOUNT` or `MANAGE_MAKER_CHECKER`, hidden with neither; config sub-item only with `MANAGE_MAKER_CHECKER`. `guards.test.tsx` — `RequireAnyRoutePermission` admits either code, 403s with neither.

---

## 11. Out of scope (explicit)
- Withdraw (maker-only → partner portal 1D).
- Partner-side 202 submit UX (partner portal 1D).
- Server-side inbox pagination; `madeBy`/`checkedBy` name resolution.
- New engine endpoints (incl. a non-admin config read) — noted as a possible Spec B follow-up in §4.

---

## 12. File-by-file change list

**New — `src/features/approvals/`:** `use-approvals.ts` (+test), `approvals-inbox.tsx` (+test), `approval-detail.tsx` (+test), `approval-action-modal.tsx` (+test), `maker-checker-config.tsx` (+test), `command-renderers.tsx` (+test), `task-status-badge.tsx` (+test).

**Modified:**
- `src/lib/rbac.ts` — `APPROVE_ACCOUNT`, `MANAGE_MAKER_CHECKER`, `hasAnyPermission`.
- `.env.example` — extend `VITE_DEV_AUTHORITIES`.
- `src/layout/nav-config.ts` — `NavItem.requiredAnyPermission` + `badgeKey`; `visibleNav` OR-gate; "Approvals" group.
- `src/layout/sidebar.tsx` — badge registry + `ApprovalsNavBadge` render.
- `src/app/guards.tsx` — new `RequireAnyRoutePermission`.
- `src/app/router.tsx` — `approvalsRoutes` + spread into AppShell children.
- `src/features/accounts/use-accounts.ts` + `open-account-modal.tsx` — proactive config check + reactive `MAKER_MUST_BE_PARTNER_USER` handling.
- `src/api/query.ts` — `maker-checker` query-key helpers (if `qk` is centralised there).

**Docs:** update `docs/api-reference.html` only if any endpoint contract is clarified (none expected — read-only consumer).
