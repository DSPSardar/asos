// src/components/agent-builder/ui.jsx — small shared pieces for the Agent
// Builder pages.
import React from 'react';

export const unwrap = (r) => r?.data ?? r;
export const errMsg = (e) => e?.message || 'Something went wrong. Please try again.';

export const formatDate = (iso) => {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const STATUS_STYLE = {
  LIVE:   'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  PAUSED: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
  DRAFT:  'border-slate-600/60 bg-slate-700/30 text-slate-300',
};
const STATUS_LABEL = { LIVE: 'Live', PAUSED: 'Paused', DRAFT: 'Draft' };

export function StatusBadge({ status }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[status] || STATUS_STYLE.DRAFT}`}>
      {STATUS_LABEL[status] || status}
    </span>
  );
}

export function Banner({ tone = 'error', children, onDismiss }) {
  const style = tone === 'error'
    ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
    : tone === 'success'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
      : 'border-slate-700/60 bg-slate-800/40 text-slate-300';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${style}`}>
      <div>{children}</div>
      {onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">×</button>}
    </div>
  );
}

export const btn = {
  primary: 'rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50',
  secondary: 'rounded-lg border border-slate-700/60 bg-slate-800/60 px-3 py-1.5 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-700/60 disabled:cursor-not-allowed disabled:opacity-50',
  danger: 'rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50',
  link: 'text-sm text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline disabled:opacity-50',
};

export const field = 'w-full rounded-lg border border-slate-700/60 bg-slate-900/60 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60';
export const card = 'rounded-xl border border-slate-800/60 bg-surface/40';
