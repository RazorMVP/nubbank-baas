import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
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
    expect(screen.getByLabelText('Filter by status')).toBeInTheDocument();
    // Scope to the table so the row's status badge doesn't collide with the filter's <option>.
    expect(within(screen.getByRole('table')).getByText('PENDING')).toBeInTheDocument();
  });
  it('shows an empty message when there are no tasks', async () => {
    render(<ApprovalsInbox />, { wrapper: wrap(ok([])) });
    expect(await screen.findByText(/no approvals/i)).toBeInTheDocument();
  });
});
