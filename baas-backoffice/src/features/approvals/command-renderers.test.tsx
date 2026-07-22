import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { formatMoney } from '@/lib/format';
import { renderCommandLabel, CommandSummary } from './command-renderers';

describe('command-renderers', () => {
  it('labels ACCOUNT_OPEN and falls back to the raw type', () => {
    expect(renderCommandLabel('ACCOUNT_OPEN')).toBe('Open account');
    expect(renderCommandLabel('WIRE_TRANSFER')).toBe('WIRE_TRANSFER');
  });
  it('summarizes ACCOUNT_OPEN payload fields', () => {
    render(<CommandSummary commandType="ACCOUNT_OPEN"
      payload='{"customerId":"c1","accountTypeLabel":"Savings","currencyCode":"NGN","openingDeposit":2500}' />);
    expect(screen.getByText('Savings')).toBeInTheDocument();
    expect(screen.getByText(/c1/)).toBeInTheDocument();
    expect(screen.getByText(formatMoney(2500, 'NGN'))).toBeInTheDocument();
  });
  it('falls back to formatted JSON for unknown commands', () => {
    render(<CommandSummary commandType="WIRE_TRANSFER" payload='{"amount":10}' />);
    expect(screen.getByText(/"amount": 10/)).toBeInTheDocument();
  });
  it('renders the raw payload on parse failure (no crash)', () => {
    render(<CommandSummary commandType="ACCOUNT_OPEN" payload="not-json" />);
    expect(screen.getByText('not-json')).toBeInTheDocument();
  });
  it('renders the raw payload for a non-object JSON value (e.g. null)', () => {
    render(<CommandSummary commandType="ACCOUNT_OPEN" payload="null" />);
    expect(screen.getByText('null')).toBeInTheDocument();
  });
});
