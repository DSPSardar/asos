// src/pages/AgentBuilderNew.jsx — pick a template, name the agent.
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { agentBuilderAPI } from '@lib/api';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';
import { PageHeader } from '@pages/Layout';
import { Banner, btn, card, errMsg, field, unwrap } from '@components/agent-builder/ui';

export default function AgentBuilderNew() {
  const navigate = useNavigate();
  const canEdit = useAgentBuilderStore((s) => s.canEdit);
  const [templates, setTemplates] = useState(null);
  const [templateKey, setTemplateKey] = useState(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    agentBuilderAPI.templates()
      .then((r) => setTemplates(unwrap(r) || []))
      .catch((e) => { setError(errMsg(e)); setTemplates([]); });
  }, []);

  const selected = templates?.find((t) => t.key === templateKey) || null;

  const submit = async (e) => {
    e.preventDefault();
    if (!selected || !name.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const agent = unwrap(await agentBuilderAPI.create({ name: name.trim(), templateKey: selected.key }));
      navigate(`/agent-builder/${agent.id}`);
    } catch (err) {
      setError(errMsg(err));
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title="New agent" subtitle="Choose a starting point. You can change everything afterwards." />
      <form onSubmit={submit} className="max-w-4xl space-y-6 px-8 py-6">
        {!canEdit && <Banner tone="info">Only an admin can create agents.</Banner>}
        {error && <Banner onDismiss={() => setError(null)}>{error}</Banner>}

        <fieldset disabled={!canEdit || saving}>
          <legend className="mb-2 text-sm font-medium text-slate-200">1. Template</legend>
          {templates === null && <p className="text-sm text-slate-400">Loading templates…</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {(templates || []).map((t) => (
              <label
                key={t.key}
                className={`${card} cursor-pointer p-4 transition-colors ${templateKey === t.key ? 'border-indigo-500 bg-indigo-500/10' : 'hover:border-slate-700'}`}
              >
                <input
                  type="radio" name="template" value={t.key} className="sr-only"
                  checked={templateKey === t.key}
                  onChange={() => { setTemplateKey(t.key); if (!name.trim()) setName(`${t.name} agent`); }}
                />
                <span className="text-sm font-semibold">{t.name}</span>
                <span className="mt-1 block text-xs text-slate-400">{t.jobDescription?.goal}</span>
                <span className="mt-2 block text-[11px] text-slate-500">{t.sampleTests?.length || 0} starter tests included</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="agent-name" className="mb-2 block text-sm font-medium text-slate-200">2. Name</label>
          <input
            id="agent-name" className={`${field} max-w-md`} maxLength={80} value={name}
            onChange={(e) => setName(e.target.value)} placeholder="e.g. Shop assistant" disabled={!canEdit || saving}
          />
          <p className="mt-1 text-xs text-slate-500">Only your team sees this name.</p>
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" className={btn.primary} disabled={!canEdit || !selected || !name.trim() || saving}>
            {saving ? 'Creating…' : 'Create agent'}
          </button>
          <Link to="/agent-builder" className={btn.link}>Cancel</Link>
        </div>
      </form>
    </div>
  );
}
