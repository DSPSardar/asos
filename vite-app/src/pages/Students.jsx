// src/pages/Students.jsx — DSP Student Lifecycle (Learn → Build → Earn)
import { useState, useEffect, useCallback, useRef } from 'react';
import { leadsAPI, analyticsAPI } from '@lib/api';
import { studentName, whatsappName, byNewestEnrolment, matchesStudent } from '@lib/studentRoster';

// ── Phase config ──────────────────────────────────────────────────────────────
const PHASES = {
  LEARN: {
    label: 'Learn',
    color: 'indigo',
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/30',
    text: 'text-indigo-400',
    dot: 'bg-indigo-500',
    icon: '📚',
    desc: 'Foundation + Prompt Mastery (Week 1-2)',
    progress: 33,
  },
  BUILD: {
    label: 'Build',
    color: 'violet',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/30',
    text: 'text-violet-400',
    dot: 'bg-violet-500',
    icon: '🛠️',
    desc: 'Agent Building + Project (Week 3-4)',
    progress: 66,
  },
  EARN: {
    label: 'Earn',
    color: 'emerald',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/30',
    text: 'text-emerald-400',
    dot: 'bg-emerald-500',
    icon: '💰',
    desc: 'Client Work + Dollar Income',
    progress: 100,
  },
};

const PHASE_STEPS = {
  LEARN: [
    { label: 'Enrolled & payment confirmed', done: true },
    { label: 'Week 1 sessions attended', done: true },
    { label: 'Week 2 sessions attended', done: true },
    { label: 'Prompt mastery assessment', done: false },
    { label: 'SECP certificate issued', done: false },
  ],
  BUILD: [
    { label: 'Enrolled & payment confirmed', done: true },
    { label: 'All sessions completed', done: true },
    { label: 'SECP certificate issued', done: true },
    { label: 'First AI agent built', done: true },
    { label: 'Internship/project assigned', done: false },
    { label: 'Client project delivered', done: false },
  ],
  EARN: [
    { label: 'Enrolled & payment confirmed', done: true },
    { label: 'All sessions completed', done: true },
    { label: 'SECP certificate issued', done: true },
    { label: 'First AI agent built', done: true },
    { label: 'First client project delivered', done: true },
    { label: 'Earning in PKR/USD', done: true },
  ],
};

// ── Formatters ────────────────────────────────────────────────────────────────
const fmtPKR  = (v) => `Rs. ${Number(v).toLocaleString('en-PK')}`;
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-PK', { day:'2-digit', month:'short', year:'numeric' }) : '—';

// ── Minimal CSV parser (handles quoted fields) ────────────────────────
const parseCSV = (text) => {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
};

// Flexible headers: name, phone/whatsapp/number, email, fee/amount/paid,
// enrolled/date, phase
const HEADER_MAP = {
  name: 'name', student: 'name', 'student name': 'name',
  phone: 'phone', whatsapp: 'phone', number: 'phone', mobile: 'phone', 'phone number': 'phone',
  email: 'email',
  fee: 'fee', amount: 'fee', paid: 'fee', price: 'fee', 'fee paid': 'fee',
  enrolled: 'enrolledAt', date: 'enrolledAt', 'enrolled date': 'enrolledAt', 'enrollment date': 'enrolledAt',
  phase: 'phase',
};

const csvToStudents = (text) => {
  const rows = parseCSV(text);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => HEADER_MAP[h.trim().toLowerCase()] || null);
  return rows.slice(1).map((cells) => {
    const obj = {};
    headers.forEach((key, i) => { if (key && cells[i] !== undefined) obj[key] = cells[i].trim(); });
    return obj;
  }).filter((o) => o.phone || o.name);
};

// One card per PERSON. A returning student can own more than one paid won
// lead row; the KPI endpoint counts distinct contacts, so the roster must too
// (keep the most recent enrollment). Mirrors backend dedupeByContact.
const dedupeByContact = (leads) => {
  const byContact = new Map();
  for (const l of leads) {
    const key = l.contactId || l.contact?.id || l.id;
    const prev = byContact.get(key);
    const newer = !prev || (l.closedAt && (!prev.closedAt || new Date(l.closedAt) > new Date(prev.closedAt)));
    if (newer) byContact.set(key, l);
  }
  return [...byContact.values()].sort(byNewestEnrolment);
};

// The backend clamps a page at 200 rows; request exactly that and paginate.
const PAGE_SIZE = 200;
// Upper bound so a runaway roster can't spin forever.
const MAX_STUDENTS = 5000;

export default function Students() {
  const [students, setStudents]   = useState([]);
  const [loading, setLoading]     = useState(true);
  const [search, setSearch]       = useState('');
  const [phase, setPhase]         = useState('ALL');
  const [selected, setSelected]   = useState(null);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState(null);
  // Header numbers come from /analytics/enrollments — the SAME endpoint the
  // DSP Reports KPIs read — never from summing whatever rows this page loaded.
  // The two pages used to compute "students" independently and disagreed
  // (375 / Rs 4.93M here vs 373 / Rs 4.80M on Reports, Sep 2026).
  const [summary, setSummary] = useState(null);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    analyticsAPI.enrollments()
      .then((res) => setSummary(res?.data?.data ?? res?.data ?? null))
      .catch(() => setSummary(null));
    try {
      // enrolledOnly: a student is someone with a recorded fee. CLOSED_WON on
      // its own also contains AI-closed leads and test threads, which is why
      // this page used to claim 422 students against 279 real enrollments.
      //
      // The API clamps limit at 200 (leads.controller). Asking for 500 returned
      // one clamped page, and the header counted the rows it happened to receive
      // — so a roster of 306 displayed as "200" with revenue short by every
      // student past the cap. Page through until the roster is complete, the
      // same way Pipeline does.
      const collected = [];
      let page = 1;

      // eslint-disable-next-line no-constant-condition
      while (true) {
        const res = await leadsAPI.list({
          stage: 'CLOSED_WON', enrolledOnly: true, limit: PAGE_SIZE, page,
        });
        const batch = res?.data ?? [];
        collected.push(...batch);

        // Render rows as they arrive so a large roster isn't a blank screen.
        setStudents(dedupeByContact(collected));

        const pages = res?.pagination?.pages ?? 1;
        if (batch.length === 0 || page >= pages || collected.length >= MAX_STUDENTS) break;
        page += 1;
      }

      setStudents(dedupeByContact(collected));
    } catch {
      setStudents([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const onImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const text = await file.text();
      const rows = csvToStudents(text);
      if (rows.length === 0) {
        setImportMsg('No rows found — need headers like: name, phone, fee, enrolled date');
      } else {
        const res = await leadsAPI.importStudents(rows.slice(0, 500));
        const r = res?.data?.data ?? res?.data ?? {};
        setImportMsg(`Imported ✓ ${r.created || 0} new, ${r.updated || 0} updated, ${r.invalid || 0} invalid (no phone)`);
        load();
      }
    } catch (err) {
      setImportMsg(err?.response?.data?.message || 'Import failed — check the file and try again');
    } finally {
      setImporting(false);
      setTimeout(() => setImportMsg(null), 8000);
    }
  };

  const filtered = students.filter(s => {
    const matchSearch = matchesStudent(s, search);
    const matchPhase  = phase === 'ALL' || (s.dspPhase || 'LEARN') === phase;
    return matchSearch && matchPhase;
  });

  // ── Phase summary counts ──────────────────────────────────────────
  const phaseCounts = { LEARN: 0, BUILD: 0, EARN: 0 };
  students.forEach(s => { const p = s.dspPhase || 'LEARN'; if (phaseCounts[p] !== undefined) phaseCounts[p]++; });
  // Header figures: shared endpoint first; the loaded roster is only a
  // fallback while the summary request is in flight or if it failed.
  const rosterRevenue = students.reduce((sum, s) => sum + (parseFloat(s.enrollmentFee ?? s.dealValue) || 0), 0);
  const totalEnrolled = summary?.allTime?.students ?? students.length;
  const totalRevenue  = summary?.allTime?.revenue  ?? rosterRevenue;

  return (
    <div className="flex flex-col h-full">
      {/* ── Header ──────────────────────────────────────────────── */}
      <div className="border-b border-slate-800/60 px-6 py-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-100">Student Lifecycle</h1>
            <p className="text-xs text-slate-400 mt-0.5">Track every student's journey — Learn → Build → Earn</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Total enrolled:</span>
            <span className="text-sm font-bold text-slate-100">{totalEnrolled}</span>
            <span className="ml-3 text-xs text-slate-400">Revenue:</span>
            <span className="text-sm font-bold text-emerald-400">{fmtPKR(totalRevenue)}</span>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onImportFile} />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              className="ml-3 rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs font-medium text-indigo-400 transition hover:bg-accent/20 disabled:opacity-50"
            >
              {importing ? 'Importing…' : '⬆ Import CSV'}
            </button>
          </div>
        </div>

        {importMsg && (
          <div className="mt-3 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-xs text-slate-200">{importMsg}</div>
        )}

        {/* Phase summary pills */}
        <div className="flex gap-3 mt-4 flex-wrap">
          {[['ALL', '📊', 'All Students', students.length, 'text-slate-300', 'bg-slate-700/50 border-slate-700'],
            ['LEARN', '📚', 'Learn Phase', phaseCounts.LEARN, 'text-indigo-400', 'bg-indigo-500/10 border-indigo-500/30'],
            ['BUILD', '🛠️', 'Build Phase', phaseCounts.BUILD, 'text-violet-400', 'bg-violet-500/10 border-violet-500/30'],
            ['EARN',  '💰', 'Earning',     phaseCounts.EARN,  'text-emerald-400','bg-emerald-500/10 border-emerald-500/30'],
          ].map(([key, icon, label, count, textCls, bgCls]) => (
            <button
              key={key}
              onClick={() => setPhase(key)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${bgCls} ${textCls} ${phase === key ? 'ring-1 ring-current' : 'opacity-70 hover:opacity-100'}`}
            >
              <span>{icon}</span>
              <span>{label}</span>
              <span className="ml-0.5 font-bold">{count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Search bar ──────────────────────────────────────────── */}
      <div className="px-6 py-3 border-b border-slate-800/40">
        <input
          type="text"
          placeholder="Search by name, phone, email or city…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full max-w-sm bg-slate-800/60 border border-slate-700/60 rounded-lg px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500/60"
        />
      </div>

      {/* ── Grid / List ──────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Student cards */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <div className="w-6 h-6 border-2 border-indigo-500/30 border-t-indigo-500 rounded-full animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-slate-500 gap-2">
              <span className="text-3xl">🎓</span>
              <span className="text-sm">No students found</span>
              {students.length === 0 && <span className="text-xs">Run the DSP seed script first</span>}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filtered.map(s => (
                <StudentCard
                  key={s.id}
                  student={s}
                  onClick={() => setSelected(s)}
                  isSelected={selected?.id === s.id}
                />
              ))}
            </div>
          )}
        </div>

        {/* Detail panel */}
        {selected && (
          <div className="w-80 border-l border-slate-800/60 overflow-y-auto flex-shrink-0">
            <StudentDetail student={selected} onClose={() => setSelected(null)} />
          </div>
        )}
      </div>
    </div>
  );
}

// ── StudentCard ───────────────────────────────────────────────────────────────
function StudentCard({ student, onClick, isSelected }) {
  const p    = student.dspPhase || 'LEARN';
  const cfg  = PHASES[p] || PHASES.LEARN;
  const name = studentName(student);
  const waName = whatsappName(student);
  const city = student.contact?.city || '—';
  const age  = student.contact?.ageGroup || '—';
  const initials = name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();
  const fmtDate2 = (d) => d ? new Date(d).toLocaleDateString('en-PK', { day:'2-digit', month:'short' }) : '—';
  const fmtFee = (s) => {
    const amount = parseFloat(s.enrollmentFee ?? s.dealValue);
    if (!Number.isFinite(amount) || amount <= 0) return '—';
    const prefix = !s.currency || s.currency === 'PKR' ? 'Rs.' : s.currency;
    return `${prefix} ${amount.toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
  };

  return (
    <button
      onClick={onClick}
      className={`text-left w-full bg-surface/60 border rounded-xl p-4 transition-all hover:border-indigo-500/40 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/20 ${
        isSelected ? 'border-indigo-500/50 ring-1 ring-indigo-500/30' : 'border-slate-800/60'
      }`}
    >
      {/* Avatar + name */}
      <div className="flex items-center gap-3 mb-3">
        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
          {initials}
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-100 truncate">{name}</div>
          {waName && <div className="text-xs text-slate-500 truncate">WhatsApp: {waName}</div>}
          <div className="text-xs text-slate-400">{city} · {age}</div>
        </div>
      </div>

      {/* Phase badge */}
      <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold w-fit mb-3 ${cfg.bg} ${cfg.border} ${cfg.text}`}>
        <span>{cfg.icon}</span>
        <span>{cfg.label} Phase</span>
      </div>

      {/* Progress bar */}
      <div className="w-full bg-slate-700/50 rounded-full h-1.5 mb-2">
        <div
          className={`h-1.5 rounded-full transition-all ${cfg.dot}`}
          style={{ width: `${cfg.progress}%` }}
        />
      </div>

      {/* Meta */}
      <div className="flex justify-between text-xs text-slate-500 mt-1">
        <span>Enrolled {fmtDate2(student.closedAt)}</span>
        {/* Real amount from the lead — this was hardcoded "Rs. 10,000" from the
            bootcamp era, so Mastery students (PKR 28,000) displayed the old price. */}
        <span className="text-emerald-400 font-medium">{fmtFee(student)}</span>
      </div>
    </button>
  );
}

// ── StudentDetail ─────────────────────────────────────────────────────────────
function StudentDetail({ student, onClose }) {
  const p   = student.dspPhase || 'LEARN';
  const cfg = PHASES[p] || PHASES.LEARN;
  const steps = PHASE_STEPS[p] || PHASE_STEPS.LEARN;
  const name  = studentName(student);
  const waName = whatsappName(student);
  const email = student.contact?.email || '';
  const phone = student.contact?.phone || '—';
  const city  = student.contact?.city  || '—';
  const age   = student.contact?.ageGroup || '—';
  const qual  = student.qualificationData || {};
  const initials = name.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();

  return (
    <div className="p-5">
      {/* Close + header */}
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm font-semibold text-slate-100">Student Profile</span>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-100 text-lg leading-none">×</button>
      </div>

      {/* Avatar */}
      <div className="flex flex-col items-center text-center mb-5">
        <div className="w-14 h-14 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-lg font-bold text-white mb-2">
          {initials}
        </div>
        <div className="text-sm font-semibold text-slate-100">{name}</div>
        <div className="text-xs text-slate-400 mt-0.5">{city} · {age}</div>
        {waName && <div className="text-xs text-slate-500 mt-0.5">WhatsApp: {waName}</div>}
        <div className="text-xs text-slate-500 mt-0.5">{phone}</div>
        {email && <div className="text-xs text-slate-500 mt-0.5 break-all">{email}</div>}
      </div>

      {/* Phase badge + progress */}
      <div className={`flex items-center justify-between px-3 py-2 rounded-lg border mb-4 ${cfg.bg} ${cfg.border}`}>
        <span className={`flex items-center gap-1.5 text-xs font-semibold ${cfg.text}`}>
          <span>{cfg.icon}</span> {cfg.label} Phase
        </span>
        <span className={`text-xs font-bold ${cfg.text}`}>{cfg.progress}%</span>
      </div>
      <div className="w-full bg-slate-700/50 rounded-full h-2 mb-5">
        <div className={`h-2 rounded-full ${cfg.dot}`} style={{ width: `${cfg.progress}%` }} />
      </div>

      {/* Phase description */}
      <div className="text-xs text-slate-400 mb-4 px-1">{cfg.desc}</div>

      {/* Checklist */}
      <div className="mb-5">
        <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Milestones</div>
        <div className="space-y-2">
          {steps.map((step, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className={`w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 text-[10px] ${
                step.done ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-400' : 'bg-slate-700/60 border border-slate-600/50 text-slate-500'
              }`}>
                {step.done ? '✓' : '○'}
              </div>
              <span className={`text-xs ${step.done ? 'text-slate-300' : 'text-slate-500'}`}>{step.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Info rows */}
      <div className="space-y-2 border-t border-slate-800/60 pt-4">
        {[
          ['Source', student.sourceUtm?.source?.replace(/_/g,' ') || '—'],
          ['Occupation', qual.occupation || '—'],
          ['Goal', qual.goal || '—'],
          ['Tech background', qual.techBackground || '—'],
          ['Enrolled', fmtDate(student.closedAt)],
          ['Enrollment fee', student.dealValue ? fmtPKR(parseFloat(student.dealValue)) : '—'],
          ['AI Score', `${student.aiScore}/100`],
        ].map(([label, val]) => (
          <div key={label} className="flex justify-between text-xs">
            <span className="text-slate-500">{label}</span>
            <span className="text-slate-300 capitalize">{val}</span>
          </div>
        ))}
      </div>

      {/* Phase progression buttons */}
      <div className="mt-5 space-y-2 border-t border-slate-800/60 pt-4">
        <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Move Phase</div>
        {Object.entries(PHASES).map(([key, c]) => (
          <button
            key={key}
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-all ${
              key === p
                ? `${c.bg} ${c.border} ${c.text} ring-1 ring-current`
                : 'bg-slate-800/40 border-slate-700/40 text-slate-400 hover:border-slate-600 hover:text-slate-300'
            }`}
          >
            <span>{c.icon}</span> {c.label}
            {key === p && <span className="ml-auto text-[10px] opacity-60">current</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
