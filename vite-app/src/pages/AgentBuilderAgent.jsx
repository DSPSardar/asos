// src/pages/AgentBuilderAgent.jsx — one agent: Builder, Tests and Versions.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { agentBuilderAPI } from '@lib/api';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';
import { PageHeader } from '@pages/Layout';
import BuilderForm, { cleanDraft, emptyDraft, incompleteSteps, STEPS } from '@components/agent-builder/BuilderForm';
import VersionsTab from '@components/agent-builder/VersionsTab';
import SandboxPanel from '@components/agent-builder/SandboxPanel';
import TestsTab from '@components/agent-builder/TestsTab';
import PublishControls, { PauseResume } from '@components/agent-builder/PublishControls';
import { Banner, StatusBadge, btn, errMsg, field, unwrap } from '@components/agent-builder/ui';

const TABS = [
  { key: 'builder', label: 'Builder' },
  { key: 'tests', label: 'Tests' },
  { key: 'versions', label: 'Versions' },
];

const toDraft = (version) => {
  const jd = version?.jobDescription || {};
  const base = emptyDraft();
  return {
    jobDescription: {
      ...base.jobDescription, ...jd,
      steps: jd.steps?.length ? jd.steps : [''],
      rules: jd.rules?.length ? jd.rules : [''],
      examples: jd.examples || [],
    },
    productContext: version?.productContext || '',
  };
};

export default function AgentBuilderAgent() {
  const { agentId } = useParams();
  const navigate = useNavigate();
  const seedProductContext = useLocation().state?.seedProductContext || '';
  const canEdit = useAgentBuilderStore((s) => s.canEdit);
  const canPublish = useAgentBuilderStore((s) => s.canPublish);

  const [agent, setAgent] = useState(null);
  const [versions, setVersions] = useState(null);
  const [baseVersion, setBaseVersion] = useState(null); // the saved version the draft started from
  const [draft, setDraft] = useState(emptyDraft());
  const [note, setNote] = useState('');
  const [tab, setTab] = useState('builder');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [missing, setMissing] = useState(false);

  const refresh = useCallback(async () => {
    const [a, vs] = await Promise.all([agentBuilderAPI.get(agentId), agentBuilderAPI.versions(agentId)]);
    setAgent(unwrap(a));
    setVersions(unwrap(vs) || []);
  }, [agentId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [, latest] = await Promise.all([refresh(), agentBuilderAPI.version(agentId, 'latest')]);
        if (cancelled) return;
        const v = unwrap(latest);
        setBaseVersion(v);
        const initial = toDraft(v);
        // Arriving from the landing-page prompt: offer what the owner wrote
        // as the first line of an empty Product context. Unsaved until they
        // press "Save as new version".
        if (seedProductContext && !initial.productContext) {
          initial.productContext = `About the business: ${seedProductContext}\n\nWhat we sell:\n- \n\nPrices:\n- \n\nOpening hours:\n- `;
          setNotice('We added what you told us to the Product context. Fill in the details, then save.');
        }
        setDraft(initial);
      } catch (e) {
        if (cancelled) return;
        if (/not found/i.test(e?.message || '')) setMissing(true);
        else setError(errMsg(e));
      }
    })();
    return () => { cancelled = true; };
  }, [agentId, refresh, seedProductContext]);

  const dirty = useMemo(
    () => !!baseVersion && JSON.stringify(cleanDraft(draft)) !== JSON.stringify(cleanDraft(toDraft(baseVersion))),
    [draft, baseVersion],
  );
  const incomplete = incompleteSteps(draft);

  const save = async () => {
    if (!canEdit || saving || incomplete.length) return;
    setSaving(true);
    setError(null);
    try {
      const saved = unwrap(await agentBuilderAPI.saveVersion(agentId, { ...cleanDraft(draft), note: note.trim() || null }));
      setBaseVersion(saved);
      setDraft(toDraft(saved));
      setNote('');
      setNotice(`Saved as version ${saved.number}. Nothing changes for customers until you publish it.`);
      await refresh();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const onLiveChanged = async (message) => {
    setError(null);
    setNotice(message);
    try { await refresh(); } catch (e) { setError(errMsg(e)); }
  };

  const loadIntoBuilder = (version) => {
    setDraft(toDraft(version));
    setTab('builder');
    setNotice(`Loaded version ${version.number} into the builder. Save to create a new version from it.`);
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${agent.name}" and all its versions and tests? This cannot be undone.`)) return;
    try {
      await agentBuilderAPI.remove(agentId);
      navigate('/agent-builder');
    } catch (e) { setError(errMsg(e)); }
  };

  if (missing) {
    return (
      <div className="px-8 py-10">
        <h1 className="text-xl font-semibold">Agent not found</h1>
        <Link to="/agent-builder" className={`${btn.link} mt-2 inline-block`}>Back to agents</Link>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={agent ? agent.name : 'Agent'}
        subtitle={agent
          ? `Latest: v${agent.latestVersion?.number ?? '—'} · Live: ${agent.liveVersion ? `v${agent.liveVersion.number}` : 'none'}`
          : 'Loading…'}
        action={agent && (
          <div className="flex items-center gap-3">
            <StatusBadge status={agent.status} />
            <PauseResume agent={agent} canPublish={canPublish} onChanged={onLiveChanged} onError={setError} />
            <Link to="/agent-builder" className={btn.link}>All agents</Link>
          </div>
        )}
      />

      <div className="space-y-4 px-8 py-6">
        {error && <Banner onDismiss={() => setError(null)}>{error}</Banner>}
        {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

        <div role="tablist" aria-label="Agent sections" className="flex gap-1 overflow-x-auto border-b border-slate-800/60">
          {TABS.map((t) => (
            <button
              key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors ${
                tab === t.key ? 'border-indigo-500 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'builder' && (
          <div className="grid gap-4 xl:grid-cols-5">
            <div className="min-w-0 space-y-3 xl:col-span-3">
              {!canEdit && <Banner tone="info">You can view this agent. Only an admin can change it.</Banner>}
              <BuilderForm draft={draft} onChange={setDraft} disabled={!canEdit || saving} />

              {canEdit && (
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    className={`${field} max-w-xs`} maxLength={280} value={note} disabled={saving}
                    onChange={(e) => setNote(e.target.value)} placeholder="What changed? (optional)" aria-label="Version note"
                  />
                  <button type="button" className={btn.primary} disabled={saving || !dirty || incomplete.length > 0} onClick={save}>
                    {saving ? 'Saving…' : 'Save as new version'}
                  </button>
                  <span className="text-xs text-slate-500">
                    {incomplete.length > 0
                      ? `Still needed: ${STEPS.filter((s) => incomplete.includes(s.key)).map((s) => s.label).join(', ')}`
                      : dirty ? 'Unsaved changes' : `Up to date with version ${baseVersion?.number ?? '—'}`}
                  </span>
                </div>
              )}
            </div>

            <aside className="min-w-0 xl:col-span-2">
              {agent && <SandboxPanel agent={agent} versions={versions} dirty={dirty} />}
            </aside>
          </div>
        )}

        {tab === 'tests' && agent && <TestsTab agent={agent} versions={versions} canEdit={canEdit} />}

        {tab === 'versions' && agent && (
          <VersionsTab
            agent={agent} versions={versions} onLoadIntoBuilder={canEdit ? loadIntoBuilder : null}
            renderActions={(v) => (
              <PublishControls agent={agent} version={v} canPublish={canPublish} onChanged={onLiveChanged} onError={setError} />
            )}
          />
        )}

        {canEdit && agent && tab === 'versions' && (
          <div className="pt-4">
            <button type="button" className={btn.danger} onClick={remove} disabled={agent.status === 'LIVE'}>Delete agent</button>
            {agent.status === 'LIVE' && <span className="ml-3 text-xs text-slate-500">Pause the agent before deleting it.</span>}
          </div>
        )}
      </div>
    </div>
  );
}
