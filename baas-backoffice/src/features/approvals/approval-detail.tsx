import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/page-header';
import { RequirePermission } from '@/components/require-permission';
import { Button } from '@/components/ui/button';
import { PERMISSIONS } from '@/lib/rbac';
import { formatDateTime } from '@/lib/format';
import { useApprovalTask, useApproveTask, useRejectTask } from './use-approvals';
import { TaskStatusBadge } from './task-status-badge';
import { CommandSummary, renderCommandLabel } from './command-renderers';
import { ApprovalActionModal, type ApprovalCommand } from './approval-action-modal';

export function ApprovalDetail() {
  const { taskId = '' } = useParams();
  const query = useApprovalTask(taskId);
  const approve = useApproveTask(taskId);
  const reject = useRejectTask(taskId);
  const [action, setAction] = useState<ApprovalCommand | null>(null);

  if (query.isError) return <p className="px-4 py-10 text-center text-sm text-danger">Couldn't load this task.</p>;
  if (!query.data) return <p className="px-4 py-10 text-center text-sm text-muted">Loading…</p>;
  const task = query.data;
  const isPending = task.status === 'PENDING';

  return (
    <div className="space-y-4">
      <PageHeader
        title={renderCommandLabel(task.commandType)}
        action={<Link to="/approvals" className="text-sm text-brand-primary">← Back to Approvals</Link>}
      />
      <div className="flex items-center gap-3">
        <TaskStatusBadge status={task.status} />
        {isPending && (
          task.valid
            ? <span className="text-sm text-success">✓ Would succeed if approved now</span>
            : <span className="text-sm text-warning">⚠ Would currently fail: {task.wouldFailBecause ?? 'validation would fail'}</span>
        )}
      </div>

      <section className="rounded-[var(--radius-control)] border border-border p-4">
        <CommandSummary commandType={task.commandType} payload={task.payload} />
      </section>

      <section className="rounded-[var(--radius-control)] border border-border p-4 text-sm">
        <p><span className="text-muted">Maker: </span><span className="font-mono text-xs">{task.madeBy}</span></p>
        <p><span className="text-muted">Submitted: </span>{formatDateTime(task.madeAt)}</p>
        {task.checkedBy && <p><span className="text-muted">Checked by: </span><span className="font-mono text-xs">{task.checkedBy}</span></p>}
        {task.resultId && task.commandType === 'ACCOUNT_OPEN' && (
          <p><span className="text-muted">Result: </span><Link to={`/accounts/${task.resultId}`} className="text-brand-primary">View account</Link></p>
        )}
        {task.rejectReason && <p><span className="text-muted">Reason: </span>{task.rejectReason}</p>}
      </section>

      {isPending && (
        <RequirePermission code={PERMISSIONS.APPROVE_ACCOUNT}>
          <div className="flex gap-2">
            <Button onClick={() => setAction('approve')}>Approve</Button>
            <Button variant="outline" onClick={() => setAction('reject')}>Reject</Button>
          </div>
        </RequirePermission>
      )}

      {action && (
        <ApprovalActionModal
          open
          command={action}
          onOpenChange={(o) => !o && setAction(null)}
          onConfirm={async (reason) => {
            if (action === 'approve') await approve.mutateAsync();
            else await reject.mutateAsync({ reason: reason ?? '' });
            setAction(null);
          }}
        />
      )}
    </div>
  );
}
