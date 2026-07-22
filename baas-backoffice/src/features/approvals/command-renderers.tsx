import type { ReactElement, ReactNode } from 'react';
import { formatMoney } from '@/lib/format';

interface CommandRenderer {
  label: string;
  Summary: (props: { payload: Record<string, unknown> }) => ReactElement;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between border-b border-border/50 py-1.5 text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-medium">{children}</span>
    </div>
  );
}

const ACCOUNT_OPEN: CommandRenderer = {
  label: 'Open account',
  Summary: ({ payload }) => {
    const currency = typeof payload.currencyCode === 'string' ? payload.currencyCode : 'NGN';
    const deposit = typeof payload.openingDeposit === 'number' ? payload.openingDeposit : null;
    return (
      <div>
        <Field label="Customer">{String(payload.customerId ?? '—')}</Field>
        <Field label="Account type">{String(payload.accountTypeLabel ?? '—')}</Field>
        <Field label="Currency">{currency}</Field>
        <Field label="Opening deposit">{deposit == null ? '—' : formatMoney(deposit, currency)}</Field>
      </div>
    );
  },
};

const REGISTRY: Record<string, CommandRenderer> = { ACCOUNT_OPEN };

export function renderCommandLabel(commandType: string): string {
  return REGISTRY[commandType]?.label ?? commandType;
}

export function CommandSummary({ commandType, payload }: { commandType: string; payload: string }) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    parsed = undefined;
  }
  // Parse failure or non-object payload → show the raw bytes so the operator sees the actual command.
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return <pre className="overflow-x-auto rounded bg-border/20 p-3 text-xs">{payload}</pre>;
  }
  const record = parsed as Record<string, unknown>;
  const renderer = REGISTRY[commandType];
  if (renderer) return <renderer.Summary payload={record} />;
  return <pre className="overflow-x-auto rounded bg-border/20 p-3 text-xs">{JSON.stringify(record, null, 2)}</pre>;
}
