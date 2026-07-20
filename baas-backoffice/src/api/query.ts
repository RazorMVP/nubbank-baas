import { ApiError } from './envelope';

/** Stable query keys: [domain, kind, ...]. Used by every domain's hooks. */
export const qk = {
  list: (domain: string, params?: Record<string, unknown>) =>
    [domain, 'list', params] as [string, 'list', Record<string, unknown> | undefined],
  detail: (domain: string, id: string) =>
    [domain, 'detail', id] as [string, 'detail', string],
};

/** Error codes whose raw backend message reads poorly to a bank operator. */
const FRIENDLY: Record<string, string> = {
  MAKER_MUST_BE_PARTNER_USER:
    'Account opening is under maker-checker control for this partner. It must be initiated by a partner user; a bank operator then approves it under Approvals.',
};

export function toToastMessage(error: unknown): string {
  if (error instanceof ApiError) return FRIENDLY[error.code] ?? error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}
