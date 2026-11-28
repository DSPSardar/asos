// src/components/agent-builder/BuilderForm.jsx — the seven-part job
// description plus the Product Context field. Controlled: the page owns the
// draft so the sandbox beside it can tell saved from unsaved.
import React, { useState } from 'react';
import { btn, card, field } from './ui';

export const STEPS = [
  { key: 'role',     label: 'Role',     kind: 'text', help: 'Who is the agent? One or two sentences.', placeholder: 'You are a sales assistant for…' },
  { key: 'goal',     label: 'Goal',     kind: 'text', help: 'What should every conversation achieve?', placeholder: 'Understand what the customer needs and…' },
  { key: 'audience', label: 'Audience', kind: 'text', help: 'Who is writing in, and what do they usually want?', placeholder: 'People who have just messaged us after…' },
  { key: 'tone',     label: 'Tone',     kind: 'text', help: 'How should the agent sound?', placeholder: 'Friendly, confident and helpful.' },
  { key: 'steps',    label: 'Steps',    kind: 'list', help: 'The order the agent should follow in a conversation.', placeholder: 'Greet the customer and ask…' },
  { key: 'rules',    label: 'Rules',    kind: 'list', help: 'Things the agent must always or never do.', placeholder: 'Never invent prices…' },
  { key: 'examples', label: 'Examples', kind: 'examples', help: 'Short sample exchanges that show the style you want. Optional.' },
];
export const CONTEXT_STEP = { key: 'productContext', label: 'Product context', kind: 'context' };

const LIMITS = { text: 1000, listItems: 20, listItem: 500, examples: 10, exampleCustomer: 500, exampleAgent: 1000, productContext: 20000 };

export const emptyDraft = () => ({
  jobDescription: { role: '', goal: '', audience: '', tone: '', steps: [''], rules: [''], examples: [] },
  productContext: '',
});

// Trimmed copy ready to send; blank list rows and half-empty examples dropped.
export const cleanDraft = (draft) => {
  const jd = draft.jobDescription;
  const t = (s) => String(s || '').trim();
  return {
    jobDescription: {
      role: t(jd.role), goal: t(jd.goal), audience: t(jd.audience), tone: t(jd.tone),
      steps: jd.steps.map(t).filter(Boolean),
      rules: jd.rules.map(t).filter(Boolean),
      examples: jd.examples.map((e) => ({ customer: t(e.customer), agent: t(e.agent) })).filter((e) => e.customer && e.agent),
    },
    productContext: t(draft.productContext),
  };
};

// Which steps still need something before the draft can be saved.
export const incompleteSteps = (draft) => {
  const clean = cleanDraft(draft).jobDescription;
  return STEPS.filter((s) => s.key !== 'examples').filter((s) => (s.kind === 'list' ? clean[s.key].length === 0 : !clean[s.key])).map((s) => s.key);
};

export default function BuilderForm({ draft, onChange, disabled = false }) {
  const [active, setActive] = useState(0);
  const all = [...STEPS, CONTEXT_STEP];
  const step = all[active];
  const missing = incompleteSteps(draft);
  const jd = draft.jobDescription;

  const setPart = (key, value) => onChange({ ...draft, jobDescription: { ...jd, [key]: value } });

  return (
    <div className={`${card} flex min-w-0 flex-col md:flex-row`}>
      <nav aria-label="Builder steps" className="min-w-0 border-b border-slate-800/60 p-2 md:w-48 md:shrink-0 md:border-b-0 md:border-r">
        <ol className="flex gap-1 overflow-x-auto md:block md:space-y-0.5">
          {all.map((s, i) => {
            const isMissing = missing.includes(s.key);
            return (
              <li key={s.key}>
                <button
                  type="button" onClick={() => setActive(i)} aria-current={i === active ? 'step' : undefined}
                  className={`flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    i === active ? 'bg-accent/15 text-white' : 'text-slate-400 hover:bg-surface2/60 hover:text-slate-100'
                  }`}
                >
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                    isMissing ? 'bg-amber-400/20 text-amber-200' : 'bg-slate-700/60 text-slate-300'
                  }`}>{i < STEPS.length ? i + 1 : '+'}</span>
                  {s.label}
                  {isMissing && <span className="sr-only"> (needs content)</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0 flex-1 p-4">
        {step.kind === 'context' ? (
          <ContextEditor value={draft.productContext} onChange={(v) => onChange({ ...draft, productContext: v })} disabled={disabled} />
        ) : (
          <>
            <h3 className="text-sm font-semibold">{active + 1}. {step.label}</h3>
            <p className="mb-3 mt-0.5 text-xs text-slate-400">{step.help}</p>
            {step.kind === 'text' && (
              <textarea
                className={`${field} min-h-[120px]`} maxLength={LIMITS.text} disabled={disabled} aria-label={step.label}
                value={jd[step.key]} placeholder={step.placeholder} onChange={(e) => setPart(step.key, e.target.value)}
              />
            )}
            {step.kind === 'list' && (
              <ListEditor label={step.label} items={jd[step.key]} placeholder={step.placeholder} disabled={disabled} onChange={(v) => setPart(step.key, v)} />
            )}
            {step.kind === 'examples' && (
              <ExamplesEditor items={jd.examples} disabled={disabled} onChange={(v) => setPart('examples', v)} />
            )}
          </>
        )}

        <div className="mt-4 flex justify-between">
          <button type="button" className={btn.secondary} disabled={active === 0} onClick={() => setActive((i) => i - 1)}>Back</button>
          <button type="button" className={btn.secondary} disabled={active === all.length - 1} onClick={() => setActive((i) => i + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}

function ListEditor({ label, items, placeholder, disabled, onChange }) {
  const set = (i, v) => onChange(items.map((x, j) => (j === i ? v : x)));
  const move = (i, d) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-2">
          <span className="mt-2 w-5 shrink-0 text-right text-xs text-slate-500">{i + 1}.</span>
          <textarea
            className={`${field} min-h-[40px]`} rows={2} maxLength={LIMITS.listItem} disabled={disabled}
            aria-label={`${label} ${i + 1}`} value={item} placeholder={placeholder} onChange={(e) => set(i, e.target.value)}
          />
          {!disabled && (
            <div className="flex shrink-0 flex-col text-xs text-slate-500">
              <button type="button" aria-label={`Move ${label} ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} className="px-1 hover:text-slate-200 disabled:opacity-30">↑</button>
              <button type="button" aria-label={`Move ${label} ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)} className="px-1 hover:text-slate-200 disabled:opacity-30">↓</button>
              <button type="button" aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))} className="px-1 hover:text-rose-300">×</button>
            </div>
          )}
        </div>
      ))}
      {!disabled && items.length < LIMITS.listItems && (
        <button type="button" className={btn.link} onClick={() => onChange([...items, ''])}>+ Add another</button>
      )}
    </div>
  );
}

function ExamplesEditor({ items, disabled, onChange }) {
  const set = (i, key, v) => onChange(items.map((x, j) => (j === i ? { ...x, [key]: v } : x)));
  return (
    <div className="space-y-3">
      {items.length === 0 && <p className="text-sm text-slate-500">No examples yet.</p>}
      {items.map((ex, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-slate-800/60 p-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Example {i + 1}</span>
            {!disabled && <button type="button" className="hover:text-rose-300" onClick={() => onChange(items.filter((_, j) => j !== i))}>Remove</button>}
          </div>
          <textarea className={field} rows={2} maxLength={LIMITS.exampleCustomer} disabled={disabled} aria-label={`Example ${i + 1}: customer says`} placeholder="Customer says…" value={ex.customer} onChange={(e) => set(i, 'customer', e.target.value)} />
          <textarea className={field} rows={3} maxLength={LIMITS.exampleAgent} disabled={disabled} aria-label={`Example ${i + 1}: agent replies`} placeholder="Agent replies…" value={ex.agent} onChange={(e) => set(i, 'agent', e.target.value)} />
        </div>
      ))}
      {!disabled && items.length < LIMITS.examples && (
        <button type="button" className={btn.link} onClick={() => onChange([...items, { customer: '', agent: '' }])}>+ Add an example</button>
      )}
    </div>
  );
}

function ContextEditor({ value, onChange, disabled }) {
  return (
    <>
      <h3 className="text-sm font-semibold">Product context</h3>
      <p className="mb-3 mt-0.5 text-xs text-slate-400">
        The facts the agent may use: what you sell, prices, opening hours, delivery, policies. The agent is told to use
        nothing else. Do not put bank or payment details here — those stay in Settings and are sent to customers separately.
      </p>
      <textarea
        className={`${field} min-h-[260px] font-mono text-[13px]`} maxLength={LIMITS.productContext} disabled={disabled}
        aria-label="Product context" value={value} onChange={(e) => onChange(e.target.value)}
        placeholder={'What we sell:\n- …\n\nPrices:\n- …\n\nOpening hours:\n- …'}
      />
      <p className="mt-1 text-right text-[11px] text-slate-500">{value.length.toLocaleString()} / {LIMITS.productContext.toLocaleString()}</p>
    </>
  );
}
