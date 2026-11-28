// src/components/agent-builder/TestsTab.jsx — the test sheet and its runs.
//
// Each case is a customer question plus plain-text expectations. A run is
// queued on the server; this tab polls until it finishes. Checks are text
// matching only (not case-sensitive) — nothing judges the reply's meaning.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { agentBuilderAPI } from '@lib/api';
import { Banner, btn, card, errMsg, field, formatDate, unwrap } from './ui';

const toRow = (c) => ({
  question: c.question || '',
  mustInclude: (c.mustInclude || []).join('\n'),
  mustNotInclude: (c.mustNotInclude || []).join('\n'),
  expectHandoff: c.expectHandoff === true,
});
const lines = (s) => [...new Set(String(s || '').split('\n').map((x) => x.trim()).filter(Boolean))];
const toCase = (r) => ({ question: r.question.trim(), mustInclude: lines(r.mustInclude), mustNotInclude: lines(r.mustNotInclude), expectHandoff: r.expectHandoff });
const ACTIVE = ['QUEUED', 'RUNNING'];

export default function TestsTab({ agent, versions, canEdit }) {
  const [rows, setRows] = useState(null);
  const [savedJson, setSavedJson] = useState('[]');
  const [versionId, setVersionId] = useState('latest');
  const [run, setRun] = useState(null);       // the run shown in the results panel
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const timer = useRef(null);

  const loadHistory = useCallback(() => agentBuilderAPI.testRuns(agent.id).then((r) => {
    const list = unwrap(r) || [];
    setHistory(list);
    return list;
  }), [agent.id]);

  const poll = useCallback((runId) => {
    clearTimeout(timer.current);
    const tick = async () => {
      try {
        const current = unwrap(await agentBuilderAPI.testRun(agent.id, runId));
        setRun(current);
        if (ACTIVE.includes(current.status)) timer.current = setTimeout(tick, 1500);
        else loadHistory().catch(() => {});
      } catch (e) { setError(errMsg(e)); }
    };
    tick();
  }, [agent.id, loadHistory]);

  useEffect(() => {
    let cancelled = false;
    agentBuilderAPI.tests(agent.id)
      .then((r) => { if (cancelled) return; const list = (unwrap(r) || []).map(toRow); setRows(list); setSavedJson(JSON.stringify(list.map(toCase))); })
      .catch((e) => { if (!cancelled) { setError(errMsg(e)); setRows([]); } });
    loadHistory().then((list) => { if (!cancelled && list[0]) poll(list[0].id); }).catch(() => {});
    return () => { cancelled = true; clearTimeout(timer.current); };
  }, [agent.id, loadHistory, poll]);

  const dirty = rows !== null && JSON.stringify(rows.map(toCase)) !== savedJson;
  const invalid = (rows || []).some((r) => !r.question.trim());
  const running = run && ACTIVE.includes(run.status);

  const setRow = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    setBusy(true); setError(null);
    try {
      const list = (unwrap(await agentBuilderAPI.saveTests(agent.id, rows.map(toCase))) || []).map(toRow);
      setRows(list); setSavedJson(JSON.stringify(list.map(toCase))); setNotice('Test sheet saved.');
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };

  const start = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const queued = unwrap(await agentBuilderAPI.runTests(agent.id, versionId));
      setRun(queued);
      poll(queued.id);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };

  if (rows === null) return <p className="text-sm text-slate-400">Loading tests…</p>;

  return (
    <div className="space-y-4">
      {error && <Banner onDismiss={() => setError(null)}>{error}</Banner>}
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      <div className={`${card} flex flex-wrap items-center gap-3 p-4`}>
        <label className="text-sm text-slate-300" htmlFor="test-version">Run against</label>
        <select
          id="test-version" className="rounded-md border border-slate-700/60 bg-slate-900/60 px-2 py-1.5 text-sm text-slate-200"
          value={versionId} onChange={(e) => setVersionId(e.target.value)} disabled={running}
        >
          <option value="latest">Latest saved version</option>
          {(versions || []).map((v) => <option key={v.id} value={v.id}>Version {v.number}{agent.liveVersionId === v.id ? ' (live)' : ''}</option>)}
        </select>
        {canEdit && (
          <button type="button" className={btn.primary} onClick={start} disabled={busy || running || dirty || rows.length === 0}>
            {running ? 'Running…' : 'Run tests'}
          </button>
        )}
        <span className="text-xs text-slate-500">
          {dirty ? 'Save the sheet before running.' : 'Each case is one model conversation and uses your plan tokens.'}
        </span>
      </div>

      {run && <RunResult run={run} />}

      <section aria-label="Test cases" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Test cases ({rows.length})</h2>
          {canEdit && (
            <div className="flex items-center gap-3">
              <button type="button" className={btn.link} onClick={() => setRows((r) => [...r, toRow({})])} disabled={rows.length >= 50}>+ Add a case</button>
              <button type="button" className={btn.secondary} onClick={save} disabled={busy || !dirty || invalid}>Save sheet</button>
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500">
          A case passes when the reply contains every “must include” phrase, none of the “must not include” phrases, and the
          handoff matches. One phrase per line. Matching ignores capital letters.
        </p>
        {rows.length === 0 && <p className="text-sm text-slate-500">No test cases yet.</p>}
        {rows.map((r, i) => (
          <div key={i} className={`${card} grid gap-3 p-4 md:grid-cols-2`}>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs text-slate-400" htmlFor={`q-${i}`}>{i + 1}. Customer says</label>
              <input id={`q-${i}`} className={field} maxLength={500} disabled={!canEdit} value={r.question} onChange={(e) => setRow(i, { question: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400" htmlFor={`inc-${i}`}>Reply must include</label>
              <textarea id={`inc-${i}`} className={field} rows={2} disabled={!canEdit} value={r.mustInclude} onChange={(e) => setRow(i, { mustInclude: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400" htmlFor={`exc-${i}`}>Reply must not include</label>
              <textarea id={`exc-${i}`} className={field} rows={2} disabled={!canEdit} value={r.mustNotInclude} onChange={(e) => setRow(i, { mustNotInclude: e.target.value })} />
            </div>
            <div className="flex items-center justify-between md:col-span-2">
              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input type="checkbox" disabled={!canEdit} checked={r.expectHandoff} onChange={(e) => setRow(i, { expectHandoff: e.target.checked })} />
                Should hand off to a person
              </label>
              {canEdit && <button type="button" className="text-xs text-slate-500 hover:text-rose-300" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          </div>
        ))}
      </section>

      {history.length > 0 && (
        <section aria-label="Recent runs">
          <h2 className="mb-2 text-sm font-semibold">Recent runs</h2>
          <ul className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id}>
                <button type="button" className="flex w-full flex-wrap items-center gap-x-3 rounded-lg px-2 py-1.5 text-left hover:bg-surface2/40" onClick={() => poll(h.id)}>
                  <RunBadge run={h} />
                  <span className="text-slate-300">Version {h.versionNumber}</span>
                  <span className="text-slate-500">{h.passed} passed · {h.failed} failed</span>
                  <span className="ml-auto text-xs text-slate-500">{formatDate(h.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RunBadge({ run }) {
  const ok = run.status === 'COMPLETED' && run.failed === 0;
  const style = ACTIVE.includes(run.status) ? 'border-sky-400/30 bg-sky-400/10 text-sky-200'
    : ok ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
      : 'border-rose-400/30 bg-rose-400/10 text-rose-200';
  const label = run.status === 'QUEUED' ? 'Queued' : run.status === 'RUNNING' ? 'Running'
    : run.status === 'FAILED' ? 'Did not finish' : ok ? 'All passed' : 'Failures';
  return <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${style}`}>{label}</span>;
}

function RunResult({ run }) {
  return (
    <section aria-label="Test run result" aria-live="polite" className={`${card} p-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <RunBadge run={run} />
        <span className="text-sm font-semibold">Version {run.versionNumber}</span>
        {!ACTIVE.includes(run.status) && <span className="text-sm text-slate-400">{run.passed} passed · {run.failed} failed of {run.total}</span>}
        {ACTIVE.includes(run.status) && <span className="text-sm text-slate-400">Running {run.total} cases…</span>}
        <span className="ml-auto text-xs text-slate-500">{formatDate(run.createdAt)}</span>
      </div>
      {run.error && <p className="mt-2 text-sm text-rose-200">{run.error}</p>}
      {Array.isArray(run.results) && run.results.length > 0 && (
        <ol className="mt-3 space-y-2">
          {run.results.map((r, i) => (
            <li key={r.caseId || i} className="rounded-lg border border-slate-800/60 p-3 text-sm">
              <div className="flex items-start gap-2">
                <span className={`mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-semibold ${r.passed ? 'bg-emerald-400/15 text-emerald-300' : 'bg-rose-400/15 text-rose-200'}`}>
                  {r.passed ? 'PASS' : 'FAIL'}
                </span>
                <span className="text-slate-200">{r.question}</span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-slate-400">
                {r.error || (r.handoff ? `Handed off to a person: ${r.handoffReason}` : r.reply)}
              </p>
              {!r.passed && !r.error && (
                <ul className="mt-1.5 list-inside list-disc text-xs text-rose-200">
                  {r.missing.map((m) => <li key={`m-${m}`}>Missing: “{m}”</li>)}
                  {r.forbidden.map((f) => <li key={`f-${f}`}>Should not appear: “{f}”</li>)}
                  {r.handoffMismatch && <li>{r.expectHandoff ? 'Expected a handoff, but the agent replied.' : 'Unexpected handoff.'}</li>}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
