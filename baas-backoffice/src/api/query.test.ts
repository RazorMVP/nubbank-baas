import { describe, it, expect } from 'vitest';
import { qk, toToastMessage } from './query';
import { ApiError } from './envelope';

describe('qk (query keys)', () => {
  it('builds stable keys with params', () => {
    expect(qk.list('customers', { page: 0, size: 20 })).toEqual([
      'customers',
      'list',
      { page: 0, size: 20 },
    ]);
    expect(qk.detail('customers', 'id-1')).toEqual(['customers', 'detail', 'id-1']);
  });
});

describe('toToastMessage', () => {
  it('uses the ApiError message', () => {
    expect(toToastMessage(new ApiError({ code: 'X', message: 'Boom', field: null, docsUrl: null }))).toBe(
      'Boom',
    );
  });
  it('falls back for unknown errors', () => {
    expect(toToastMessage(new Error('weird'))).toBe('weird');
    expect(toToastMessage('nope')).toBe('Something went wrong');
  });
  it('maps MAKER_MUST_BE_PARTNER_USER to a friendly message', () => {
    const e = new ApiError({ code: 'MAKER_MUST_BE_PARTNER_USER', message: 'raw', field: null, docsUrl: null }, 403);
    expect(toToastMessage(e)).toMatch(/partner user/i);
    expect(toToastMessage(e)).toMatch(/approv/i);
  });
  it('passes through other ApiError messages', () => {
    const e = new ApiError({ code: 'ERR_X', message: 'boom', field: null, docsUrl: null }, 400);
    expect(toToastMessage(e)).toBe('boom');
  });
});
