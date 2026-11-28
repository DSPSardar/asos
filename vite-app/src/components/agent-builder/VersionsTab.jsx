// src/components/agent-builder/VersionsTab.jsx — every saved version, newest
// first. Versions are never edited; saving the builder makes a new one.
import React, { useState } from 'react';
import { agentBuilderAPI } from '@lib/api';
import { Banner, btn, card, errMsg, formatDate, unwrap } from './ui';

export default function VersionsTab({ agent, versions, onLoadIntoBuilder, renderActions }) {
  const [openId, setOpenId] = useState(null);
  const [detail, setDetail] = useState({}); // versionId → full version
  const [error, setError] = useState(null);

  const fetchDetail = async (id) => {
    if (detail[id]) return detail[id];
    const full = unwrap(await agentBuilderAPI.version(agent.id, id));
    setDetail((d) => ({ ...d, [id]: full }));
    return full;
  };

  const toggle = async (id) => {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    try { await fetchDetail(id); } catch (e) { setError(errMsg(e)); }
  };

  const loadIntoBuilder = async (id) => {
    try { onLoadIntoBuilder(await fetchDetail(id)); } catch (e) { setError(errMsg(e)); }
  };

  if (!versions) return <p className="text-sm text-slate-400">Loading versions…</p>;

  return (
    <div className="space-y-3">
      {error && <Banner onDismiss={() => setError(null)}>{error}</Banner>}
      <ul className="space-y-2">
        {versions.map((v) => {
          const isLive = agent.liveVersionId === v.id;
          const full = detail[v.id];
          return (
            <li key={v.id} className={`${card} p-4`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="text-sm font-semibold">Version {v.number}</span>
                {isLive && <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">Live</span>}
                <span className="text-xs text-slate-500">{formatDate(v.createdAt)}</span>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <button type="button" className={btn.link} onClick={() => toggle(v.id)} aria-expanded={openId === v.id}>
                    {openId === v.id ? 'Hide prompt' : 'View prompt'}
                  </button>
                  {onLoadIntoBuilder && <button type="button" className={btn.link} onClick={() => loadIntoBuilder(v.id)}>Edit a copy</button>}
                  {renderActions?.(v)}
                </div>
              </div>
              {v.note && <p className="mt-1 text-sm text-slate-400">{v.note}</p>}
              {openId === v.id && (
                <div className="mt-3 space-y-3">
                  {!full && <p className="text-sm text-slate-500">Loading…</p>}
                  {full && (
                    <>
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-800/60 bg-slate-950/60 p-3 text-xs text-slate-300">{full.compiledPrompt}</pre>
                      <div>
                        <div className="mb-1 text-xs font-medium text-slate-400">Product context</div>
                        <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-800/60 bg-slate-950/60 p-3 text-xs text-slate-300">{full.productContext || '(empty)'}</pre>
                      </div>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
