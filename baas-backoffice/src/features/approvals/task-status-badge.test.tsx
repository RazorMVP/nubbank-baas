import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { humanizeStatus } from '@/lib/format';
import { TaskStatusBadge } from './task-status-badge';
import type { TaskStatus } from './use-approvals';

describe('TaskStatusBadge', () => {
  it.each(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as TaskStatus[])(
    'renders the %s badge with a humanized label',
    (status) => {
      render(<TaskStatusBadge status={status} />);
      expect(screen.getByText(humanizeStatus(status))).toBeInTheDocument();
    },
  );
});
