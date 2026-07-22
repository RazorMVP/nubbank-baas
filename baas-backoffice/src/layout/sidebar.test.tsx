import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import { Sidebar } from './sidebar';
import { ApiClientProvider } from '@/api/context';
import { AuthContextProvider } from '@/auth/context';
import { createDevAuthProvider } from '@/auth/dev-provider';

// The Approvals nav badge calls useApiClient() + useQuery, so the sidebar now
// needs API + Query providers even for tests that never assert on the badge.
function renderSidebar(authorities: string[]) {
  const provider = createDevAuthProvider({ token: 't', authorities, user: null });
  const client = {
    GET: vi.fn(async () => ({ data: { data: [], meta: null, errors: null }, error: undefined, response: new Response(null, { status: 200 }) })),
    POST: vi.fn(),
    PUT: vi.fn(),
  } as never;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AuthContextProvider provider={provider}>
      <ApiClientProvider client={client}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/']}>
            <Sidebar />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>
    </AuthContextProvider>,
  );
}

describe('Sidebar', () => {
  it('shows the NubBank brand and permitted nav labels when expanded', () => {
    renderSidebar(['READ_CUSTOMER']);
    expect(screen.getByText('NubBank')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /customers/i })).toBeInTheDocument();
  });

  it('toggles collapse via the control', async () => {
    renderSidebar(['READ_CUSTOMER']);
    const toggle = screen.getByRole('button', { name: /collapse sidebar/i });
    await userEvent.click(toggle);
    expect(screen.getByRole('button', { name: /expand sidebar/i })).toBeInTheDocument();
  });
});
