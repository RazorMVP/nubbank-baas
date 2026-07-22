import { z } from 'zod';
import { CommandModal } from '@/components/command-modal';
import { FormField } from '@/components/form-field';
import { Input } from '@/components/ui/input';

export type ApprovalCommand = 'approve' | 'reject';

const approveSchema = z.object({});
const rejectSchema = z.object({ reason: z.string().trim().min(1, 'Reason is required') });

export function ApprovalActionModal({
  open,
  command,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  command: ApprovalCommand;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason?: string) => void | Promise<void>;
}) {
  if (command === 'reject') {
    return (
      <CommandModal
        open={open}
        onOpenChange={onOpenChange}
        title="Reject task"
        submitLabel="Reject"
        schema={rejectSchema}
        defaultValues={{ reason: '' }}
        onSubmit={async (v) => {
          await onConfirm(v.reason);
        }}
      >
        {(form) => (
          <FormField label="Reason" error={form.formState.errors.reason?.message}>
            <Input {...form.register('reason')} />
          </FormField>
        )}
      </CommandModal>
    );
  }
  return (
    <CommandModal
      open={open}
      onOpenChange={onOpenChange}
      title="Approve task"
      submitLabel="Approve"
      schema={approveSchema}
      defaultValues={{}}
      onSubmit={async () => {
        await onConfirm(undefined);
      }}
    >
      {() => (
        <p className="text-sm text-muted">
          Approving replays the command against current data and creates the resource, attributed to the maker.
        </p>
      )}
    </CommandModal>
  );
}
