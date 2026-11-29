// src/pages/Billing.jsx — Billing & Plan (route: /billing).
//
// Shows the account's REAL plan and this month's usage, from
// GET /billing/subscription, and the three plans an account can be on
// (src/lib/plans.js). There are no prices and no invoices here: paid plans
// are arranged with the team and paid by bank transfer, which is the panel
// at the bottom of the page.
//
// This page used to be a mock: every account saw "Pro Plan · $149 / month",
// sample invoices and sample usage. Do not reintroduce sample figures on the
// live path. The demo workspace gets its sample from lib/api.js instead.
import React, { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@pages/Layout';
import BankTransferPanel from '@components/billing/BankTransferPanel';
import { billingAPI } from '@lib/api';
import { PLANS, formatCount, planByKey, planFeatureLines } from '@lib/plans';
import { SALES_EMAIL } from '@components/landing/links';

const unwrap = (r) => r?.data ?? r;

const STATUS_LABEL = {
  TRIALING: 'Active', ACTIVE: 'Active', PAST_DUE: 'Payment overdue', CANCELLED: 'Cancelled',
  INCOMPLETE: 'Awaiting payment', UNPAID: 'Unpaid',
};
const STATUS_TONE = {
  TRIALING: 'text-emerald-400', ACTIVE: 'text-emerald-400',
  PAST_DUE: 'text-amber-300', UNPAID: 'text-amber-300', INCOMPLETE: 'text-amber-300', CANCELLED: 'text-rose-300',
};

const formatDate = (iso) => (iso
  ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  : null);

const contactHref = (planName) =>
  `mailto:${SALES_EMAIL}?subject=${encodeURIComponent(`ASOS ${planName} plan pricing`)}`;

export default function Billing() {
  const [sub, setSub] = useState(null);       // null = loading
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  const load = useCallback(() => {
    billingAPI.subscription()
      .then((r) => { setSub(unwrap(r) || {}); setError(null); })
      .catch((e) => { setError(e?.message || 'Could not load your plan'); setSub({}); });
  }, []);
  useEffect(() => { load(); }, [load]);

  const currentKey = sub?.plan || null;
  const current = planByKey(currentKey);

  return (
    <div className="relative">
      <PageHeader title="Billing & Plan" subtitle="Your plan, this month’s usage, and how to upgrade." />

      <div className="space-y-6 px-6 py-6">
        {error && (
          <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}{' '}
            <button type="button" className="underline underline-offset-2" onClick={load}>Retry</button>
          </div>
        )}

        {sub === null ? (
          <p className="text-sm text-slate-400">Loading your plan…</p>
        ) : (
          <>
            <CurrentPlanCard sub={sub} plan={current} />
            <UsageGrid limits={sub.limits} />
          </>
        )}

        <PlanComparison currentKey={currentKey} />

        <div id="bank-transfer" className="scroll-mt-24">
          <BankTransferPanel onToast={showToast} />
        </div>
      </div>

      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-slate-700/60 bg-surface px-4 py-2.5 text-sm text-slate-100 shadow-xl animate-fade-in">
          {toast}
        </div>
      )}
    </div>
  );
}

function CurrentPlanCard({ sub, plan }) {
  const paidThrough = formatDate(sub.currentPeriodEnd);
  const name = plan?.name || sub.plan || 'Unknown';
  return (
    <section aria-label="Your plan" className="glass-card rounded-xl p-6">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent2 text-lg font-bold text-white">
          {name.charAt(0)}
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-100">{name} plan</h2>
          <p className={`text-xs font-semibold uppercase tracking-wider ${STATUS_TONE[sub.status] || 'text-slate-400'}`}>
            {STATUS_LABEL[sub.status] || sub.status || '—'}
          </p>
        </div>
        <div className="ml-auto text-right text-sm text-slate-400">
          {paidThrough
            ? <>Paid through <span className="font-medium text-slate-200">{paidThrough}</span></>
            : plan?.paid ? 'No paid-through date on record' : 'No payment needed on this plan'}
        </div>
      </div>
      {sub.cancelAtPeriodEnd && (
        <p className="mt-4 text-sm text-amber-300">This plan is set to end at the paid-through date.</p>
      )}
    </section>
  );
}

const USAGE_ROWS = [
  { key: 'contacts', label: 'Contacts', note: 'in total' },
  { key: 'messages', label: 'Messages', note: 'this month' },
  { key: 'aiTokens', label: 'AI tokens', note: 'this month' },
];

function UsageGrid({ limits }) {
  if (!limits) return null;
  return (
    <section aria-label="Usage">
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Usage</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {USAGE_ROWS.map((row) => {
          const item = limits[row.key];
          if (!item) return null;
          const pct = item.limit > 0 ? Math.min(100, Math.round((item.used / item.limit) * 100)) : 0;
          const bar = pct >= 95 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-500';
          return (
            <div key={row.key} className="glass-card rounded-xl p-5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{row.label}</span>
                <span className="text-xs text-slate-500">{row.note}</span>
              </div>
              <div className="mt-3 text-2xl font-semibold text-slate-100">
                {formatCount(item.used)} <span className="text-sm font-normal text-slate-400">of {formatCount(item.limit)}</span>
              </div>
              <div
                role="progressbar" aria-label={`${row.label} used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
                className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"
              >
                <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 text-xs text-slate-500">{pct}% used</div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        When the month’s AI tokens run out, conversations are handed to your team instead of being answered
        automatically, until the next month or an upgrade.
      </p>
    </section>
  );
}

function PlanComparison({ currentKey }) {
  const currentIndex = PLANS.findIndex((p) => p.key === currentKey);
  return (
    <section aria-label="Plans">
      <h2 className="mb-3 text-sm font-semibold text-slate-200">Plans</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((plan, i) => {
          const isCurrent = plan.key === currentKey;
          const isUpgrade = currentIndex >= 0 && i > currentIndex;
          return (
            <article
              key={plan.key}
              className={`glass-card flex flex-col rounded-xl p-5 ${isCurrent ? 'border-indigo-400/60' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-100">{plan.name}</h3>
                {isCurrent && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">Your plan</span>
                )}
              </div>
              <p className="mt-2 text-sm text-slate-400">{plan.blurb}</p>
              <p className="mt-4 text-xl font-semibold text-slate-100">{plan.paid ? 'Contact us for pricing' : 'Free'}</p>
              <ul className="mt-4 flex-1 space-y-2">
                {planFeatureLines(plan).map((line) => (
                  <li key={line} className="flex items-start gap-2 text-sm text-slate-300">
                    <span aria-hidden="true" className="mt-0.5 text-emerald-400">✓</span>{line}
                  </li>
                ))}
              </ul>
              {plan.paid && !isCurrent && (
                <div className="mt-5 flex flex-col gap-2">
                  <a
                    href={contactHref(plan.name)}
                    className="rounded-lg bg-accent px-3 py-2 text-center text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
                  >
                    Ask for {plan.name} pricing
                  </a>
                  {isUpgrade && (
                    <a href="#bank-transfer" className="text-center text-xs text-indigo-400 underline-offset-2 hover:underline">
                      Already agreed a price? Record your bank transfer
                    </a>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
