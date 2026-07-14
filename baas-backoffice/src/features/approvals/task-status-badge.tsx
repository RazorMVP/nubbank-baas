import { StatusBadge, type StatusVariant } from '@/components/status-badge';
import { humanizeStatus } from '@/lib/format';
import type { TaskStatus } from './use-approvals';

const VARIANT: Record<TaskStatus, StatusVariant> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  WITHDRAWN: 'neutral',
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <StatusBadge label={humanizeStatus(status)} variant={VARIANT[status]} />;
}
