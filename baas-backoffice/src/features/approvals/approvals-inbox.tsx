import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { PageHeader } from '@/components/page-header';
import { DataTable } from '@/components/data-table';
import { useApprovalTasks, type ApprovalTask, type TaskStatus } from './use-approvals';
import { TaskStatusBadge } from './task-status-badge';
import { renderCommandLabel } from './command-renderers';
import { formatDateTime, humanizeStatus } from '@/lib/format';

const STATUSES: TaskStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
const col = createColumnHelper<ApprovalTask>();
// All display() columns so every TValue is unknown — a typed accessor would make the
// helper array heterogeneous in TValue, which TanStack can't unify to one ColumnDef
// (same reasoning as accounts-list.tsx).
const columns = [
  col.display({
    id: 'command',
    header: 'Command',
    cell: (ctx) => (
      <Link to={`/approvals/${ctx.row.original.id}`} className="font-medium text-brand-primary">
        {renderCommandLabel(ctx.row.original.commandType)}
      </Link>
    ),
  }),
  col.display({ id: 'status', header: 'Status', cell: (ctx) => <TaskStatusBadge status={ctx.row.original.status} /> }),
  col.display({ id: 'maker', header: 'Maker', cell: (ctx) => <span className="font-mono text-xs">{ctx.row.original.madeBy}</span> }),
  col.display({ id: 'submitted', header: 'Submitted', cell: (ctx) => formatDateTime(ctx.row.original.madeAt) }),
];

export function ApprovalsInbox() {
  const [status, setStatus] = useState<TaskStatus | ''>('PENDING');
  const query = useApprovalTasks({ status: status || undefined });
  return (
    <div className="space-y-4">
      <PageHeader title="Approvals" />
      <select
        aria-label="Filter by status"
        className="h-9 rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm shadow-sm"
        value={status}
        onChange={(e) => setStatus(e.target.value as TaskStatus | '')}
      >
        <option value="">All statuses</option>
        {STATUSES.map((s) => <option key={s} value={s}>{humanizeStatus(s)}</option>)}
      </select>
      {query.isError ? (
        <p className="px-4 py-10 text-center text-sm text-danger">Couldn't load approvals.</p>
      ) : (
        <DataTable
          columns={columns}
          data={query.data ?? []}
          emptyMessage={query.isLoading ? 'Loading…' : 'No approvals'}
        />
      )}
    </div>
  );
}
