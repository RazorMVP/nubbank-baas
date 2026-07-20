import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import { ApprovalsNavBadge } from './approvals-nav-badge';

const ok = (data: unknown) => ({ data: { data, meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }) });
function wrap(getResult: unknown) {
  const client = { GET: vi.fn(async () => getResult), POST: vi.fn(), PUT: vi.fn() };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ApiClientProvider client={client as never}><QueryClientProvider client={qc}>{children}</QueryClientProvider></ApiClientProvider>
  );
  return { Wrapper, client };
}
describe('ApprovalsNavBadge', () => {
  it('renders the pending count when > 0', async () => {
    const { Wrapper } = wrap(ok([{ id: 't1' }, { id: 't2' }]));
    render(<ApprovalsNavBadge />, { wrapper: Wrapper });
    expect(await screen.findByText('2')).toBeInTheDocument();
  });
  it('caps the display at 9+', async () => {
    const { Wrapper } = wrap(ok(Array.from({ length: 12 }, (_, i) => ({ id: `t${i}` }))));
    render(<ApprovalsNavBadge />, { wrapper: Wrapper });
    expect(await screen.findByText('9+')).toBeInTheDocument();
  });
  it('renders nothing once the query resolves to zero', async () => {
    const { Wrapper, client } = wrap(ok([]));
    const { container } = render(<ApprovalsNavBadge />, { wrapper: Wrapper });
    await waitFor(() => expect(client.GET).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
