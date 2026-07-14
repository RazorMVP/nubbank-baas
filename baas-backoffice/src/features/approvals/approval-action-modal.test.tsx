import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { ApprovalActionModal } from './approval-action-modal';

describe('ApprovalActionModal', () => {
  it('approve: confirms with no reason', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ApprovalActionModal open command="approve" onOpenChange={() => {}} onConfirm={onConfirm} />);
    expect(screen.getByRole('heading', { name: /approve/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /approve/i }));
    expect(onConfirm).toHaveBeenCalledWith(undefined);
  });

  it('reject: requires a reason then submits it', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ApprovalActionModal open command="reject" onOpenChange={() => {}} onConfirm={onConfirm} />);
    expect(screen.getByRole('heading', { name: /reject/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /reject/i }));
    expect(await screen.findByText(/reason is required/i)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/reason/i), 'stale data');
    await userEvent.click(screen.getByRole('button', { name: /reject/i }));
    expect(onConfirm).toHaveBeenCalledWith('stale data');
  });
});
