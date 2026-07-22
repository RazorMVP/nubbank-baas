import { usePendingApprovalsCount } from './use-approvals';

export function ApprovalsNavBadge() {
  const count = usePendingApprovalsCount();
  if (count <= 0) return null;
  return (
    <span className="ml-auto rounded-full bg-brand-primary px-1.5 py-0.5 text-[10px] font-semibold text-white">
      {count > 9 ? '9+' : count}
    </span>
  );
}
