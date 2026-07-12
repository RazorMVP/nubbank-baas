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

async function fetchTasks(
  client: ReturnType<typeof useApiClient>,
  query: Record<string, unknown>,
): Promise<ApprovalTask[]> {
  const result = await client.GET('/baas/v1/maker-checker/tasks' as never, { params: { query } } as never);
  return unwrapResult<ApprovalTask[]>(result);
}

export function useApprovalTasks(filter: { status?: TaskStatus; type?: string }) {
  const client = useApiClient();
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.type) query.type = filter.type;
  return useQuery<ApprovalTask[]>({
    queryKey: qk.list(DOMAIN, query),
    queryFn: () => fetchTasks(client, query),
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
    queryFn: () => fetchTasks(client, { status: 'PENDING' }),
    refetchInterval: 45_000,
  });
  return q.data?.length ?? 0;
}

function invalidateTask(qc: ReturnType<typeof useQueryClient>, id: string): void {
  qc.invalidateQueries({ queryKey: [DOMAIN, 'list'] });
  qc.invalidateQueries({ queryKey: qk.detail(DOMAIN, id) });
}
