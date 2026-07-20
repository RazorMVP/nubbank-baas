import { describe, it, expect } from 'vitest';
import { NAV_GROUPS, visibleNav } from './nav-config';

describe('nav-config', () => {
  it('groups nav to the engine modules (spec §5)', () => {
    const titles = NAV_GROUPS.map((g) => g.title);
    expect(titles).toEqual(['Overview', 'Approvals', 'Banking', 'Finance', 'Admin']);
  });

  it('filters items by operator authorities', () => {
    const groups = visibleNav(['READ_CUSTOMER']); // only customers visible in Banking
    const banking = groups.find((g) => g.title === 'Banking');
    expect(banking?.items.map((i) => i.label)).toEqual(['Customers']);
  });

  it('drops a group entirely when no items are permitted', () => {
    const groups = visibleNav([]); // no authorities → only Overview (Dashboard has no gate)
    expect(groups.map((g) => g.title)).toEqual(['Overview']);
  });
});

describe('nav-config approvals', () => {
  it('shows Approvals for an approver and for a config admin, hides it for neither', () => {
    const approver = visibleNav(['APPROVE_ACCOUNT']).flatMap((g) => g.items).map((i) => i.to);
    const admin = visibleNav(['MANAGE_MAKER_CHECKER']).flatMap((g) => g.items).map((i) => i.to);
    const none = visibleNav(['READ_ACCOUNT']).flatMap((g) => g.items).map((i) => i.to);
    expect(approver).toContain('/approvals');
    expect(admin).toContain('/approvals');
    expect(none).not.toContain('/approvals');
  });
  it('shows the config sub-item only with MANAGE_MAKER_CHECKER', () => {
    expect(visibleNav(['MANAGE_MAKER_CHECKER']).flatMap((g) => g.items).map((i) => i.to)).toContain('/approvals/config');
    expect(visibleNav(['APPROVE_ACCOUNT']).flatMap((g) => g.items).map((i) => i.to)).not.toContain('/approvals/config');
  });
});
