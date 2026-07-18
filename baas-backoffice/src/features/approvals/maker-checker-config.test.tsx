import type { ReactNode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi } from 'vitest';
import { ApiClientProvider } from '@/api/context';
import { MakerCheckerConfig } from './maker-checker-config';

function wrap(getResult: unknown, putResult: unknown) {
  const client = { GET: vi.fn(async () => getResult), PUT: vi.fn(async () => putResult) };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ApiClientProvider client={client as never}><QueryClientProvider client={qc}>{children}</QueryClientProvider></ApiClientProvider>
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
  it('shows a message when the config list fails to load', async () => {
    const { Wrapper } = wrap(err(500, 'ERR_HTTP_500', 'boom'), ok(null));
    render(<MakerCheckerConfig />, { wrapper: Wrapper });
    expect(await screen.findByText(/couldn't load configuration/i)).toBeInTheDocument();
  });
});
