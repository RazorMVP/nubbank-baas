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
    expect((client.GET.mock.calls[0] as unknown[])[1]).toStrictEqual({ params: { query: { status: 'PENDING' } } });
  });

  it('useApprovalTasks includes both filters when provided', async () => {
    const { Wrapper, client } = makeWrapper(ok([TASK]));
    const { result } = renderHook(() => useApprovalTasks({ status: 'APPROVED', type: 'ACCOUNT_OPEN' }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.GET).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks', { params: { query: { status: 'APPROVED', type: 'ACCOUNT_OPEN' } } });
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
    expect(client.POST).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks/{id}/approve', { params: { path: { id: 't1' } } });
  });

  it('useRejectTask POSTs the reason', async () => {
    const { Wrapper, client } = makeWrapper(ok({ ...TASK, status: 'REJECTED' }));
    const { result } = renderHook(() => useRejectTask('t1'), { wrapper: Wrapper });
    await result.current.mutateAsync({ reason: 'nope' });
    expect(client.POST).toHaveBeenCalledWith('/baas/v1/maker-checker/tasks/{id}/reject', { params: { path: { id: 't1' } }, body: { reason: 'nope' } });
  });

  it('useMakerCheckerConfig resolves [] on 403 instead of throwing', async () => {
    const { Wrapper } = makeWrapper(errEnv(403, 'ERR_FORBIDDEN'));
    const { result } = renderHook(() => useMakerCheckerConfig(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
  });

  it('useMakerCheckerConfig surfaces non-403 errors', async () => {
    const { Wrapper } = makeWrapper(errEnv(500, 'ERR_HTTP_500'));
    const { result } = renderHook(() => useMakerCheckerConfig(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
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
