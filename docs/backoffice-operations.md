# baas-backoffice — Operations Reference

Living operations doc for the **NubBank BaaS operations console** (deliverable D8). The canonical
*design* lives in [`docs/superpowers/specs/2026-06-07-baas-backoffice-design.md`](superpowers/specs/2026-06-07-baas-backoffice-design.md);
this file tracks what is **running** — routes, RBAC codes consumed, env vars, auth modes — and is
updated every session that touches `baas-backoffice/` (BaaS skill SESSION COMPLETION GATE item 4).

---

## Overview

| Property | Value |
|----------|-------|
| Purpose | Bank-staff operations console for the BaaS platform (customers, accounts, loans, payments, accounting, compliance) |
| Port (dev) | `3001` (`vite --port 3001`) |
| Backend | `baas-engine` REST at `VITE_API_BASE_URL` (default `http://localhost:8080`) |
| Auth | Keycloak OIDC (PKCE) in prod; dev-token provider for local/CI/e2e |
| Status | **Foundation complete** (Phase 1C). Domain screens land via per-domain sub-plans. |

## Stack

React 19 · Vite 6 · TypeScript 5 · Tailwind CSS 4 (CSS-first `@theme`, no `tailwind.config.js`) ·
shadcn/ui (copied-in Radix + Tailwind primitives under `src/components/ui/`) · TanStack Query 5 ·
TanStack Table 8 · React Router 7 · Zustand 5 · React Hook Form 7 + Zod 3 ·
`openapi-typescript` (types) + `openapi-fetch` (runtime client) · Vitest 3 + RTL · Playwright (e2e).

## Authentication modes

Provider is selected at runtime by env (`src/auth/create-provider.ts`):

| Mode | Trigger | Behaviour |
|------|---------|-----------|
| **Dev** | `VITE_DEV_AUTH=true` | `createDevAuthProvider` — fixed token + authorities from `VITE_DEV_AUTHORITIES`. Used locally, in CI, and by Playwright e2e. `isReady()` is always `true`. |
| **PKCE** | `VITE_DEV_AUTH` unset/false | `createPkceAuthProvider` (`oidc-client-ts` v3) — Authorization Code + PKCE against Keycloak. `isReady()` flips `true` after silent-signin bootstrap resolves; the `/auth/callback` route completes the redirect via `completeRedirectLogin()`. **Authorities** are fetched from `GET /baas/v1/operators/me` on every session change (warm-up, user-loaded, redirect-callback) — Keycloak tokens don't carry them; the token-claim parse is a fallback only when `/me` is unreachable. |

Both providers satisfy the `AuthProvider` contract (`src/auth/types.ts`):
`isAuthenticated() · isReady() · getUser() · getAuthorities() · getToken() · login() · completeRedirectLogin() · logout()`.

`RequireAuth` renders a `Loading…` gate while `isReady() === false` so a mid-bootstrap PKCE provider
never triggers a spurious redirect to `/login`.

## Environment variables (`.env.example`)

| Var | Purpose | Default |
|-----|---------|---------|
| `VITE_API_BASE_URL` | baas-engine REST base | `http://localhost:8080` |
| `VITE_OPENAPI_URL` | OpenAPI doc for `npm run gen:api` | `http://localhost:8080/v3/api-docs` |
| `VITE_DEV_AUTH` | `true` → dev provider; else PKCE | `true` (dev) |
| `VITE_DEV_TOKEN` | Bearer token in dev mode | `dev-token` |
| `VITE_DEV_AUTHORITIES` | Comma-separated permission codes granted in dev | full set |
| `VITE_OIDC_AUTHORITY` | Keycloak realm issuer URL (PKCE) | — |
| `VITE_OIDC_CLIENT_ID` | Public OIDC client id | `baas-backoffice` |
| `VITE_OIDC_REDIRECT_URI` | PKCE redirect target | `http://localhost:3001/auth/callback` |

## RBAC — permission codes consumed

Authority codes from the engine's V2 migration (no `ROLE_` prefix; match
`@PreAuthorize("hasAuthority('CODE')")`). Mirrored in `src/lib/rbac.ts` as `PERMISSIONS`; never use
string literals at call sites. `hasPermission(authorities, code)` returns `true` when `code` is
`undefined` (always-visible items).

`READ_CUSTOMER · CREATE_CUSTOMER · UPDATE_CUSTOMER · READ_ACCOUNT · CREATE_ACCOUNT · UPDATE_ACCOUNT ·
DEPOSIT · WITHDRAW · READ_LOAN · CREATE_LOAN · APPROVE_LOAN · DISBURSE_LOAN · INITIATE_PAYMENT ·
RUN_REPORT · APPROVE_ACCOUNT · MANAGE_MAKER_CHECKER`

`UPDATE_ACCOUNT` is **new** — it is not in the engine's V2 migration; it is seeded by the Accounts
backend track's `V6` migration, which lands in the **companion backend PR (PR A, pending merge)** — not
yet in this frontend branch's engine source. It gates the lifecycle transitions (freeze / unfreeze / close).

`APPROVE_ACCOUNT` and `MANAGE_MAKER_CHECKER` are seeded by the maker-checker `V8` migration (Spec B,
merged #41). `APPROVE_ACCOUNT` gates approving/rejecting a task; `MANAGE_MAKER_CHECKER` gates the
config screen. The Approvals inbox + detail are **OR-gated** on either — backed by
`hasAnyPermission(authorities, codes)` (also in `rbac.ts`) and the `RequireAnyRoutePermission` route guard.

## Routes

| Path | Element | Guard | Status |
|------|---------|-------|--------|
| `/login` | `Login` | public | ✅ live |
| `/auth/callback` | `AuthCallback` | public | ✅ live (PKCE redirect completion) |
| `/` (index) | `Dashboard` | `RequireAuth` → `AppShell` | ✅ live |
| `/customers` | `CustomersList` | `RequireAuth` → `AppShell` → `RequireRoutePermission(READ_CUSTOMER)` | ✅ live |
| `/customers/:id` | `CustomerDetail` | `RequireAuth` → `AppShell` → `RequireRoutePermission(READ_CUSTOMER)` | ✅ live |
| `/accounts` | `AccountsList` | `RequireAuth` → `AppShell` → `RequireRoutePermission(READ_ACCOUNT)` | ✅ live |
| `/accounts/:id` | `AccountDetail` | `RequireAuth` → `AppShell` → `RequireRoutePermission(READ_ACCOUNT)` | ✅ live |
| `/approvals` | `ApprovalsInbox` | `RequireAuth` → `AppShell` → `RequireAnyRoutePermission(APPROVE_ACCOUNT ∨ MANAGE_MAKER_CHECKER)` | ✅ live |
| `/approvals/config` | `MakerCheckerConfig` | `RequireAuth` → `AppShell` → `RequireRoutePermission(MANAGE_MAKER_CHECKER)` | ✅ live (declared **before** `:taskId` so the static segment wins) |
| `/approvals/:taskId` | `ApprovalDetail` | `RequireAuth` → `AppShell` → `RequireAnyRoutePermission(APPROVE_ACCOUNT ∨ MANAGE_MAKER_CHECKER)` | ✅ live |

Domain routes below are **scaffolded in the sidebar nav** (`src/layout/nav-config.ts`) but not yet
wired into the router — each lands with its per-domain sub-plan. The nav filters items by the
operator's authorities via `visibleNav()`.

| Nav group | Item | Route | Required permission |
|-----------|------|-------|---------------------|
| Overview | Dashboard | `/` | — (always visible) |
| Approvals | Approvals | `/approvals` ✅ wired | `APPROVE_ACCOUNT` ∨ `MANAGE_MAKER_CHECKER` — carries a live pending-count badge (`badgeKey: 'approvals'`) |
| Approvals | Maker-Checker Config | `/approvals/config` ✅ wired | `MANAGE_MAKER_CHECKER` |
| Banking | Customers | `/customers` ✅ wired | `READ_CUSTOMER` |
| Banking | Accounts | `/accounts` ✅ wired | `READ_ACCOUNT` |
| Banking | Deposits | `/deposits` | `READ_ACCOUNT` |
| Banking | Loans | `/loans` | `READ_LOAN` |
| Banking | Payments | `/payments` | `INITIATE_PAYMENT` |
| Banking | Teller / Cash | `/teller` | `DEPOSIT` |
| Banking | Charges | `/charges` | `READ_ACCOUNT` |
| Finance | Accounting | `/accounting` | `RUN_REPORT` |
| Finance | Reports | `/reports` | `RUN_REPORT` |
| Finance | Compliance | `/compliance` | `RUN_REPORT` |
| Admin | Offices / Staff | `/offices` | `UPDATE_CUSTOMER` |
| Admin | Roles | `/roles` | `UPDATE_CUSTOMER` |
| Admin | Audit | `/audit` | `RUN_REPORT` |

## API client & error seam

`createApiClient` (`src/api/client.ts`) wraps `openapi-fetch` with an auth middleware that injects
`Authorization: Bearer <token>` from the active provider. Responses use the engine envelope
`{ data, meta{requestId,timestamp}, errors[{code,message,field,docsUrl}] }` with Spring `Page<T>`
inside `data`. Consumers call `unwrapResult<T>(result)` (`src/api/envelope.ts`) which surfaces any
non-2xx status or non-empty `errors[]` as a thrown `ApiError` — never silently destructures `data`.
Mutation errors are toasted globally via the `MutationCache` `onError` in `src/app/providers.tsx`.

### Engine endpoints consumed

| Endpoint | Used by | Notes |
|----------|---------|-------|
| `GET /baas/v1/customers` | `useRecentCustomers` | Recent-customers table (Spring `Page`) — dashboard widget |
| `GET /baas/v1/customers` | `useCustomers` | Paginated list with `kycStatus` and `search` query filters |
| `POST /baas/v1/customers` | `useCreateCustomer` | Create customer; optional fields (`email`, `phone`, `dateOfBirth`, `gender`, `externalReference`, `bvn`, `nin`) omitted when undefined |
| `GET /baas/v1/customers/{id}` | `useCustomer` | Customer detail; BVN and NIN returned masked (`bvnMasked`, `ninMasked`) |
| `PUT /baas/v1/customers/{id}` | `useUpdateCustomer` | Profile update (name, email, phone, DOB, gender); invalidates detail + list |
| `POST /baas/v1/customers/{id}/{activate&#124;suspend&#124;reactivate&#124;close}` | `useKycTransition` | KYC state-machine transitions; `reason` body field is required (400 on blank) |
| `GET /baas/v1/customers/{id}/kyc-events` | `useCustomerKycEvents` | KYC history timeline (`fromStatus`, `toStatus`, `reason`, `changedBy`, `changedAt`) |
| `GET /baas/v1/accounts` | `useAccounts` | Paginated list with `status` (ACTIVE&#124;FROZEN&#124;CLOSED) and `search` (account-number prefix) filters |
| `POST /baas/v1/accounts` | `useOpenAccount` | Open account against a customer; optional `openingDeposit` (≥ 0) writes one CREDIT transaction |
| `GET /baas/v1/accounts/{id}` | `useAccount` | Account detail (balance, availableBalance, minimumBalance, overdraft, openedAt) |
| `POST /baas/v1/accounts/{id}/{deposit&#124;withdraw}` | `useDeposit`/`useWithdraw` | Money movement; deposit allowed on ACTIVE+FROZEN, withdraw on ACTIVE only |
| `POST /baas/v1/accounts/{id}/{freeze&#124;unfreeze&#124;close}` | `useAccountTransition` | Lifecycle state machine; `reason` body required (400 on blank); gated by `UPDATE_ACCOUNT` |
| `GET /baas/v1/accounts/{id}/status-events` | `useAccountStatusEvents` | Append-only lifecycle history (`fromStatus`, `toStatus`, `reason`, `changedBy`, `changedAt`) |
| `GET /baas/v1/accounts/{id}/transactions` | `useAccountTransactions` | Paginated CREDIT/DEBIT ledger (`amount`, `runningBalance`, `reference`, `createdAt`) |
| `GET /baas/v1/dashboard/summary` | `useDashboardSummary` | KPI tiles (customers, deposits, KYC-pending, cards). `cardsIssued` may be null → em-dash tile |
| `GET /baas/v1/operators/me` | PKCE provider (`fetchOperatorAuthorities`) | Authoritative operator permission codes for RBAC (not in the Keycloak token) |
| `GET /baas/v1/maker-checker/tasks` | `useApprovalTasks` / `usePendingApprovalsCount` | Approvals inbox + nav badge; `status`/`type` filters; returns a plain `List<TaskResponse>` (NOT a Page). Badge reuses the PENDING query key (45s `refetchInterval`) |
| `GET /baas/v1/maker-checker/tasks/{id}` | `useApprovalTask` | Task detail incl. live dry-run `valid` / `wouldFailBecause` |
| `POST /baas/v1/maker-checker/tasks/{id}/{approve&#124;reject}` | `useApproveTask` / `useRejectTask` | Four-eyes approve (no body) / reject (`{reason}`); invalidates inbox + detail + badge |
| `GET /baas/v1/maker-checker/config` | `useMakerCheckerConfig` | Per-command guard config; **admin-gated** (`MANAGE_MAKER_CHECKER`) — the hook maps 403 → `[]` so the accounts guard-check tolerates non-admin operators |
| `PUT /baas/v1/maker-checker/config` | `useUpdateMakerCheckerConfig` | Enable/disable a command's guard; `409 NO_ELIGIBLE_APPROVER` surfaced inline |

**Account-open maker-checker guard.** When `ACCOUNT_OPEN` is guarded, a bank operator cannot open accounts (the engine returns `403 MAKER_MUST_BE_PARTNER_USER` — only partner users can be makers). Handled two ways: **reactive** — `toToastMessage` (`src/api/query.ts`) maps that code to a friendly toast via the global `MutationCache` sink; **proactive** — `AccountsList` reads `useMakerCheckerConfig()` and, when `ACCOUNT_OPEN` is enabled, replaces the "Open account" button with a note linking to Approvals (admin-only, since `GET /config` is admin-gated; the reactive toast is the all-operators backstop). No client-side environment signal exists, so the proactive note can't gate on PRODUCTION — the reactive path is the always-correct fallback.

New paths are hand-seeded into `src/api/schema.d.ts` (the committed OpenAPI snapshot) until the next
`npm run gen:api` against a live engine regenerates it. **Session 21 seeded the 6 `/baas/v1/maker-checker/**`
paths** (typed-literal paths, options cast `as never` — matching the rest of the app).

### Known follow-ups (Customers track)

- **Customers query-key namespacing review** — `useCustomers` (list page) and the dashboard's
  `useRecentCustomers` widget both key under `qk.list('customers', …)`. Their argument objects differ
  (full-list filters vs the recent-widget's size param), so the keys are distinct and there is no live
  cache collision today; a deliberate review should confirm the namespacing is intentional and consider
  a dedicated `['customers', 'recent']` key for the dashboard widget to make the separation explicit.
  (Surfaced FE Task 1.)

- **`CommandModal` reset-on-open** — the shared `CommandModal` does not `form.reset()` when
  reopened, so the Customers track mounts its create/edit and KYC modals conditionally
  (`{open && <Modal />}`) to get a fresh form on each open. A Foundation-level fix — resetting the
  form on the `open` transition inside `CommandModal` — would let always-mounted modals reset too and
  remove the need for the conditional-mount workaround. (Surfaced FE Tasks 5–6.)

### Known follow-ups (Accounts track)

- **Accounts query-key namespacing review** — `useAccounts` (list page) keys under
  `qk.list('accounts', …)`, distinct from every `qk.list('customers', …)` key, so there is no
  cross-feature cache collision today (different list domain). A deliberate review should confirm
  this stays true if a future dashboard adds an accounts widget; consider a dedicated
  `['accounts', 'recent']` key for any such widget to keep the separation explicit. (Surfaced FE Task 1–2.)

- **Shared `formatMoney` helper** — the Accounts track added `formatMoney(amount, currencyCode)` to
  `src/lib/format.ts` (used by the accounts list, detail, and ledger to render balances and
  transaction amounts consistently). Future money-rendering features should reuse this helper rather
  than re-deriving `Intl.NumberFormat` per call site. (Surfaced FE Tasks 1–6.)

- **`noValidate` on the shared `CommandModal` `<form>`** — a Foundation change made during the
  Accounts track: the `CommandModal` `<form>` now sets `noValidate`, so React Hook Form + Zod own all
  validation across every modal (the browser's native HTML5 constraint validation no longer competes
  with — or pre-empts — RHF's error surfacing). Future modal authors get RHF/Zod-only validation for
  free; do not re-add native `required`/`pattern`-driven validation expecting the browser to enforce
  it. (Surfaced during the Accounts track Foundation work.)

- **Transaction-ledger pagination UI** — `useAccountTransactions` supports `page`/`size`, but the
  account detail page renders only page 0 (newest 20) with no next/prev controls, so an account with
  > 20 transactions silently shows just the most recent page. Functionally fine for the MVP (newest
  transactions first); wiring the existing `page`/`size` params to pagination controls is a UX
  follow-up. (Surfaced FE final track review.)

- **Per-section error states on detail sub-queries** — the ledger and status-history sub-queries
  (`useAccountTransactions`, `useAccountStatusEvents`) fall back to an empty list on error, so a
  transient fetch failure is indistinguishable from a genuinely empty ledger/history (only
  `useAccount` gates the page render). This mirrors `customer-detail.tsx`'s quiet-fallback pattern; a
  dedicated per-section error row is a follow-up. (Surfaced FE final track review.)

## Local development

```bash
cd baas-backoffice
cp .env.example .env            # dev-auth on by default
npm ci
npm run dev                     # http://localhost:3001
npm run gen:api                 # regenerate src/api/schema.d.ts from live OpenAPI
```

## Verification

```bash
npm run typecheck               # tsc -b (composite project)
npm test                        # vitest run
npm run build                   # tsc -b && vite build
npm run test:e2e                # Playwright (webServer self-starts dev server with dev-auth)
```

## CI / deployment

`.github/workflows/baas-backoffice-ci.yml` mirrors `baas-engine-ci.yml`:

- **test** — Node 22, `npm ci`, `typecheck`, `npm test`
- **e2e** — Node 22, `npm ci`, `npx playwright install --with-deps chromium`, `npm run test:e2e`
  (uploads `playwright-report/` on failure)
- **build-and-push** (push to `main` only) — multi-stage Docker (`node:22-alpine` build →
  `nginx:1.27-alpine` serve), published to GHCR with provenance + SBOM
- **security-scan / pr-security-scan** — Trivy (image on push, filesystem on PR) → GitHub Security tab

Kubernetes manifests live in `infrastructure/k8s/base/` (Kustomize). Runtime config is injected by the
cluster (env / ConfigMap on the deploying side), not baked into the image.
