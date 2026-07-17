import type { ReactNode } from 'react';
import { render, screen, within, waitFor } from '@testing-library/react';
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
  const client = { GET: vi.fn(async () => getResult), POST: vi.fn(async () => getResult), PUT: vi.fn() };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const auth = createDevAuthProvider({ token: 't', authorities, user: null });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <AuthContextProvider provider={auth}>
      <ApiClientProvider client={client as never}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/approvals/t1']}>
            <Routes><Route path="/approvals/:taskId" element={children} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>
    </AuthContextProvider>
  );
  return { Wrapper, client };
}

describe('ApprovalDetail', () => {
  it('renders the command summary and a green validity banner', async () => {
    const { Wrapper } = wrap(detail());
    render(<ApprovalDetail />, { wrapper: Wrapper });
    expect(await screen.findByText('Savings')).toBeInTheDocument();
    expect(screen.getByText(/would succeed/i)).toBeInTheDocument();
  });
  it('shows an amber banner with the failure reason', async () => {
    const { Wrapper } = wrap(detail({ valid: false, wouldFailBecause: 'Customer c1 not found' }));
    render(<ApprovalDetail />, { wrapper: Wrapper });
    expect(await screen.findByText(/would currently fail/i)).toBeInTheDocument();
    expect(screen.getByText(/customer c1 not found/i)).toBeInTheDocument();
  });
  it('hides Approve/Reject without APPROVE_ACCOUNT', async () => {
    const { Wrapper } = wrap(detail(), ['READ_ACCOUNT']);
    render(<ApprovalDetail />, { wrapper: Wrapper });
    expect(await screen.findByText('Savings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
  });
  it('approve confirms → POSTs the approve endpoint and closes the modal', async () => {
    const { Wrapper, client } = wrap(detail());
    render(<ApprovalDetail />, { wrapper: Wrapper });
    await userEvent.click(await screen.findByRole('button', { name: /^approve$/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /^approve$/i }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks/{id}/approve', { params: { path: { id: 't1' } } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it('reject confirms → POSTs the reject endpoint with the reason', async () => {
    const { Wrapper, client } = wrap(detail());
    render(<ApprovalDetail />, { wrapper: Wrapper });
    await userEvent.click(await screen.findByRole('button', { name: /^reject$/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'stale customer');
    await userEvent.click(within(dialog).getByRole('button', { name: /^reject$/i }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks/{id}/reject',
        { params: { path: { id: 't1' } }, body: { reason: 'stale customer' } }));
  });
});
