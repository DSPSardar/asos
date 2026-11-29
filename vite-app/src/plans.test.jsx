// src/plans.test.jsx — the site only advertises plans an account can be on,
// with the limits the backend enforces, and shows no invented prices.
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PLANS, planByKey, planFeatureLines } from '@lib/plans';

const subscription = vi.fn();
vi.mock('@lib/api', () => ({
  billingAPI: {
    subscription: (...a) => subscription(...a),
    listManualPayments: () => Promise.resolve({ data: [] }),
    submitManualPayment: vi.fn(),
  },
}));

import Pricing from '@components/landing/Pricing';
import Billing from '@pages/Billing';

const MONEY = /[$€£]\s?\d|\bPKR\s?\d|\bRs\.?\s?\d|\d\s?\/\s?(mo|month)/i;

// Braces matter: Vitest treats a function RETURNED from beforeEach as a
// teardown hook and calls it after the test. mockReset() returns the mock
// itself, so `() => subscription.mockReset()` would invoke the mock again.
beforeEach(() => { subscription.mockReset(); });

describe('plans', () => {
  it('are the three the backend knows, with its limits', () => {
    expect(PLANS.map((p) => p.key)).toEqual(['FREE', 'PRO', 'ENTERPRISE']);
    // Mirrors PLANS in backend/src/modules/billing/billing.service.js.
    expect(planByKey('FREE').limits).toMatchObject({ contacts: 100, messages: 1000, aiTokens: 100000 });
    expect(planByKey('PRO').limits).toMatchObject({ contacts: 5000, messages: 50000, aiTokens: 5000000 });
    expect(planByKey('ENTERPRISE').limits).toMatchObject({ contacts: 99999, messages: 999999, aiTokens: 100000000 });
    expect(planFeatureLines(planByKey('PRO'))).toEqual([
      '5,000 contacts', '50,000 messages a month', '5 million AI tokens a month', '200,000 sandbox tokens a day',
    ]);
    expect(planByKey('STARTER')).toBeNull();
  });
});

describe('landing pricing', () => {
  it('shows Free, Pro and Enterprise with no prices, no yearly switch and no "most popular"', () => {
    render(<Pricing />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Free', 'Pro', 'Enterprise']);
    const section = screen.getByRole('region', { name: /start free/i });
    expect(section.textContent).not.toMatch(MONEY);
    expect(section.textContent).not.toMatch(/starter|growth|agency|most popular|recommended|save \d+%|yearly|14-day/i);
    expect(screen.getByRole('link', { name: 'Ask for Pro pricing' })).toHaveAttribute('href', expect.stringMatching(/^mailto:/));
    expect(screen.getByRole('link', { name: 'Build my agent' })).toHaveAttribute('href', '/auth?tab=register');
  });
});

describe('billing page', () => {
  const renderBilling = () => render(<MemoryRouter><Billing /></MemoryRouter>);

  it('shows the account\'s real plan and usage, not sample figures', async () => {
    subscription.mockResolvedValue({ data: {
      plan: 'FREE', status: 'TRIALING', currentPeriodEnd: null, cancelAtPeriodEnd: false,
      limits: { contacts: { used: 12, limit: 100 }, messages: { used: 250, limit: 1000 }, aiTokens: { used: 96000, limit: 100000 } },
    } });
    renderBilling();

    const plan = await screen.findByRole('region', { name: 'Your plan' });
    expect(within(plan).getByRole('heading', { name: 'Free plan' })).toBeInTheDocument();
    expect(within(plan).getByText('No payment needed on this plan')).toBeInTheDocument();

    const usage = screen.getByRole('region', { name: 'Usage' });
    expect(usage.textContent).toMatch(/12 of 100/);
    expect(usage.textContent).toMatch(/96,000 of 100,000/);
    expect(within(usage).getByRole('progressbar', { name: 'AI tokens used' })).toHaveAttribute('aria-valuenow', '96');

    const plans = screen.getByRole('region', { name: 'Plans' });
    expect(within(plans).getByText('Your plan')).toBeInTheDocument();
    expect(within(plans).getByRole('link', { name: 'Ask for Pro pricing' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$149|Renews 1 May|inv-2026|Agency|Starter|Growth/);
    expect(plans.textContent).not.toMatch(MONEY);
  });

  it('shows a paid plan with its paid-through date', async () => {
    subscription.mockResolvedValue({ data: {
      plan: 'PRO', status: 'ACTIVE', currentPeriodEnd: '2027-01-15T00:00:00.000Z',
      limits: { contacts: { used: 1, limit: 5000 }, messages: { used: 1, limit: 50000 }, aiTokens: { used: 1, limit: 5000000 } },
    } });
    renderBilling();
    const plan = await screen.findByRole('region', { name: 'Your plan' });
    expect(within(plan).getByRole('heading', { name: 'Pro plan' })).toBeInTheDocument();
    expect(within(plan).getByText(/paid through/i)).toHaveTextContent('2027');
    expect(screen.queryByRole('link', { name: 'Ask for Pro pricing' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ask for Enterprise pricing' })).toBeInTheDocument();
  });

  it('says so when the plan cannot be loaded, and still offers the plans', async () => {
    subscription.mockRejectedValue(new Error('Subscription not found'));
    renderBilling();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Subscription not found');
    expect(subscription).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: 'Plans' })).toBeInTheDocument();
  });
});
