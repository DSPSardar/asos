// src/pages/AgentBuilder.jsx — the tenant's agents.
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { agentBuilderAPI } from '@lib/api';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';
import { PageHeader } from '@pages/Layout';
import { Banner, StatusBadge, btn, card, errMsg, formatDate, unwrap } from '@components/agent-builder/ui';

export default function AgentBuilder() {
  const canEdit = useAgentBuilderStore((s) => s.canEdit);
  const [agents, setAgents] = useState(null); // null = loading
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    agentBuilderAPI.list()
      .then((r) => { setAgents(unwrap(r) || []); setError(null); })
      .catch((e) => { setError(errMsg(e)); setAgents((a) => a ?? []); });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <PageHeader
        title="Agent Builder"
        subtitle="Build, test and publish your own WhatsApp agent."
        action={canEdit && <Link to="/agent-builder/new" className={btn.primary}>New agent</Link>}
      />
      <div className="space-y-4 px-8 py-6">
        {error && <Banner onDismiss={() => setError(null)}>{error} <button type="button" className="underline" onClick={load}>Retry</button></Banner>}

        {agents === null && <p className="text-sm text-slate-400">Loading agents…</p>}

        {agents?.length === 0 && !error && (
          <div className={`${card} px-6 py-10 text-center`}>
            <h2 className="text-base font-semibold">No agents yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">
              Start from a template, describe your business, try it in the sandbox, then publish when the tests pass.
            </p>
            {canEdit
              ? <Link to="/agent-builder/new" className={`${btn.primary} mt-4 inline-block`}>Create your first agent</Link>
              : <p className="mt-4 text-sm text-slate-500">Ask an admin to create one.</p>}
          </div>
        )}

        {agents?.length > 0 && (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {agents.map((agent) => (
              <li key={agent.id}>
                <Link to={`/agent-builder/${agent.id}`} className={`${card} block p-4 transition-colors hover:border-slate-700`}>
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="truncate text-sm font-semibold">{agent.name}</h2>
                    <StatusBadge status={agent.status} />
                  </div>
                  <dl className="mt-3 space-y-1 text-xs text-slate-400">
                    <div className="flex justify-between"><dt>Latest version</dt><dd>v{agent.latestVersion?.number ?? '—'}</dd></div>
                    <div className="flex justify-between"><dt>Live version</dt><dd>{agent.liveVersion ? `v${agent.liveVersion.number}` : 'None'}</dd></div>
                    <div className="flex justify-between"><dt>Last saved</dt><dd>{formatDate(agent.latestVersion?.createdAt)}</dd></div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
