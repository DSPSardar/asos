// src/pages/Conversations.jsx — WhatsApp-style two-pane conversations view (live API)
import React, { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { conversationsAPI, settingsAPI, todayAPI, resolveUploadUrl } from '@lib/api';
import { ENROLMENT_FEE_PKR } from '@lib/constants';
import { displayName } from '@lib/displayName';

// ─────────────────────────────────────────────────────────────
// Style maps (covers both real DB stages and legacy labels)
// ─────────────────────────────────────────────────────────────
const STAGE_STYLES = {
  NEW:         { label:'New',        cls:'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  QUALIFYING:  { label:'Qualifying', cls:'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  QUALIFIED:   { label:'Qualified',  cls:'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  DIAGNOSED:   { label:'Diagnosed',  cls:'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  PROPOSED:    { label:'Proposal',   cls:'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  PROPOSAL:    { label:'Proposal',   cls:'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  CLOSED_WON:  { label:'Won',        cls:'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  WON:         { label:'Won',        cls:'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  CLOSED_LOST: { label:'Lost',       cls:'bg-slate-700/30 text-slate-500 border-slate-600/30' },
  LOST:        { label:'Lost',       cls:'bg-slate-700/30 text-slate-500 border-slate-600/30' },
};

const SCORE_STYLES = {
  HOT:  { label:'HOT',  dot:'bg-red-400',    cls:'bg-red-500/15 text-red-300 border-red-500/30' },
  WARM: { label:'WARM', dot:'bg-amber-400',  cls:'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  COLD: { label:'COLD', dot:'bg-sky-400',    cls:'bg-sky-500/15 text-sky-300 border-sky-500/30' },
};

// ─────────────────────────────────────────────────────────────
// Data mappers
// ─────────────────────────────────────────────────────────────
function formatWhen(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now - d;
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr  = Math.floor(diffMs / 3600000);
  const diffDay = Math.floor(diffMs / 86400000);
  if (diffMin < 1)   return 'now';
  if (diffMin < 60)  return `${diffMin}m`;
  if (diffHr  < 24)  return `${diffHr}h`;
  if (diffDay < 7)   return `${diffDay}d`;
  return d.toLocaleDateString('en-PK', { day:'numeric', month:'short' });
}

function formatTime(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleTimeString('en-PK', { hour:'2-digit', minute:'2-digit', hour12:false });
}

const PAGE_SIZE = 50;
const WA_WINDOW_MS = 24 * 60 * 60 * 1000;

// Merge a freshly fetched page into the list: replace rows we already have,
// append the rest, keep everything else (later pages, a deep-linked thread).
function mergeThreads(prev, incoming, { reset = false } = {}) {
  if (reset) return incoming;
  const byId = new Map(prev.map((t) => [t.id, t]));
  for (const t of incoming) byId.set(t.id, t);
  return [...byId.values()];
}

// Last time the lead wrote — free text only delivers within 24h of that.
function lastInboundAt(conv) {
  const msgs = Array.isArray(conv?.messages) ? conv.messages : [];
  for (let i = msgs.length - 1; i >= 0; i -= 1) if (msgs[i].direction === 'INBOUND') return msgs[i].sentAt;
  return null;
}

function mapThread(conv) {
  // List rows carry the latest message first; a full thread (GET /:id) is ascending.
  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  const lastMsg = msgs.length ? (conv._ascending ? msgs[msgs.length - 1] : msgs[0]) : null;
  const isHumanTakeover = conv.status === 'HUMAN_TAKEOVER' || !conv.aiEnabled;
  const needsHuman = conv.lead?.humanFollowupRequired || false;
  // unread: last message is inbound and status isn't READ
  const unread = lastMsg && lastMsg.direction === 'INBOUND' && lastMsg.status !== 'READ' ? 1 : 0;
  return {
    id:          conv.id,
    name:        displayName(conv.contact?.name, conv.contact?.phone),
    phone:       formatPhone(conv.contact?.phone),
    preview:     lastMsg?.content || '…',
    when:        formatWhen(lastMsg?.sentAt || conv.updatedAt || conv.createdAt),
    unread,
    handler:     isHumanTakeover ? 'Human' : 'AI',
    stage:       conv.lead?.stage || 'NEW',
    score:       conv.lead?.scoreLabel || 'COLD',
    needsHuman,
    aiEnabled:   conv.aiEnabled,
    status:      conv.status,
    // Durable fact, unlike status: taking over rewrites status to
    // HUMAN_TAKEOVER and would otherwise erase every trace that this lead has
    // paid and is waiting on you.
    paymentProofDetected: conv.paymentProofDetected || false,
    leadId:      conv.leadId,
  };
}

function mapMessage(msg) {
  const from = msg.direction === 'INBOUND'
    ? 'contact'
    : msg.sender === 'AI' ? 'ai' : 'human';
  return {
    id:   msg.id,
    from,
    text: msg.content || '',
    type: msg.type || 'TEXT',
    mediaUrl: msg.mediaUrl || null,
    ts:   formatTime(msg.sentAt),
    raw:  msg,
  };
}

function formatPhone(phone = '') {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length === 12)
    return `+92 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  return `+${digits}`;
}

// ─────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────
// Fire a browser notification if the user has granted permission and the
// relevant notifPrefs channel is enabled in tenant settings.
function fireBrowserNotif(title, body) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, icon: '/favicon.ico' });
  } catch (_) {}
}

export default function Conversations() {
  const [threads,    setThreads]    = useState([]);
  const [activeId,   setActiveId]   = useState(null);
  const [messages,   setMessages]   = useState([]);
  const [activeConv, setActiveConv] = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [msgLoading, setMsgLoading] = useState(false);
  const [filter,     setFilter]     = useState('all');
  const [search,     setSearch]     = useState('');
  const [mobileView, setMobileView] = useState('list');

  // Track known thread states to detect changes between polls
  const knownThreadsRef = useRef(null);
  // Cache notifPrefs so we don't fetch settings on every poll
  const notifPrefsRef   = useRef(null);
  // Deep links: /conversations/:conversationId, ?id=<conversationId> (legacy
  // alert links) or ?leadId=<leadId> (lead panel). Resolved once, and the
  // thread is fetched directly if it is not on the loaded page — old threads
  // used to be unreachable because only the 50 newest were ever loaded.
  const { conversationId: routeId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const deepLinkRef     = useRef({ id: routeId || searchParams.get('id'), leadId: searchParams.get('leadId') });
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  // Search is debounced and sent to the server — the box searches the whole
  // inbox, not the rows that happen to be loaded.
  const [searchQ, setSearchQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearchQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const listParams = useCallback((p) => ({
    limit: PAGE_SIZE, page: p,
    ...(searchQ ? { search: searchQ } : {}),
    ...(filter === 'needs' ? { needsHuman: 'true' } : {}),
    ...(filter === 'ai' ? { aiEnabled: 'true' } : {}),
  }), [searchQ, filter]);

  // Load notifPrefs once from backend (non-blocking)
  useEffect(() => {
    settingsAPI.get().then((res) => {
      const s = res.data?.data?.settings || res.data?.settings || {};
      notifPrefsRef.current = s.notifPrefs || {};
    }).catch(() => {});
  }, []);

  // ── Load conversation list (page 1 with the current filters) ─────────
  // Polling re-fetches page 1 and merges; extra pages loaded via "Load more"
  // survive until the filters change.
  const filtersKey = `${searchQ}|${filter}`;
  const lastFiltersRef = useRef(filtersKey);
  const loadThreads = useCallback(async () => {
    try {
      const reset = lastFiltersRef.current !== filtersKey;
      lastFiltersRef.current = filtersKey;
      const res = await conversationsAPI.list(listParams(1));
      const convs = Array.isArray(res.data) ? res.data : (res?.data || []);
      const mapped = convs.map(mapThread);
      setTotal(res?.pagination?.total ?? mapped.length);
      if (reset) setPage(1);

      // ── Browser notification diffing (runs after initial load) ──
      if (knownThreadsRef.current !== null) {
        const prefs = notifPrefsRef.current || {};
        const prevMap = new Map(knownThreadsRef.current.map((t) => [t.id, t]));

        mapped.forEach((t) => {
          const prev = prevMap.get(t.id);
          // New HOT lead appeared
          if (!prev && t.scoreLabel === 'HOT' && prefs.hotLead?.browser) {
            fireBrowserNotif('🔥 HOT Lead', `${t.name} (${t.phone}) is ready to close.`);
          }
          // Conversation newly needs human
          if (prev && !prev.needsHuman && t.needsHuman && prefs.needsHuman?.browser) {
            fireBrowserNotif('🙋 Human Needed', `${t.name} — AI has escalated this conversation.`);
          }
          // Brand-new lead (any)
          if (!prev && prefs.newLead?.browser) {
            fireBrowserNotif('🆕 New Lead', `${t.name} started a conversation.`);
          }
        });
      }

      knownThreadsRef.current = mapped;
      setThreads((prev) => mergeThreads(prev, mapped, { reset }));
      // Deep link wins once; otherwise auto-select first on initial load.
      const wanted = deepLinkRef.current;
      if (wanted?.id || wanted?.leadId) {
        deepLinkRef.current = null;
        let id = wanted.id;
        if (!id && wanted.leadId) {
          try {
            const r = await conversationsAPI.byLead(wanted.leadId);
            id = r?.data?.id || r?.id || null;
          } catch (_) { id = null; }
        }
        if (id) {
          if (!mapped.some((t) => t.id === id)) await ensureThreadLoaded(id);
          setActiveId(id);
          setMobileView('detail');
        } else {
          setActiveId((prev) => prev || (mapped[0]?.id ?? null));
        }
      } else {
        setActiveId((prev) => prev || (mapped[0]?.id ?? null));
      }
    } catch (e) {
      console.error('[Conversations] list error', e);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listParams, filtersKey]);

  // A thread not on the loaded page (deep link, old thread) is fetched by id
  // and pinned to the top of the list.
  const ensureThreadLoaded = useCallback(async (id) => {
    try {
      const res = await conversationsAPI.get(id);
      const conv = res.data && typeof res.data === 'object' && !Array.isArray(res.data) ? res.data : res;
      if (!conv?.id) return false;
      const row = mapThread({ ...conv, _ascending: true });
      setThreads((prev) => (prev.some((t) => t.id === row.id) ? prev : [row, ...prev]));
      return true;
    } catch (e) {
      console.error('[Conversations] deep-link fetch error', e);
      return false;
    }
  }, []);

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = await conversationsAPI.list(listParams(next));
      const convs = Array.isArray(res.data) ? res.data : (res?.data || []);
      setThreads((prev) => mergeThreads(prev, convs.map(mapThread)));
      setTotal(res?.pagination?.total ?? total);
      setPage(next);
    } catch (e) {
      console.error('[Conversations] load more error', e);
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    loadThreads();
    const interval = setInterval(loadThreads, 8000); // poll every 8s
    return () => clearInterval(interval);
  }, [loadThreads]);

  // ── Load messages for active conversation ──────────────────
  const loadMessages = useCallback(async (id) => {
    if (!id) return;
    setMsgLoading(true);
    try {
      const res = await conversationsAPI.get(id);
      const conv = res.data && typeof res.data === 'object' && !Array.isArray(res.data) ? res.data : res;
      if (conv) {
        setActiveConv(conv);
        setMessages((conv.messages || []).map(mapMessage));
      }
    } catch (e) {
      console.error('[Conversations] get error', e);
    } finally {
      setMsgLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeId) return;
    loadMessages(activeId);
    const interval = setInterval(() => loadMessages(activeId), 5000); // poll every 5s
    return () => clearInterval(interval);
  }, [activeId, loadMessages]);

  const activeThread = threads.find((t) => t.id === activeId) || threads[0] || null;

  // Search / needs-human / AI-handled are applied by the server (see
  // listParams); only "unread" is a property of the loaded rows.
  const visible = useMemo(() => threads.filter((t) => !(filter === 'unread' && t.unread === 0)), [threads, filter]);

  const totalUnread = threads.reduce((s, t) => s + (t.unread || 0), 0);

  const handleSelect = (id) => {
    setActiveId(id);
    setMobileView('detail');
    // Keep the URL a shareable deep link to the open thread.
    navigate(`/conversations/${id}`, { replace: true });
  };

  const handleToggleAI = async (id, enabled) => {
    try {
      await conversationsAPI.toggleAI(id, enabled);
      // optimistic update
      setThreads((prev) => prev.map((t) => t.id === id ? { ...t, handler: enabled ? 'AI' : 'Human', aiEnabled: enabled } : t));
    } catch (e) {
      console.error('[Conversations] toggleAI error', e);
    }
  };

  const handleTakeover = async (id) => {
    try {
      await conversationsAPI.takeover(id);
      setThreads((prev) => prev.map((t) => t.id === id ? { ...t, handler: 'Human', aiEnabled: false } : t));
    } catch (e) {
      console.error('[Conversations] takeover error', e);
    }
  };

  const handleClearMessages = async (id) => {
    if (!window.confirm('Clear all messages in this conversation? This cannot be undone.')) return;
    try {
      await conversationsAPI.clearMessages(id);
      await loadMessages(id);
    } catch (e) {
      console.error('[Conversations] clearMessages error', e);
      alert(e.message);
    }
  };

  const handleDeleteConversation = async (id) => {
    if (!window.confirm('Delete this entire conversation? This cannot be undone.')) return;
    try {
      await conversationsAPI.deleteConversation(id);
      setActiveId(null);
      setMobileView('list');
      setThreads((prev) => prev.filter((t) => t.id !== id));
      await loadThreads();
    } catch (e) {
      console.error('[Conversations] deleteConversation error', e);
      alert(e.message);
    }
  };

  const handleHandback = async (id) => {
    try {
      await conversationsAPI.handback(id);
      setThreads((prev) => prev.map((t) => t.id === id ? { ...t, handler: 'AI', aiEnabled: true } : t));
    } catch (e) {
      console.error('[Conversations] handback error', e);
    }
  };

  const handleConfirmPayment = async (id) => {
    // Books revenue and is terminal for the lead, so it asks first. The backend
    // rejects a conversation with no proof on file (409) and refuses to book
    // without a fee (422) — Won always means paid.
    const raw = window.prompt('Enrollment fee received (PKR)?\nThe lead will be marked CLOSED_WON and the conversation closed.', String(ENROLMENT_FEE_PKR));
    if (raw === null) return;
    const fee = parseFloat(raw.replace(/[^\d.]/g, ''));
    if (!fee || fee <= 0) { alert('Enter the fee amount to confirm the payment.'); return; }
    try {
      await conversationsAPI.confirmPayment(id, fee, 'PKR');
      setThreads((prev) => prev.map((t) =>
        t.id === id ? { ...t, status: 'CLOSED', stage: 'CLOSED_WON', handler: 'Human', aiEnabled: false } : t));
    } catch (e) {
      console.error('[Conversations] confirmPayment error', e);
      alert(e.message);
    }
  };

  const handleSend = async (id, content) => {
    if (!content?.trim()) return;
    try {
      await conversationsAPI.sendMessage(id, content);
      await loadMessages(id);
    } catch (e) {
      console.error('[Conversations] sendMessage error', e);
      throw e;
    }
  };

  // Outside the 24h window only an approved template delivers (Meta 131047).
  const handleSendTemplate = async (id, name) => {
    await todayAPI.sendTemplate(id, name);
    await loadMessages(id);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-500/30 border-t-indigo-500 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex h-full">
      <ThreadList
        threads={visible}
        allCount={threads.length}
        activeId={activeId}
        onSelect={handleSelect}
        filter={filter}
        onFilter={setFilter}
        search={search}
        onSearch={setSearch}
        totalUnread={totalUnread}
        mobileView={mobileView}
        total={total}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
      />
      <ConvErrorBoundary resetKey={activeId} mobileView={mobileView}>
        {activeThread ? (
          <ConversationView
            thread={activeThread}
            messages={messages}
            msgLoading={msgLoading}
            mobileView={mobileView}
            onBack={() => setMobileView('list')}
            onToggleAI={(enabled) => handleToggleAI(activeThread.id, enabled)}
            onTakeover={() => handleTakeover(activeThread.id)}
            onHandback={() => handleHandback(activeThread.id)}
            onConfirmPayment={() => handleConfirmPayment(activeThread.id)}
            onSend={(content) => handleSend(activeThread.id, content)}
            onSendTemplate={(name) => handleSendTemplate(activeThread.id, name)}
            insideWindow={(() => { const t = lastInboundAt(activeConv); return !!t && (Date.now() - new Date(t).getTime()) < WA_WINDOW_MS; })()}
            onClearMessages={() => handleClearMessages(activeThread.id)}
            onDeleteConversation={() => handleDeleteConversation(activeThread.id)}
          />
        ) : (
          <section className="hidden min-w-0 flex-1 flex-col items-center justify-center bg-bg md:flex">
            <p className="text-sm text-slate-500">No conversations yet.</p>
          </section>
        )}
      </ConvErrorBoundary>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// LEFT — Thread list
// ─────────────────────────────────────────────────────────────
function ThreadList({ threads, allCount, activeId, onSelect, filter, onFilter, search, onSearch, totalUnread, mobileView, total = 0, onLoadMore, loadingMore }) {
  const FILTERS = [
    { id:'all',    label:'All' },
    { id:'unread', label:'Unread', badge: totalUnread || null },
    { id:'ai',     label:'AI-handled' },
    { id:'needs',  label:'Needs human' },
  ];

  return (
    <aside className={`${mobileView === 'list' ? 'flex' : 'hidden'} w-full shrink-0 flex-col border-r border-slate-800/60 bg-surface/30 md:flex md:w-[340px]`}>
      {/* Header */}
      <div className="border-b border-slate-800/60 px-4 py-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight">Conversations</h2>
          <span className="text-[11px] text-slate-500">{threads.length} of {Math.max(total, allCount)}</span>
        </div>
        {/* Search */}
        <div className="relative">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search by name, phone, message…"
            className="input-dark w-full rounded-lg py-2 pl-8 pr-3 text-sm placeholder-slate-600"
          />
        </div>
        {/* Filter chips */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => onFilter(f.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                filter === f.id
                  ? 'border-accent/40 bg-accent/15 text-indigo-400'
                  : 'border-slate-700/60 bg-transparent text-slate-400 hover:bg-surface2/60 hover:text-slate-200'
              }`}
            >
              {f.label}
              {f.badge ? <span className="rounded-full bg-accent/20 px-1.5 text-[9px] font-semibold text-indigo-400">{f.badge}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {/* Thread list */}
      <div className="flex-1 overflow-y-auto">
        {threads.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">No conversations match.</div>
        ) : (
          <ul>
            {threads.map((t) => (
              <ThreadRow key={t.id} thread={t} active={t.id === activeId} onClick={() => onSelect(t.id)} />
            ))}
          </ul>
        )}
        {allCount < total && (
          <button
            onClick={onLoadMore}
            disabled={loadingMore}
            className="m-3 w-[calc(100%-1.5rem)] rounded-lg border border-dashed border-slate-700/60 py-2 text-[11px] text-slate-400 hover:border-accent/40 hover:text-indigo-400 disabled:opacity-50"
          >
            {loadingMore ? 'Loading…' : `Load more · ${total - allCount} older`}
          </button>
        )}
      </div>
    </aside>
  );
}

function ThreadRow({ thread, active, onClick }) {
  return (
    <li>
      <button
        onClick={onClick}
        className={`flex w-full items-start gap-3 border-l-2 px-4 py-3 text-left transition-colors ${
          active
            ? 'border-accent bg-accent/10'
            : 'border-transparent hover:bg-surface2/40'
        }`}
      >
        {/* Avatar */}
        <div className="relative shrink-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-accent/30 to-accent2/30 text-xs font-semibold text-slate-200">
            {initials(thread.name)}
          </div>
          {thread.needsHuman && (
            <span
              title="Needs human"
              className="absolute -right-0.5 -top-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 border-bg bg-red-500"
            />
          )}
        </div>

        {/* Body */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`truncate text-sm ${thread.unread ? 'font-semibold text-slate-100' : 'font-medium text-slate-200'}`}>
              {thread.name}
            </span>
            <span className="ml-auto shrink-0 text-[10px] tabular-nums text-slate-500">{thread.when}</span>
          </div>
          <div className="mt-0.5">
            <p className={`truncate text-xs ${thread.unread ? 'text-slate-200' : 'text-slate-500'}`}>{thread.preview}</p>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <HandlerBadge handler={thread.handler} />
            <StagePill stage={thread.stage} />
            <ScorePill score={thread.score} />
            {thread.unread > 0 && (
              <span className="ml-auto rounded-full bg-accent px-1.5 text-[10px] font-bold text-white tabular-nums">
                {thread.unread}
              </span>
            )}
          </div>
        </div>
      </button>
    </li>
  );
}

function HandlerBadge({ handler }) {
  const isAI = handler === 'AI';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
        isAI ? 'border-accent/30 bg-accent/10 text-indigo-400' : 'border-amber-400/30 bg-amber-400/10 text-amber-300'
      }`}
    >
      <span className={`inline-block h-1 w-1 rounded-full ${isAI ? 'bg-accent' : 'bg-amber-300'}`} />
      {handler}
    </span>
  );
}

function StagePill({ stage }) {
  const s = STAGE_STYLES[stage] || STAGE_STYLES.NEW;
  return (
    <span className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${s.cls}`}>
      {s.label}
    </span>
  );
}

function ScorePill({ score }) {
  if (!score || !SCORE_STYLES[score]) return null;
  const s = SCORE_STYLES[score];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${s.cls}`}>
      <span className={`inline-block h-1 w-1 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Error boundary
// ─────────────────────────────────────────────────────────────
class ConvErrorBoundary extends React.Component {
  constructor(p){ super(p); this.state = { err: null }; }
  static getDerivedStateFromError(err){ return { err }; }
  componentDidCatch(err, info){ console.error('[Conversations] right-column render crash:', err, info); }
  componentDidUpdate(prevProps){
    if (prevProps.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null });
  }
  render(){
    if (this.state.err) {
      const mv = this.props.mobileView;
      return (
        <section className={`${mv === 'detail' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col items-center justify-center bg-bg p-8 text-center md:flex`}>
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-6 py-5 text-sm text-red-300 max-w-md">
            <div className="font-semibold mb-1">Couldn't render this conversation</div>
            <div className="text-xs text-red-300/80">{String(this.state.err?.message || this.state.err)}</div>
            <div className="mt-2 text-[11px] text-slate-500">Pick another thread, or reload the page.</div>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

// ─────────────────────────────────────────────────────────────
// RIGHT — Conversation view
// ─────────────────────────────────────────────────────────────
function ConversationView({ thread, messages, msgLoading, mobileView, onBack, onToggleAI, onTakeover, onHandback, onConfirmPayment, onSend, onSendTemplate, insideWindow = true, onClearMessages, onDeleteConversation }) {
  const [aiOn,  setAiOn]  = useState(thread.aiEnabled !== false);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef(null);
  // Backlog reply helper: outside the 24h window (or after Meta refuses a
  // free-text send) the composer offers the approved template instead.
  const [templates, setTemplates] = useState([]);
  const [tplName, setTplName] = useState('');
  const [forceTpl, setForceTpl] = useState(false);
  const [sendErr, setSendErr] = useState('');
  const [sending, setSending] = useState(false);
  const useTemplate = !insideWindow || forceTpl;
  useEffect(() => { setForceTpl(false); setSendErr(''); }, [thread.id]);
  useEffect(() => {
    if (!useTemplate || templates.length) return;
    todayAPI.templates().then((r) => {
      const list = r?.data ?? r ?? [];
      setTemplates(Array.isArray(list) ? list : []);
      const pick = (Array.isArray(list) ? list : []).find((t) => /no_reply_followup/i.test(t.name))
        || (Array.isArray(list) ? list : []).find((t) => /reengage|followup|follow_up/i.test(t.name)) || list[0];
      if (pick && !tplName) setTplName(pick.name);
    }).catch(() => setTemplates([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useTemplate]);

  // Sync AI toggle when thread changes
  useEffect(() => {
    setAiOn(thread.aiEnabled !== false);
    setDraft('');
  }, [thread.id, thread.aiEnabled]);

  // Scroll to bottom when messages load/update
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, thread.id]);

  const handleToggle = (val) => {
    setAiOn(val);
    onToggleAI(val);
  };

  const handleTakeoverClick = () => {
    setAiOn(false);
    onTakeover();
  };

  const handleHandbackClick = () => {
    setAiOn(true);
    onHandback();
  };

  const handleSend = async () => {
    if (!draft.trim() || sending) return;
    const text = draft.trim();
    setSending(true);
    setSendErr('');
    try {
      await onSend(text);
      setDraft('');
    } catch (e) {
      const status = e?.response?.status;
      if (status === 409 || !insideWindow) {
        setForceTpl(true);
        setSendErr('Outside the 24h window — free text will not deliver. Send the approved template below; the window reopens when they reply.');
      } else {
        setSendErr(e?.response?.data?.message || e?.message || 'Send failed');
      }
    } finally {
      setSending(false);
    }
  };

  const handleSendTemplate = async () => {
    if (!tplName || sending) return;
    if (!window.confirm(`Send the approved template "${tplName}" to ${thread.name}?`)) return;
    setSending(true);
    setSendErr('');
    try {
      await onSendTemplate(tplName);
      setForceTpl(false);
    } catch (e) {
      setSendErr(e?.response?.data?.message || e?.message || 'Template send failed');
    } finally {
      setSending(false);
    }
  };

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  return (
    <section className={`${mobileView === 'detail' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col bg-bg md:flex`}>
      {/* Header */}
      <header className="flex items-center gap-3 border-b border-slate-800/60 px-4 py-3.5 md:px-6">
        <button
          onClick={onBack}
          aria-label="Back to conversations"
          className="-ml-1 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-surface2/60 hover:text-slate-100 md:hidden"
        >
          <IconBack className="h-5 w-5" />
        </button>
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent/30 to-accent2/30 text-xs font-semibold text-slate-200">
          {initials(thread.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-100">{thread.name}</span>
            <StagePill stage={thread.stage} />
            <ScorePill score={thread.score} />
            {thread.needsHuman && (
              <span className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-red-300">
                <span className="inline-block h-1 w-1 animate-pulse rounded-full bg-red-400" />
                Needs human
              </span>
            )}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">{thread.phone}</div>
        </div>
        <AiToggle on={aiOn} onChange={handleToggle} />
        <ConvMenu onClearMessages={onClearMessages} onDeleteConversation={onDeleteConversation} />
      </header>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-5 md:px-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          <DateDivider label="Today" />
          {msgLoading && messages.length === 0 ? (
            <div className="flex justify-center py-8">
              <div className="w-6 h-6 rounded-full border-2 border-indigo-500/30 border-t-indigo-500 animate-spin" />
            </div>
          ) : messages.length === 0 ? (
            <p className="text-center text-xs text-slate-600 py-8">No messages yet.</p>
          ) : (
            messages.map((m) => <MessageBubble key={m.id} m={m} />)
          )}
        </div>
      </div>

      {/* Status bar above composer */}
      {/* Payment verification queue. Keyed on paymentProofDetected rather than
          status === 'PENDING_VERIFICATION': takeover rewrites status, so the
          status version vanished the moment an agent opened the thread to
          check the screenshot — which is exactly when it is needed. It clears
          on CLOSED_WON, when the seat is actually booked. */}
      {thread.paymentProofDetected && thread.stage !== 'CLOSED_WON' && (
        <div className="flex items-center justify-between gap-3 border-t border-emerald-400/25 bg-emerald-400/10 px-4 py-2.5 text-xs text-emerald-300 md:px-6">
          <div className="flex items-center gap-2">
            <span aria-hidden="true">💳</span>
            Payment proof received. Verify it against your bank, then confirm to book the seat.
          </div>
          <button
            onClick={onConfirmPayment}
            className="rounded-md bg-emerald-400/20 px-2.5 py-1 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-400/30"
          >
            Confirm payment →
          </button>
        </div>
      )}

      <div className={`flex items-center justify-between gap-3 border-t px-4 py-2.5 text-xs md:px-6 ${
        aiOn
          ? 'border-accent/20 bg-accent/5 text-indigo-400'
          : 'border-amber-400/20 bg-amber-400/5 text-amber-300'
      }`}>
        <div className="flex items-center gap-2">
          <span className={`inline-block h-1.5 w-1.5 rounded-full ${aiOn ? 'bg-accent animate-pulse' : 'bg-amber-300'}`} />
          {aiOn
            ? 'AI is handling this conversation. Replies are auto-sent.'
            : 'You have taken over. AI is paused for this thread.'}
        </div>
        <button
          onClick={aiOn ? handleTakeoverClick : handleHandbackClick}
          className="text-xs font-medium underline-offset-2 hover:underline"
        >
          {aiOn ? 'Take over →' : 'Hand back to AI →'}
        </button>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-800/60 bg-surface/40 px-4 py-3 md:px-6">
        {sendErr && <div className="mx-auto mb-2 max-w-3xl rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">{sendErr}</div>}
        {useTemplate ? (
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 text-[11px] text-amber-200/90">
              <b>Outside Meta's 24h window</b> — only an approved template reaches {thread.name}. If they reply, free text works again.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={tplName} onChange={(e) => setTplName(e.target.value)} className="input-dark min-w-[12rem] flex-1 rounded-lg px-2 py-2 text-xs">
                <option value="">Choose an approved template…</option>
                {templates.map((t) => <option key={t.name} value={t.name}>{t.name} — {t.source}</option>)}
              </select>
              <button type="button" onClick={handleSendTemplate} disabled={!tplName || sending} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-50">
                {sending ? 'Sending…' : 'Send template'}
              </button>
              {forceTpl && insideWindow && (
                <button type="button" onClick={() => setForceTpl(false)} className="text-xs text-slate-400 underline underline-offset-2 hover:text-slate-200">Back to free text</button>
              )}
            </div>
            {tplName && <div className="mt-2 whitespace-pre-line text-[11px] text-slate-400">{templates.find((t) => t.name === tplName)?.text}</div>}
            {!templates.length && <div className="mt-2 text-[11px] text-slate-500">No approved templates found — add one to an automation rule (Automations → rule → Meta template).</div>}
          </div>
        ) : (
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <button
            type="button"
            onClick={() => alert('Attachments coming soon.')}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-surface2 hover:text-slate-300"
            title="Attach (coming soon)"
          >
            <IconPaperclip className="h-4 w-4" />
          </button>
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder={aiOn ? 'AI is replying… type to take over' : `Message ${thread.name}…`}
            className="input-dark flex-1 resize-none rounded-lg px-3 py-2.5 text-sm placeholder-slate-600"
            style={{ maxHeight: 140 }}
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!draft.trim() || sending}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-accent to-accent2 px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-accent/20 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
          >
            {sending ? 'Sending…' : 'Send'}
            <IconSend className="h-4 w-4" />
          </button>
        </div>
        )}
      </div>
    </section>
  );
}

function AiToggle({ on, onChange }) {
  return (
    <button
      onClick={() => onChange(!on)}
      className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
        on
          ? 'border-accent/40 bg-accent/15 text-indigo-400 hover:bg-accent/20'
          : 'border-amber-400/40 bg-amber-400/10 text-amber-300 hover:bg-amber-400/15'
      }`}
      title={on ? 'AI is replying — click to take over' : 'You are replying — click to hand back to AI'}
    >
      <span className={`relative inline-block h-3.5 w-6 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-amber-400'}`}>
        <span className={`absolute top-0.5 inline-block h-2.5 w-2.5 rounded-full bg-white transition-transform ${on ? 'translate-x-3' : 'translate-x-0.5'}`} />
      </span>
      {on ? 'AI handling' : 'You handling'}
    </button>
  );
}

// ── Conversation context menu (⋮) — clear / delete ───────────────────
function ConvMenu({ onClearMessages, onDeleteConversation }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // Close on outside click
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-surface2/60 hover:text-slate-200"
        title="More options"
      >
        <svg fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" className="h-4 w-4">
          <circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-48 rounded-lg border border-slate-700/60 bg-surface2 py-1 shadow-xl">
          <button
            onClick={() => { setOpen(false); onClearMessages?.(); }}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-xs text-slate-300 transition-colors hover:bg-surface/60 hover:text-slate-100"
          >
            <svg fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" className="h-3.5 w-3.5 text-amber-400">
              <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>
            </svg>
            Clear all messages
          </button>
          <div className="mx-3 my-1 border-t border-slate-700/40" />
          <button
            onClick={() => { setOpen(false); onDeleteConversation?.(); }}
            className="flex w-full items-center gap-2 px-3.5 py-2 text-xs text-red-300 transition-colors hover:bg-red-500/10"
          >
            <svg fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" className="h-3.5 w-3.5">
              <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>
            </svg>
            Delete conversation
          </button>
        </div>
      )}
    </div>
  );
}

function MessageBubble({ m }) {
  const incoming = m.from === 'contact';
  const ai       = m.from === 'ai';

  // The ElevenLabs voice-note follow-up stores the SAME content as the text
  // reply it accompanies, so rendering it as another text bubble made every
  // AI reply look like it had been sent twice — show it as a compact chip
  // instead, since the words are already in the bubble directly above. The
  // welcome voice note is different: it's the ONLY message sent that turn
  // (no text bubble above it), so collapsing it the same way looked like no
  // reply had been sent at all. Give it its own full, visible bubble.
  if (!incoming && m.type === 'AUDIO' && m.text === '[Welcome voice note]') {
    return (
      <div className="flex w-full justify-end">
        <div className="flex max-w-[78%] flex-col items-end">
          <div className="flex items-center gap-2 rounded-2xl rounded-tr-sm bg-gradient-to-br from-accent to-accent2 px-3.5 py-2 text-[13.5px] text-white shadow-sm shadow-accent/20">
            <span aria-hidden="true">🎙️</span>
            <span>Welcome voice note</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 px-1 text-[10px] text-slate-500">
            <span className="rounded bg-accent/15 px-1 py-px font-semibold text-indigo-400">AI</span>
            <span className="tabular-nums">{m.ts}</span>
          </div>
        </div>
      </div>
    );
  }

  if (!incoming && m.type === 'AUDIO') {
    return (
      <div className="flex w-full justify-end">
        <div className="flex items-center gap-1.5 rounded-full bg-surface2/60 px-2.5 py-1 text-[10px] text-slate-400 ring-1 ring-white/5">
          <span aria-hidden="true">🎤</span>
          <span>Voice note sent</span>
          <span className="tabular-nums text-slate-500">{m.ts}</span>
        </div>
      </div>
    );
  }

  // Inbound (or any) image/document/video with a persisted file — show the
  // actual media, not the placeholder text. Older messages sent before this
  // fix have no mediaUrl (never downloaded), so they still fall through to
  // the plain-text bubble below rather than a broken image.
  if (m.mediaUrl && ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(m.type)) {
    const src = resolveUploadUrl(m.mediaUrl);
    return (
      <div className={`flex w-full ${incoming ? 'justify-start' : 'justify-end'}`}>
        <div className={`flex max-w-[78%] flex-col ${incoming ? 'items-start' : 'items-end'}`}>
          <div
            className={`overflow-hidden rounded-2xl shadow-sm ${
              incoming ? 'rounded-tl-sm' : 'rounded-tr-sm'
            }`}
          >
            {m.type === 'IMAGE' && (
              <a href={src} target="_blank" rel="noreferrer">
                <img src={src} alt="Shared image" className="block max-h-80 w-full object-cover" loading="lazy" />
              </a>
            )}
            {m.type === 'VIDEO' && (
              <video src={src} controls className="block max-h-80 max-w-full" />
            )}
            {m.type === 'DOCUMENT' && (
              <a
                href={src}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-2 bg-surface2/80 px-3.5 py-2.5 text-[13.5px] text-slate-100 hover:bg-surface2"
              >
                <span aria-hidden="true">📄</span>
                <span className="truncate">{m.text || 'Document'}</span>
              </a>
            )}
          </div>
          {m.text && m.type === 'IMAGE' && (
            <div className="mt-1 max-w-full whitespace-pre-line px-1 text-[12.5px] text-slate-300">{m.text}</div>
          )}
          <div className="mt-1 flex items-center gap-1.5 px-1 text-[10px] text-slate-500">
            {ai             && <span className="rounded bg-accent/15 px-1 py-px font-semibold text-indigo-400">AI</span>}
            {!incoming && !ai && <span className="rounded bg-violet-300/15 px-1 py-px font-semibold text-violet-300">You</span>}
            <span className="tabular-nums">{m.ts}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex w-full ${incoming ? 'justify-start' : 'justify-end'}`}>
      <div className={`flex max-w-[78%] flex-col ${incoming ? 'items-start' : 'items-end'}`}>
        <div
          className={`whitespace-pre-line rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed shadow-sm ${
            incoming
              ? 'rounded-tl-sm bg-surface2/80 text-slate-100'
              : ai
                ? 'rounded-tr-sm bg-gradient-to-br from-accent to-accent2 text-white shadow-accent/20'
                : 'rounded-tr-sm bg-violet-500/30 text-slate-50 ring-1 ring-violet-300/20'
          }`}
        >
          {m.text}
        </div>
        <div className="mt-1 flex items-center gap-1.5 px-1 text-[10px] text-slate-500">
          {ai             && <span className="rounded bg-accent/15 px-1 py-px font-semibold text-indigo-400">AI</span>}
          {!incoming && !ai && <span className="rounded bg-violet-300/15 px-1 py-px font-semibold text-violet-300">You</span>}
          <span className="tabular-nums">{m.ts}</span>
        </div>
      </div>
    </div>
  );
}

function DateDivider({ label }) {
  return (
    <div className="my-2 flex items-center gap-3 text-[10px] uppercase tracking-wider text-slate-600">
      <span className="h-px flex-1 bg-slate-800/60" />
      {label}
      <span className="h-px flex-1 bg-slate-800/60" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// helpers + icons
// ─────────────────────────────────────────────────────────────
function initials(name = '') {
  return name.split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
}
function svgProps(p) { return { fill:'none', stroke:'currentColor', strokeWidth:1.75, strokeLinecap:'round', strokeLinejoin:'round', viewBox:'0 0 24 24', ...p }; }
function IconSearch(p)   { return <svg {...svgProps(p)}><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>; }
function IconPaperclip(p){ return <svg {...svgProps(p)}><path d="M21 12.5 12.5 21a5 5 0 0 1-7-7L14 5.5a3.5 3.5 0 1 1 5 5L10.5 19a2 2 0 0 1-3-3l8-8"/></svg>; }
function IconSend(p)     { return <svg {...svgProps(p)}><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z"/></svg>; }
function IconBack(p)     { return <svg {...svgProps(p)}><path d="m15 18-6-6 6-6"/></svg>; }
