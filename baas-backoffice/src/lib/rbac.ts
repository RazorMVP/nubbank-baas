/** Engine permission codes (V2 migration). No ROLE_ prefix — matches
   @PreAuthorize("hasAuthority('CODE')"). */
export const PERMISSIONS = {
  READ_CUSTOMER: 'READ_CUSTOMER',
  CREATE_CUSTOMER: 'CREATE_CUSTOMER',
  UPDATE_CUSTOMER: 'UPDATE_CUSTOMER',
  READ_ACCOUNT: 'READ_ACCOUNT',
  CREATE_ACCOUNT: 'CREATE_ACCOUNT',
  UPDATE_ACCOUNT: 'UPDATE_ACCOUNT',
  DEPOSIT: 'DEPOSIT',
  WITHDRAW: 'WITHDRAW',
  READ_LOAN: 'READ_LOAN',
  CREATE_LOAN: 'CREATE_LOAN',
  APPROVE_LOAN: 'APPROVE_LOAN',
  DISBURSE_LOAN: 'DISBURSE_LOAN',
  INITIATE_PAYMENT: 'INITIATE_PAYMENT',
  RUN_REPORT: 'RUN_REPORT',
  // Spec B (V8 migration) — maker-checker.
  APPROVE_ACCOUNT: 'APPROVE_ACCOUNT',
  MANAGE_MAKER_CHECKER: 'MANAGE_MAKER_CHECKER',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export function hasPermission(
  authorities: readonly string[],
  required: string | undefined,
): boolean {
  if (!required) return true;
  return authorities.includes(required);
}

export function hasAnyPermission(
  authorities: readonly string[],
  required: readonly string[],
): boolean {
  return required.length === 0 || required.some((c) => authorities.includes(c));
}
