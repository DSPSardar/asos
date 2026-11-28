// src/components/agent-builder/SandboxPanel.jsx — try a saved version.
//
// The conversation lives only in this component's state: the server keeps
// nothing, sends nothing on WhatsApp and creates no lead or contact. Each
// turn sends the thread so far and gets back the reply plus what the live
// agent would have decided (score, signal, handoff).
import React, { useEffect, useRef, useState } from 'react';
import { agentBuilderAPI } from '@lib/api';
import { Banner, btn, card, errMsg, field, unwrap } from './ui';

const fmt = (n) => Number(n || 0).toLocaleString();

export default function SandboxPanel({ agent, versions, dirty }) {
  const [versionId, setVersionId] = useState('latest');
  const [thread, setThread] = useState([]); // [{ sender, content, meta? }]
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [usage, setUsage] = useState(null);
  const [lastSentiment, setLastSentiment] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    agentBuilderAPI.sandboxUsage().then((r) => setUsage(unwrap(r))).catch(() => {});
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [thread, sending]);

  const reset = () => { setThread([]); setLastSentiment(null); setError(null); };
  const capReached = usage && usage.remaining <= 0;

  const send = async (e) => {
    e.preventDefault();
    const message = input.trim();
    if (!message || sending) return;
    const history = thread.filter((m) => m.content).map(({ sender, content }) => ({ sender, content }));
    setThread((t) => [...t, { sender: 'CONTACT', content: message }]);
    setInput('');
    setSending(true);
    setError(null);
    try {
      const out = unwrap(await agentBuilderAPI.sandbox(agent.id, { versionId, message, thread: history, lastSentiment }));
      setThread((t) => [...t, { sender: 'AI', content: out.reply || '', meta: out }]);
      setLastSentiment(out.sentiment || null);
      if (out.usage) setUsage(out.usage);
    } catch (err) {
      setThread((t) => t.slice(0, -1));
      setInput(message);
      setError(errMsg(err));
      agentBuilderAPI.sandboxUsage().then((r) => setUsage(unwrap(r))).catch(() => {});
    } finally {
      setSending(false);
    }
  };

  return (
    <section aria-label="Sandbox" className={`${card} flex h-[640px] flex-col`}>
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-800/60 px-4 py-3">
        <h2 className="text-sm font-semibold">Sandbox</h2>
        <select
          aria-label="Version to test" className="rounded-md border border-slate-700/60 bg-slate-900/60 px-2 py-1 text-xs text-slate-200"
          value={versionId} onChange={(e) => { setVersionId(e.target.value); reset(); }}
        >
          <option value="latest">Latest saved version</option>
          {(versions || []).map((v) => (
            <option key={v.id} value={v.id}>Version {v.number}{agent.liveVersionId === v.id ? ' (live)' : ''}</option>
          ))}
        </select>
        <button type="button" className={`${btn.link} ml-auto text-xs`} onClick={reset} disabled={sending || thread.length === 0}>Start over</button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {dirty && <Banner tone="info">You have unsaved changes. The sandbox tests the last saved version.</Banner>}
        {thread.length === 0 && (
          <p className="text-sm text-slate-500">
            Write a message as a customer would. Nothing is sent on WhatsApp and no lead is created.
          </p>
        )}
        {thread.map((m, i) => (m.sender === 'CONTACT' ? (
          <div key={i} className="ml-8 rounded-lg bg-indigo-600/30 px-3 py-2 text-sm text-slate-100">{m.content}</div>
        ) : (
          <div key={i} className="mr-8 space-y-1.5">
            {m.content
              ? <div className="whitespace-pre-wrap rounded-lg bg-slate-800/70 px-3 py-2 text-sm text-slate-100">{m.content}</div>
              : (
                <div className="rounded-lg border border-dashed border-slate-700 px-3 py-2 text-sm text-slate-400">
                  The conversation would go to your team.
                  {m.meta?.handoffFarewell && <span className="mt-1 block text-slate-300">The customer is told: “{m.meta.handoffFarewell}”</span>}
                </div>
              )}
            <TurnMeta meta={m.meta} />
          </div>
        )))}
        {sending && <div className="mr-8 rounded-lg bg-slate-800/40 px-3 py-2 text-sm text-slate-500">Thinking…</div>}
        {error && <Banner onDismiss={() => setError(null)}>{error}</Banner>}
        <div ref={endRef} />
      </div>

      <form onSubmit={send} className="border-t border-slate-800/60 p-3">
        <div className="flex gap-2">
          <input
            className={field} value={input} maxLength={2000} disabled={sending || capReached}
            onChange={(e) => setInput(e.target.value)} aria-label="Message as a customer"
            placeholder={capReached ? 'Daily sandbox allowance used' : 'Type a customer message…'}
          />
          <button type="submit" className={btn.primary} disabled={sending || capReached || !input.trim()}>Send</button>
        </div>
        {usage && (
          <p className="mt-2 text-[11px] text-slate-500">
            Sandbox tokens today: {fmt(usage.usedToday)} of {fmt(usage.dailyCap)}. Sandbox use also counts towards your plan.
          </p>
        )}
      </form>
    </section>
  );
}

function TurnMeta({ meta }) {
  if (!meta) return null;
  const chips = [];
  if (meta.score != null) chips.push(`Score ${meta.score}/10${meta.leadStatus ? ` · ${meta.leadStatus}` : ''}`);
  if (meta.signalType) chips.push(`Signal: ${meta.signalType}`);
  if (meta.sentiment) chips.push(`Sentiment: ${meta.sentiment}`);
  if (meta.wouldSendPaymentDetails) chips.push('Would send your payment instructions');
  if (meta.knowledgeGap) chips.push(`Missing from product context: ${meta.knowledgeGap}`);
  return (
    <div className="flex flex-wrap gap-1.5 text-[11px]">
      <span className={`rounded-full border px-2 py-0.5 ${meta.handoff ? 'border-amber-400/30 bg-amber-400/10 text-amber-200' : 'border-slate-700/60 text-slate-400'}`}>
        {meta.handoff ? `Handoff to a person: ${meta.handoffReason}` : 'No handoff'}
      </span>
      {chips.map((c) => <span key={c} className="rounded-full border border-slate-700/60 px-2 py-0.5 text-slate-400">{c}</span>)}
    </div>
  );
}
