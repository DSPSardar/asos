// src/components/agent-builder/PublishControls.jsx — the actions that change
// what customers receive: publish, roll back, pause, resume. Admin only; the
// API enforces it too.
//
// Publishing checks the version's latest test run first. If it is not a
// clean pass the admin is told why and must confirm an override.
import React, { useState } from 'react';
import { agentBuilderAPI } from '@lib/api';
import { btn, errMsg, unwrap } from './ui';

// Mirrors testGateReason() on the server; the server makes the real decision.
export const gateReason = (run) => {
  if (!run) return 'This version has not been tested yet.';
  if (run.status === 'QUEUED' || run.status === 'RUNNING') return 'A test run for this version is still in progress.';
  if (run.status === 'FAILED') return 'The latest test run for this version did not finish.';
  if (run.total === 0) return 'The latest test run had no test cases.';
  if (run.failed > 0) return `The latest test run has ${run.failed} failing ${run.failed === 1 ? 'case' : 'cases'}.`;
  return null;
};

export default function PublishControls({ agent, version, canPublish, onChanged, onError }) {
  const [busy, setBusy] = useState(false);
  if (!canPublish) return null;

  const isLive = agent.liveVersionId === version.id;
  const liveNumber = agent.liveVersion?.number ?? null;
  const canRollBack = liveNumber !== null && version.number < liveNumber;

  const publish = async () => {
    setBusy(true);
    try {
      const runs = unwrap(await agentBuilderAPI.testRuns(agent.id, version.id)) || [];
      const reason = gateReason(runs[0]);
      const question = reason
        ? `${reason}\n\nPublish version ${version.number} anyway? Customers will start getting replies from it.`
        : `Tests pass. Publish version ${version.number}? Customers will start getting replies from it.`;
      if (!window.confirm(question)) return;
      await agentBuilderAPI.publish(agent.id, version.id, reason !== null);
      await onChanged(`Version ${version.number} is now live.`);
    } catch (e) { onError(errMsg(e)); } finally { setBusy(false); }
  };

  const rollback = async () => {
    if (!window.confirm(`Roll back to version ${version.number}? The next customer message will be answered by it.`)) return;
    setBusy(true);
    try {
      await agentBuilderAPI.rollback(agent.id, version.id);
      await onChanged(`Rolled back to version ${version.number}.`);
    } catch (e) { onError(errMsg(e)); } finally { setBusy(false); }
  };

  if (isLive && agent.status === 'LIVE') return null;
  return (
    <>
      {canRollBack && <button type="button" className={btn.secondary} onClick={rollback} disabled={busy}>Roll back to this</button>}
      {!canRollBack && <button type="button" className={btn.primary} onClick={publish} disabled={busy}>{busy ? 'Working…' : 'Publish'}</button>}
    </>
  );
}

export function PauseResume({ agent, canPublish, onChanged, onError }) {
  const [busy, setBusy] = useState(false);
  if (!canPublish || !agent.liveVersionId || agent.status === 'DRAFT') return null;
  const live = agent.status === 'LIVE';

  const toggle = async () => {
    const question = live
      ? 'Pause this agent? Customers will be answered by your previous AI settings until you resume.'
      : `Resume this agent? Version ${agent.liveVersion?.number ?? ''} will answer customers again.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      await (live ? agentBuilderAPI.pause(agent.id) : agentBuilderAPI.resume(agent.id));
      await onChanged(live ? 'Agent paused.' : 'Agent is live again.');
    } catch (e) { onError(errMsg(e)); } finally { setBusy(false); }
  };

  return <button type="button" className={btn.secondary} onClick={toggle} disabled={busy}>{live ? 'Pause' : 'Resume'}</button>;
}
