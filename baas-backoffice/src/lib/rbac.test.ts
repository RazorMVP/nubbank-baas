import { describe, it, expect } from 'vitest';
import { hasPermission, hasAnyPermission, PERMISSIONS } from './rbac';

describe('hasPermission', () => {
  it('is true when the authority is present', () => {
    expect(hasPermission(['READ_CUSTOMER', 'CREATE_CUSTOMER'], 'CREATE_CUSTOMER')).toBe(true);
  });
  it('is false when absent', () => {
    expect(hasPermission(['READ_CUSTOMER'], 'CREATE_CUSTOMER')).toBe(false);
  });
  it('treats undefined permission requirement as always allowed', () => {
    expect(hasPermission([], undefined)).toBe(true);
  });
  it('exposes engine permission code constants', () => {
    expect(PERMISSIONS.READ_CUSTOMER).toBe('READ_CUSTOMER');
    expect(PERMISSIONS.APPROVE_LOAN).toBe('APPROVE_LOAN');
  });
});

describe('rbac maker-checker', () => {
  it('exposes the new permission codes', () => {
    expect(PERMISSIONS.APPROVE_ACCOUNT).toBe('APPROVE_ACCOUNT');
    expect(PERMISSIONS.MANAGE_MAKER_CHECKER).toBe('MANAGE_MAKER_CHECKER');
  });
  it('hasAnyPermission is true if any code is held, false if none, true if list empty', () => {
    expect(hasAnyPermission(['APPROVE_ACCOUNT'], ['APPROVE_ACCOUNT', 'MANAGE_MAKER_CHECKER'])).toBe(true);
    expect(hasAnyPermission(['READ_ACCOUNT'], ['APPROVE_ACCOUNT', 'MANAGE_MAKER_CHECKER'])).toBe(false);
    expect(hasAnyPermission([], [])).toBe(true);
  });
});
