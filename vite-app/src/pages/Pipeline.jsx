// src/pages/Pipeline.jsx — Leads page (route: /leads). Kanban + Table views,
// search/filter, slide-out detail panel, "+ New Lead" modal.
import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { PageHeader } from '@pages/Layout';
import { contactsAPI, leadsAPI } from '@lib/api';
import { ENROLMENT_FEE_PKR } from '@lib/constants';
import { displayName } from '@lib/displayName';
import { DEMO_ACCESS_TOKEN, useAuthStore } from '@stores/auth.store';
import { useRealtimeRefresh } from '@/hooks/useRealtimeSync';

// ─────────────────────────────────────────────────────────────
// Lead loading
// ─────────────────────────────────────────────────────────────
// Rows per API request. The backend clamps limit at 200.
const PAGE_SIZE = 200;
// Hard ceiling so a very large tenant can't lock the browser up. If a tenant
// ever passes this, the header count still shows the true total.
const MAX_LEADS = 5000;

// Maps the date filter to an ISO cutoff the API understands.
const createdSinceFor = (dateFilter) => {
  if (dateFilter === '24h') return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  if (dateFilter === '7d')  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  return null;
};

// ─────────────────────────────────────────────────────────────
// Style maps
// ─────────────────────────────────────────────────────────────
const STAGES = [
  { key:'NEW',       label:'New',       color:'#c15f3c', accent:'border-indigo-500/40 bg-indigo-500/5' },
  { key:'QUALIFIED', label:'Qualified', color:'#06b6d4', accent:'border-cyan-500/40 bg-cyan-500/5' },
  { key:'PROPOSAL',  label:'Proposal',  color:'#a855f7', accent:'border-violet-500/40 bg-violet-500/5' },
  { key:'WON',       label:'Won',       color:'#10b981', accent:'border-emerald-500/40 bg-emerald-500/5' },
  { key:'LOST',      label:'Lost',      color:'#5a6b8c', accent:'border-slate-500/30 bg-slate-500/5' },
];

const SCORE_STYLES = {
  HOT:  { label:'HOT',  dot:'bg-red-400',   pill:'bg-red-500/15 text-red-300 border-red-500/30' },
  WARM: { label:'WARM', dot:'bg-amber-400', pill:'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  COLD: { label:'COLD', dot:'bg-sky-400',   pill:'bg-sky-500/15 text-sky-300 border-sky-500/30' },
};

const SOURCES = ['DSP CRM', 'WhatsApp', 'WhatsApp Ads', 'Facebook Ads', 'Instagram', 'Website', 'Referral', 'Organic'];
const SOURCE_COLOR = {
  'DSP CRM':       'bg-violet-500/10 text-violet-300 border-violet-500/30',
  'WhatsApp':      'bg-green-500/10 text-green-300 border-green-500/30',
  'WhatsApp Ads':  'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  'Facebook Ads':  'bg-blue-500/10 text-blue-300 border-blue-500/30',
  'Instagram':     'bg-pink-500/10 text-pink-300 border-pink-500/30',
  'Website':       'bg-slate-500/10 text-slate-300 border-slate-500/30',
  'Referral':      'bg-amber-500/10 text-amber-300 border-amber-500/30',
  'Organic':       'bg-teal-500/10 text-teal-300 border-teal-500/30',
};

// ─────────────────────────────────────────────────────────────
// MOCK DATA — 25 leads. Each has lastMessages so the slide-out
// panel never goes blank. Timeline is generated from stage.
// ─────────────────────────────────────────────────────────────
const LEADS = [
  // ── NEW (10) ──────────────────────────────────────────────
  { id:'l1',  name:'Ahmed Khan',     phone:'+92 333 4421872', stage:'NEW',       score:'HOT',  source:'WhatsApp Ads', lastActivity:'2m',  value:2500000,  owner:'Saad', notes:'Fractional units inquiry, 25 lakh entry budget',
    lastMessages:[
      { from:'contact', text:'Assalam o alaikum, Boulevard Tower REIT mein 1 unit means kya? 100 sft? Itna chota?', ts:'14:22' },
      { from:'ai',      text:'Walaikum assalam Ahmed sir! Jee bilkul, 1 unit = 100 sft hai — yeh smallest entry point hai (fractional). Starting investment size 18,000 sft hai. Aap ka budget range share kar dein?', ts:'14:22' },
      { from:'contact', text:'Around 25 lakh budget hai. Studio entry possible hogi?', ts:'14:25' },
    ]},
  { id:'l2',  name:'Fatima Sheikh',  phone:'+92 345 9001775', stage:'NEW',       score:'WARM', source:'Facebook Ads', lastActivity:'18m', value:1500000,  owner:'Saad', notes:'Wants RDA/CDC approval letters before booking',
    lastMessages:[
      { from:'contact', text:'Hello, Boulevard Tower REIT ke baare mein info chahiye is hafte.', ts:'13:51' },
      { from:'ai',      text:'Hi Fatima madam! Bilkul, brochure aur consultation set kar dete hain. Kis cheez se shuru karein?', ts:'13:51' },
      { from:'contact', text:'Pehle RDA aur CDC approval ke documents dekhna hai.', ts:'13:55' },
    ]},
  { id:'l3',  name:'Imran Sheikh',   phone:'+92 311 6677889', stage:'NEW',       score:'COLD', source:'Website',      lastActivity:'1h',  value:300000,   owner:'Saad', notes:'First-time investor, exploring fractional entry',
    lastMessages:[
      { from:'contact', text:'Boulevard Tower REIT mein invest karna ho to minimum kya hai?', ts:'13:10' },
      { from:'ai',      text:'Walaikum assalam Imran sir! Starting size 18,000 sft hai (1 unit = 100 sft). 20% downpayment + 42 monthly installments. Projected IRR 31%. Aap ka budget range?', ts:'13:11' },
      { from:'contact', text:'Theek hai, dekh ke batata hoon.', ts:'13:14' },
    ]},
  { id:'l4',  name:'Maryam Ali',     phone:'+92 308 1122334', stage:'NEW',       score:'HOT',  source:'Instagram',    lastActivity:'1h',  value:6000000,  owner:'Saad', notes:'60 lakh, ready to book studio after consultation',
    lastMessages:[
      { from:'contact', text:'Aap ka Instagram post dekha tha I-14 Boulevard Tower ka. Detail chahiye.', ts:'12:55' },
      { from:'ai',      text:'Hi Maryam madam! Sardar Group (Centaurus banane wale) ka project hai, Arif Habib REIT manage kar rahe hain. Projected IRR 31%. Aap ka allocation range?', ts:'12:55' },
      { from:'contact', text:'60 lakh tak. Aaj evening consultation possible hai? 5 PM?', ts:'13:00' },
    ]},
  { id:'l5',  name:'Saad Ali',       phone:'+92 312 5544336', stage:'NEW',       score:'WARM', source:'Referral',     lastActivity:'2h',  value:3200000,  owner:'Saad', notes:'Referred by Hassan Raza',
    lastMessages:[
      { from:'contact', text:'Hassan bhai ne refer kiya hai, Boulevard Tower REIT ki details chahiye.', ts:'12:00' },
      { from:'ai',      text:'Walaikum assalam Saad sir! Hassan bhai already mention kar chuke hain. 32 lakh range mein studio ya entire 1-bed unit possible hai, plus fractional bhi option hai.', ts:'12:01' },
      { from:'contact', text:'Pricing aur payment plan share kar dein.', ts:'12:05' },
    ]},
  { id:'l6',  name:'Hira Ahmed',     phone:'+92 322 8877665', stage:'NEW',       score:'COLD', source:'WhatsApp Ads', lastActivity:'3h',  value:280000,   owner:'Saad', notes:'Just gathering info, no commitment',
    lastMessages:[
      { from:'contact', text:'I-14 Islamabad ke project ki info chahiye, returns kya hain?', ts:'11:00' },
      { from:'ai',      text:'Walaikum assalam Hira madam! Boulevard Tower REIT — I-14 adjacent. Projected IRR 31%, capital appreciation 30-50%. RDA/CDC/SECP approved. Interest level?', ts:'11:01' },
      { from:'contact', text:'Sirf research kar rahi hoon abhi.', ts:'11:10' },
    ]},
  { id:'l7',  name:'Faisal Khan',    phone:'+92 301 2244668', stage:'NEW',       score:'WARM', source:'Facebook Ads', lastActivity:'4h',  value:8000000,  owner:'Saad', notes:'80 lakh family savings allocation',
    lastMessages:[
      { from:'contact', text:'Family savings allocate karna hai. 80 lakh range.', ts:'10:00' },
      { from:'ai',      text:'Hi Faisal sir! 80 lakh ke liye entire 2-bed apartment ya multiple shop units fit hote hain. 20% down (16 lakh) + 42 monthly installments. Consultation interest?', ts:'10:01' },
      { from:'contact', text:'Haan, lekin pehle brochure PDF share karein.', ts:'10:05' },
    ]},
  { id:'l8',  name:'Tariq Hussain',  phone:'+92 333 9988776', stage:'NEW',       score:'HOT',  source:'Referral',     lastActivity:'5h',  value:12000000, owner:'Saad', notes:'HNW, multiple shop units interest',
    lastMessages:[
      { from:'contact', text:'1.2 crore allocation karna hai. Multiple shop units possible hain?', ts:'09:00' },
      { from:'ai',      text:'Walaikum assalam Tariq bhai! 1.2 crore ticket size pe multiple shop units ya entire apartment options hain — sharing basis bhi possible hai. Saad bhai consultation karwa dete hain?', ts:'09:01' },
      { from:'contact', text:'Haan jaldi schedule karwa dein.', ts:'09:05' },
    ]},
  { id:'l9',  name:'Noor Fatima',    phone:'+92 345 1122993', stage:'NEW',       score:'WARM', source:'Instagram',    lastActivity:'6h',  value:4200000,  owner:'Saad', notes:'Newlyweds, first joint investment',
    lastMessages:[
      { from:'contact', text:'Hum dono shadi ke baad pehla investment plan kar rahe hain.', ts:'08:00' },
      { from:'ai',      text:'Mubarak ho Noor madam! Joint investment ke liye sharing basis option achi hai — multiple buyers mil ke unit khareed sakte hain. 42 lakh range mein studio ya entire 1-bed fit hote hain.', ts:'08:01' },
      { from:'contact', text:'Hum dono consultation karenge weekend pe.', ts:'08:10' },
    ]},
  { id:'l10', name:'Adnan Malik',    phone:'+92 311 5544221', stage:'NEW',       score:'COLD', source:'Website',      lastActivity:'8h',  value:180000,   owner:'Saad', notes:'Small budget, exploring fractional entry',
    lastMessages:[
      { from:'contact', text:'Budget 1.8 lakh hai, kuch options hain?', ts:'06:00' },
      { from:'ai',      text:'Walaikum assalam Adnan sir! Starting investment size 18,000 sft hai (lowest entry). 1.8 lakh budget mein 20% downpayment ke baad bhi gap reh jayega — sharing basis discuss kar sakte hain.', ts:'06:01' },
      { from:'contact', text:'Theek hai, sochta hoon.', ts:'06:30' },
    ]},

  // ── QUALIFIED (6) ─────────────────────────────────────────
  { id:'l11', name:'Ayesha Malik',   phone:'+92 321 9870034', stage:'QUALIFIED', score:'HOT',  source:'Facebook Ads', lastActivity:'18m', value:2500000,  owner:'Saad', notes:'Consultation booked tomorrow 3 PM — PSX listing horizon',
    lastMessages:[
      { from:'contact', text:'Kal 3 PM possible hai consultation?', ts:'13:51' },
      { from:'ai',      text:'Bilkul Ayesha madam! Confirmed: Kal 3:00 PM advisor call. Calendar invite + Zoom link bhej deti hoon.', ts:'13:51' },
      { from:'contact', text:'Perfect, kal milte hain.', ts:'13:54' },
    ]},
  { id:'l12', name:'Sadia Khan',     phone:'+92 312 4488776', stage:'QUALIFIED', score:'WARM', source:'WhatsApp Ads', lastActivity:'1h',  value:5500000,  owner:'Saad', notes:'Comparing fractional vs entire studio',
    lastMessages:[
      { from:'contact', text:'Studio vs fractional — kis option mein faida zyada hai?', ts:'13:00' },
      { from:'ai',      text:'Hi Sadia madam! Projected IRR 31% aur capital appreciation 30-50% — yeh same applies on both. Difference ticket size aur exit flexibility ka hai. Comparison sheet bhej deti hoon.', ts:'13:00' },
      { from:'contact', text:'Sheet receive ho gayi, dekh ke decide karungi.', ts:'13:10' },
    ]},
  { id:'l13', name:'Kamran Iqbal',   phone:'+92 304 7766554', stage:'QUALIFIED', score:'HOT',  source:'Referral',     lastActivity:'3h',  value:9000000,  owner:'Saad', notes:'CEO, 90 lakh budget, multi-unit interest',
    lastMessages:[
      { from:'contact', text:'Premium options share karein, 90 lakh range.', ts:'11:00' },
      { from:'ai',      text:'Walaikum assalam Kamran sahab! 90 lakh budget mein entire 2-bed apartment ya multiple shop units possible hain. Detailed payment plan PDF bhej dun?', ts:'11:01' },
      { from:'contact', text:'Aaj evening consultation book kar lein.', ts:'11:05' },
    ]},
  { id:'l14', name:'Mehwish Ali',    phone:'+92 322 8855443', stage:'QUALIFIED', score:'WARM', source:'Instagram',    lastActivity:'5h',  value:3800000,  owner:'Saad', notes:'Working professional, monthly installment fit',
    lastMessages:[
      { from:'contact', text:'Working girl hoon, monthly installment kitni hogi 1-bed ke liye?', ts:'09:00' },
      { from:'ai',      text:'Mehwish madam, payment plan: 20% down + 42 monthly installments. Aap ka shortlist size confirm karein to exact installment calculate karke share kar deti hoon.', ts:'09:01' },
      { from:'contact', text:'Consultation timings batayein.', ts:'09:05' },
    ]},
  { id:'l15', name:'Asad Sheikh',    phone:'+92 333 6677889', stage:'QUALIFIED', score:'COLD', source:'Website',      lastActivity:'1d',  value:6500000,  owner:'Saad', notes:'Family discussion pending, slow decision',
    lastMessages:[
      { from:'contact', text:'Brochure bhej dein, family se discuss karunga.', ts:'Yesterday' },
      { from:'ai',      text:'Asad sir, brochure + payment plan PDF bhej diya hai. Sardar Group + Arif Habib + RDA/CDC/SECP approval letters bhi attach hain. Family meeting ke baad batayein.', ts:'Yesterday' },
      { from:'contact', text:'OK shukria.', ts:'Yesterday' },
    ]},
  { id:'l16', name:'Sara Tariq',     phone:'+92 345 9988770', stage:'QUALIFIED', score:'WARM', source:'WhatsApp Ads', lastActivity:'2d',  value:4000000,  owner:'Saad', notes:'Qualified, parents discussion pending',
    lastMessages:[
      { from:'contact', text:'Returns acche lag rahe hain, payment plan kya hai?', ts:'2 days ago' },
      { from:'ai',      text:'Sara madam, 20% downpayment + 42 monthly installments. 40 lakh range mein studio ya 1-bed entire unit fit hote hain.', ts:'2 days ago' },
      { from:'contact', text:'Theek hai, parents se discuss karke batati hoon.', ts:'2 days ago' },
    ]},

  // ── PROPOSAL (5) ───────────────────────────────────────────
  { id:'l17', name:'Hassan Raza',    phone:'+92 300 7654129', stage:'PROPOSAL',  score:'HOT',  source:'Facebook Ads', lastActivity:'47m', value:42000000, owner:'Saad', notes:'4.2 crore, multi shop units + sharing basis, terms locked',
    lastMessages:[
      { from:'contact', text:'Sir 4 cr ke shop units + sharing basis ke terms confirm karwa dein.', ts:'13:21' },
      { from:'human',   text:'Hassan bhai, term sheet email kar diya hai — partners ke names aur split percentage finalize karein. 20% down receive hone par allotment letters issue ho jayenge.', ts:'13:18' },
      { from:'contact', text:'Theek hai, terms acceptable hain.', ts:'13:15' },
    ]},
  { id:'l18', name:'Bilal Ahmed',    phone:'+92 312 8866442', stage:'PROPOSAL',  score:'COLD', source:'Referral',     lastActivity:'2h',  value:9000000,  owner:'Saad', notes:'90 lakh allocation, partner review pending',
    lastMessages:[
      { from:'contact', text:'PDF brochure email kar dein please, partner ke saath review karna hai.', ts:'12:25' },
      { from:'ai',      text:'Bilal sir, brochure + payment plan PDF bhej diya hai. Sardar Group + Arif Habib credibility highlight ki hai partner ke liye.', ts:'12:30' },
      { from:'contact', text:'OK partner se discuss karke next week reply karta hoon.', ts:'12:35' },
    ]},
  { id:'l19', name:'Usman Ali',      phone:'+92 333 7711209', stage:'PROPOSAL',  score:'WARM', source:'WhatsApp Ads', lastActivity:'6h',  value:1800000,  owner:'Saad', notes:'Downpayment debited but allotment letter not received — accounts reconciling',
    lastMessages:[
      { from:'contact', text:'Hello? Sir urgent hai, downpayment debit ho gayi but allotment letter nahi mila!', ts:'15:33' },
      { from:'contact', text:'Sir please jaldi response do, mujhe written confirmation chahiye downpayment receive hone ki.', ts:'15:14' },
      { from:'contact', text:'Refund chahiye! Account se 18 lakh debit ho gaye but allotment letter nahi mila!', ts:'15:01' },
    ]},
  { id:'l20', name:'Lubna Khan',     phone:'+92 311 4422889', stage:'PROPOSAL',  score:'HOT',  source:'Instagram',    lastActivity:'1d',  value:18000000, owner:'Saad', notes:'1.8 cr — entire 2-bed apartment, signing tomorrow',
    lastMessages:[
      { from:'contact', text:'1.8 crore ki entire 2-bed apartment lock kar lein.', ts:'Yesterday' },
      { from:'ai',      text:'Lubna madam, entire 2-bed apartment 1.8 crore par confirmed. Saad bhai aap se booking paperwork ke liye contact karenge.', ts:'Yesterday' },
      { from:'contact', text:'Perfect, kal booking finalize karna chahti hoon.', ts:'Yesterday' },
    ]},
  { id:'l21', name:'Junaid Ahmed',   phone:'+92 322 6655443', stage:'PROPOSAL',  score:'WARM', source:'Website',      lastActivity:'3d',  value:7000000,  owner:'Saad', notes:'70 lakh allocation, awaiting spouse approval',
    lastMessages:[
      { from:'contact', text:'Wife ne dekh liya hai term sheet, decide karke batayenge.', ts:'3 days ago' },
      { from:'ai',      text:'Junaid sir, koi jaldi nahi hai. Allocation 2 weeks ke liye reserve hai aap ke naam pe.', ts:'3 days ago' },
      { from:'contact', text:'Shukria, week ke aakhir tak final answer.', ts:'3 days ago' },
    ]},

  // ── WON (3) ───────────────────────────────────────────────
  { id:'l22', name:'Zara Iqbal',     phone:'+92 304 5512983', stage:'WON',       score:'HOT',  source:'Facebook Ads', lastActivity:'5h',  value:6800000,  owner:'Saad', notes:'68 lakh booked, allotment letter issued, 1st installment 1 May',
    lastMessages:[
      { from:'contact', text:'Booking confirm ho gayi alhamdulillah. Allotment letter mil gaya. Shukria team!', ts:'13:22' },
      { from:'ai',      text:'Aap ka shukria Zara madam! Welcome to the Boulevard Tower REIT investor family!', ts:'13:19' },
      { from:'contact', text:'Allahamdulillah. Bohot smooth process tha aap ki team ke saath.', ts:'13:18' },
    ]},
  { id:'l23', name:'Rabia Khan',     phone:'+92 345 2233110', stage:'WON',       score:'WARM', source:'Referral',     lastActivity:'2d',  value:8500000,  owner:'Saad', notes:'85 lakh booked — entire 1-bed unit, referral lead',
    lastMessages:[
      { from:'contact', text:'Downpayment transfer ho gayi.', ts:'2 days ago' },
      { from:'ai',      text:'Mubarak ho Rabia madam! Allotment letter 15 May ko issue ho jayegi. Welcome onboarding email bhi bhej diya hai.', ts:'2 days ago' },
      { from:'contact', text:'Shukria!', ts:'2 days ago' },
    ]},
  { id:'l24', name:'Waqas Ali',      phone:'+92 312 9988775', stage:'WON',       score:'HOT',  source:'WhatsApp Ads', lastActivity:'5d',  value:25000000, owner:'Saad', notes:'2.5 cr — multiple shop units, biggest ticket this quarter',
    lastMessages:[
      { from:'contact', text:'Sab paperwork done. Allotment letters May main mil jayenge.', ts:'5 days ago' },
      { from:'human',   text:'Waqas bhai, congrats! Biggest shop units ticket of the quarter from your side. Always available aap ke liye.', ts:'5 days ago' },
      { from:'contact', text:'Aap ki team ki wajah se hua. Future allocations bhi aap ke saath.', ts:'5 days ago' },
    ]},

  // ── LOST (1) ──────────────────────────────────────────────
  { id:'l25', name:'Sana Tariq',     phone:'+92 322 4490012', stage:'LOST',      score:'COLD', source:'Instagram',    lastActivity:'3d',  value:1500000,  owner:'Saad', notes:'Wanted ready-to-move property, not pre-listing project',
    lastMessages:[
      { from:'contact', text:'PSX listing 3 saal door hai. Mujhe ready property chahiye, REIT mein interest nahi filhal.', ts:'3 days ago' },
      { from:'ai',      text:'Theek hai Sana madam. Aap ke contact ko notebook mein rakh leti hoon, agar future mein pre-listing projects consider karein to notify karungi.', ts:'3 days ago' },
      { from:'contact', text:'Shukria.', ts:'3 days ago' },
    ]},
];

// ─────────────────────────────────────────────────────────────
// Timeline generator — based on stage, builds 3–7 history events
// ─────────────────────────────────────────────────────────────
const TIMELINE_TEMPLATES = {
  NEW:       ['created', 'ai_replied'],
  QUALIFIED: ['created', 'ai_replied', 'qualified'],
  PROPOSAL:  ['created', 'ai_replied', 'qualified', 'prospectus_sent', 'consultation_booked'],
  WON:       ['created', 'ai_replied', 'qualified', 'prospectus_sent', 'consultation_completed', 'subscription_received', 'won'],
  LOST:      ['created', 'ai_replied', 'qualified', 'prospectus_sent', 'lost'],
};

function buildTimeline(lead) {
  const events = TIMELINE_TEMPLATES[lead.stage] || TIMELINE_TEMPLATES.NEW;
  const labels = {
    created:                 { label:`Lead created from ${lead.source}`, kind:'system' },
    ai_replied:              { label:`AI auto-greeted ${lead.name.split(' ')[0]}`, kind:'ai' },
    qualified:               { label:`AI qualified as ${lead.score}`, kind:'ai' },
    prospectus_sent:         { label:`Brochure + payment plan sent (target ${formatPKR(lead.value)} ticket)`, kind:'ai' },
    consultation_booked:     { label:'Advisor consultation call booked', kind:'system' },
    consultation_completed:  { label:'Consultation completed — KYC docs collected', kind:'system' },
    subscription_received:   { label:`Downpayment received: ${formatPKR(lead.value * 0.2)} (20%)`, kind:'human' },
    won:                     { label:'Booking confirmed — allotment letter issued', kind:'system' },
    lost:                    { label:`Marked as LOST: ${lead.notes}`, kind:'system' },
  };
  return events.map((e, i) => ({ id:`tl-${lead.id}-${i}`, ...labels[e], when: i === events.length - 1 ? lead.lastActivity : `${events.length - i}d ago` }));
}

// ─────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────
export default function Pipeline() {
  const isDemo = useAuthStore((state) => state.token === DEMO_ACCESS_TOKEN);
  const [view, setView] = useState('kanban'); // 'kanban' | 'table'
  const [search, setSearch] = useState('');
  const [scoreFilter, setScoreFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [activeId, setActiveId] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const [dbLeads, setDbLeads] = useState([]);
  const [loading, setLoading] = useState(false);
  const [totalLeads, setTotalLeads] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  // Non-null once a preview has run — the next click is the real import.
  const [syncPreview, setSyncPreview] = useState(null);

  const allLeads = useMemo(() => (isDemo && dbLeads.length === 0 ? LEADS : dbLeads), [dbLeads, isDemo]);

  const loadDbLeads = useCallback(async () => {
    if (isDemo) {
      setDbLeads([]);
      setTotalLeads(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // The API is paginated. This page used to request a single page of 100
      // and drop the rest, so tenants with more than 100 leads silently saw a
      // fraction of their pipeline. Page through until we have them all.
      const params = { limit: PAGE_SIZE };
      if (sourceFilter === 'DSP CRM') params.fromDsp = '1';
      if (search.trim()) params.search = search.trim();
      if (scoreFilter !== 'all') params.scoreLabel = scoreFilter;
      const since = createdSinceFor(dateFilter);
      if (since) params.createdSince = since;

      const collected = [];
      let page = 1;
      let total = 0;

      // eslint-disable-next-line no-constant-condition
      while (true) {
        const res = await leadsAPI.list({ ...params, page });
        const batch = res.data || [];
        total = res.pagination?.total ?? batch.length;
        collected.push(...batch.map(mapApiLeadToUi));

        // Show rows as they arrive so a big pipeline isn't a blank screen.
        setDbLeads([...collected]);
        setTotalLeads(total);

        const pages = res.pagination?.pages ?? 1;
        if (batch.length === 0 || page >= pages || collected.length >= MAX_LEADS) break;
        page += 1;
      }

      setDbLeads(collected);
      setTotalLeads(total);
    } catch (error) {
      setSyncMessage(error.message);
    } finally {
      setLoading(false);
    }
  }, [sourceFilter, search, scoreFilter, dateFilter, isDemo]);

  useEffect(() => {
    loadDbLeads();
  }, [loadDbLeads]);

  // Another tab (or another user on the team) changed a lead — reload so this
  // tab never sits on a stale pipeline or a stale revenue total. Our own
  // mutations are patched locally (updateLead) and their echo is skipped.
  const realtimeReload = useCallback(() => {
    if (Date.now() < skipRealtimeUntil.current) return;
    loadDbLeads();
  }, [loadDbLeads]);
  useRealtimeRefresh(realtimeReload);

  const filtered = useMemo(() => {
    return allLeads.filter((l) => {
      if (scoreFilter !== 'all' && l.score !== scoreFilter) return false;
      if (sourceFilter !== 'all' && l.source !== sourceFilter) return false;
      // Live leads are date-filtered on the server (createdSince), so the whole
      // pipeline is searched rather than just the rows already loaded. The demo
      // dataset is static, so it still filters here.
      if (isDemo) {
        if (dateFilter === '24h' && !/m$|^\d+h$/.test(l.lastActivity)) return false;
        if (dateFilter === '7d'  && /^\d+d$/.test(l.lastActivity) && parseInt(l.lastActivity,10) > 7) return false;
      }
      return true;
    });
  }, [allLeads, scoreFilter, sourceFilter, dateFilter, isDemo]);

  const active = activeId ? allLeads.find((l) => l.id === activeId) : null;

  // Two steps on purpose. An import creates leads, and creating a lead can fire
  // the tenant's automation rules at a real phone number, so the first click
  // only reports what would happen and the second one commits it.
  const onSync = async () => {
    setSyncing(true);
    setSyncMessage('');
    try {
      const res = await leadsAPI.syncDsp(syncPreview !== null);
      const stats = res.data || {};

      if (stats.dryRun) {
        setSyncPreview(stats.inserted || 0);
        setSyncMessage(
          `Preview — ${stats.inserted || 0} new lead(s) would be imported `
          + `(${stats.skipped || 0} already in the pipeline, ${stats.invalid || 0} without a usable phone). `
          + 'Click Sync again to import them.',
        );
      } else {
        setSyncPreview(null);
        setSyncMessage(`DSP sync done: ${stats.inserted || 0} imported, ${stats.skipped || 0} skipped, ${stats.invalid || 0} invalid`);
        await loadDbLeads();
      }
    } catch (error) {
      setSyncPreview(null);
      setSyncMessage(error.message);
    } finally {
      setSyncing(false);
    }
  };

  // A mutation used to re-page the whole pipeline (1,400+ leads × every page
  // × every board re-render) and the realtime broadcast of that same change
  // triggered a second full reload — that is the "Mark as Won freezes the tab"
  // bug. Now: patch the one card from the API response and ignore our own
  // realtime echo for a moment. A response without a lead (notes) still reloads.
  const skipRealtimeUntil = useRef(0);
  const updateLead = async (leadId, updater) => {
    const target = allLeads.find((l) => l.id === leadId);
    if (!target?.apiId) return;
    const res = await updater(target.apiId);
    const apiLead = res?.data && typeof res.data === 'object' && !Array.isArray(res.data) ? res.data : null;
    if (apiLead?.id && apiLead.stage) {
      skipRealtimeUntil.current = Date.now() + 4000;
      setDbLeads((prev) => prev.map((l) => (l.apiId === apiLead.id ? patchUiLead(l, apiLead) : l)));
      return;
    }
    await loadDbLeads();
  };

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle={
          `${filtered.length} of ${allLeads.length} shown` +
          // Surfaces the server-side total so a mismatch between what is loaded
          // and what exists is visible instead of silent.
          (totalLeads != null && totalLeads > allLeads.length ? ` (${totalLeads} total)` : '') +
          ` · ${formatPKR(filtered.reduce((s,l) => s + l.value, 0))} pipeline`
        }
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={onSync}
              disabled={syncing}
              className="rounded-lg border border-slate-700/60 bg-surface2/40 px-3.5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-surface2/80 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {syncing ? 'Syncing...' : 'Sync from DSP CRM'}
            </button>
            <button
              onClick={() => setNewOpen(true)}
              className="rounded-lg bg-gradient-to-r from-accent to-accent2 px-3.5 py-2 text-sm font-medium text-white shadow-lg shadow-accent/20 transition-transform hover:scale-[1.02]"
            >
              + New Lead
            </button>
          </div>
        }
      />

      <div className="flex flex-col gap-4 p-6">
        {/* Toolbar: view toggle + search + filters */}
        <Toolbar
          view={view} setView={setView}
          search={search} setSearch={setSearch}
          scoreFilter={scoreFilter} setScoreFilter={setScoreFilter}
          sourceFilter={sourceFilter} setSourceFilter={setSourceFilter}
          dateFilter={dateFilter} setDateFilter={setDateFilter}
        />
        {syncMessage && <div className="text-xs text-slate-400">{syncMessage}</div>}

        {loading && (
          <div className="text-xs text-slate-500">
            {totalLeads != null && totalLeads > 0
              ? `Loading leads... ${allLeads.length} of ${totalLeads}`
              : 'Loading leads...'}
          </div>
        )}

        {/* View body */}
        {view === 'kanban'
          ? <KanbanView leads={filtered} onSelect={setActiveId} />
          : <TableView  leads={filtered} onSelect={setActiveId} />}
      </div>

      {/* Slide-out detail panel */}
      <DetailPanel
        lead={active}
        onClose={() => setActiveId(null)}
        onStageChange={(leadId, nextStage) => {
          // Won means PAID — the backend rejects CLOSED_WON without a fee (422).
          if (nextStage === 'CLOSED_WON') {
            const raw = window.prompt('Enrollment fee received (PKR)?', String(ENROLMENT_FEE_PKR));
            if (raw === null) return;
            const fee = parseFloat(raw.replace(/[^\d.]/g, ''));
            if (!fee || fee <= 0) { alert('Enter the fee amount to mark this lead Won.'); return; }
            return updateLead(leadId, (apiId) => leadsAPI.updateStage(apiId, 'CLOSED_WON', undefined, fee, 'PKR'));
          }
          return updateLead(leadId, (apiId) => leadsAPI.updateStage(apiId, nextStage));
        }}
        onMarkWon={(leadId) => {
          const raw = window.prompt('Enrollment fee received (PKR)?', String(ENROLMENT_FEE_PKR));
          if (raw === null) return;
          const fee = parseFloat(raw.replace(/[^\d.]/g, ''));
          if (!fee || fee <= 0) { alert('Enter the fee amount to mark this lead Won.'); return; }
          return updateLead(leadId, (apiId) => leadsAPI.updateStage(apiId, 'CLOSED_WON', undefined, fee, 'PKR'));
        }}
        onAddNote={(leadId, content) => updateLead(leadId, (apiId) => leadsAPI.addNote(apiId, content))}
        onUpdateValue={(leadId, value) => updateLead(leadId, (apiId) => leadsAPI.updateDeal(apiId, Number(value), 'PKR'))}
        onDelete={async (leadId) => {
          const target = allLeads.find((l) => l.id === leadId);
          if (!target?.apiId) return;
          await leadsAPI.deleteLead(target.apiId);
          setActiveId(null);
          await loadDbLeads();
        }}
      />

      {/* New lead modal */}
      {newOpen && <NewLeadModal onClose={() => setNewOpen(false)} onCreated={loadDbLeads} />}
    </>
  );
}

// ─────────────────────────────────────────────────────────────
// Toolbar
// ─────────────────────────────────────────────────────────────
function Toolbar({ view, setView, search, setSearch, scoreFilter, setScoreFilter, sourceFilter, setSourceFilter, dateFilter, setDateFilter }) {
  return (
    <div className="glass-card flex flex-wrap items-center gap-3 rounded-xl p-3">
      {/* View toggle */}
      <div className="flex items-center rounded-lg border border-slate-700/60 bg-surface/50 p-0.5">
        <button
          onClick={() => setView('kanban')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${view === 'kanban' ? 'bg-accent/20 text-indigo-400' : 'text-slate-400 hover:text-slate-200'}`}
        >
          Kanban
        </button>
        <button
          onClick={() => setView('table')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${view === 'table' ? 'bg-accent/20 text-indigo-400' : 'text-slate-400 hover:text-slate-200'}`}
        >
          Table
        </button>
      </div>

      <div className="h-6 w-px bg-slate-800/60" />

      {/* Search */}
      <div className="relative min-w-[220px] flex-1">
        <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, phone, notes, message…"
          className="input-dark w-full rounded-lg py-1.5 pl-8 pr-3 text-sm placeholder-slate-600"
        />
      </div>

      {/* Filters */}
      <Select label="Score"  value={scoreFilter}  onChange={setScoreFilter}
              options={[['all','All scores'], ['HOT','🔥 Hot'], ['WARM','Warm'], ['COLD','Cold']]} />
      <Select label="Source" value={sourceFilter} onChange={setSourceFilter}
              options={[['all','All sources'], ...SOURCES.map((s) => [s, s])]} />
      <Select label="Date"   value={dateFilter}   onChange={setDateFilter}
              options={[['all','All time'], ['24h','Last 24h'], ['7d','Last 7 days']]} />
    </div>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-500">
      <span className="hidden sm:inline">{label}:</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="input-dark cursor-pointer rounded-lg py-1.5 pl-2.5 pr-7 text-xs text-slate-200"
      >
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

// ─────────────────────────────────────────────────────────────
// Kanban
// ─────────────────────────────────────────────────────────────
// Columns are windowed: a stage with 900 leads renders COLUMN_PAGE cards and
// a "show more" button, not 900 DOM nodes on every keystroke. Cards and
// columns are memoised so patching one lead re-renders one card.
const COLUMN_PAGE = 60;

function KanbanView({ leads, onSelect }) {
  const byStage = useMemo(() => {
    const out = {};
    for (const s of STAGES) out[s.key] = [];
    for (const l of leads) (out[l.stage] || (out[l.stage] = [])).push(l);
    return out;
  }, [leads]);
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {STAGES.map((s) => <KanbanColumn key={s.key} stage={s} cards={byStage[s.key] || []} onSelect={onSelect} />)}
    </div>
  );
}

const KanbanColumn = React.memo(function KanbanColumn({ stage: s, cards, onSelect }) {
  const [shown, setShown] = useState(COLUMN_PAGE);
  const total = useMemo(() => cards.reduce((sum, l) => sum + l.value, 0), [cards]);
  const visible = cards.length > shown ? cards.slice(0, shown) : cards;
  return (
    <div className={`flex flex-col rounded-xl border ${s.accent}`}>
      <div className="flex items-center justify-between border-b border-slate-800/40 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-200">{s.label}</span>
          <span className="text-[10px] tabular-nums text-slate-500">· {cards.length}</span>
        </div>
        <span className="text-[10px] font-semibold tabular-nums text-slate-400">{formatPKR(total)}</span>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2.5" style={{ maxHeight: 'calc(100vh - 320px)' }}>
        {cards.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-slate-600">No leads</div>
        ) : (
          visible.map((c) => <LeadCard key={c.id} lead={c} onSelect={onSelect} />)
        )}
        {cards.length > shown && (
          <button
            onClick={() => setShown((n) => n + COLUMN_PAGE)}
            className="w-full rounded-lg border border-dashed border-slate-700/60 py-2 text-[11px] text-slate-400 hover:border-accent/40 hover:text-indigo-400"
          >
            Show {Math.min(COLUMN_PAGE, cards.length - shown)} more · {cards.length - shown} hidden
          </button>
        )}
      </div>
    </div>
  );
});

const LeadCard = React.memo(function LeadCard({ lead, onSelect }) {
  const onClick = () => onSelect(lead.id);
  return (
    <button
      onClick={onClick}
      className="group w-full rounded-lg border border-slate-800/60 bg-surface/40 p-2.5 text-left transition-all hover:border-accent/30 hover:bg-surface2/40"
    >
      <div className="flex items-start gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent/30 to-accent2/30 text-[10px] font-semibold text-slate-200">
          {initials(lead.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1">
            <span className="truncate text-sm font-medium text-slate-100">{lead.name}</span>
            <ScorePill score={lead.score} />
          </div>
          <div className="text-[10px] tabular-nums text-slate-500">{lead.phone}</div>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between">
        <SourceBadge source={lead.source} />
        <div className="flex items-center gap-1.5">
          {lead.humanFollowupRequired && (
            <span title="Human follow-up required" className="text-xs leading-none">🔥</span>
          )}
          {lead.aiScore > 0 && (
            <span className="rounded border border-slate-700/50 bg-slate-800/60 px-1 py-0.5 text-[9px] tabular-nums text-slate-400">
              AI {lead.aiScore}/10
            </span>
          )}
        </div>
      </div>
      {lead.intent && (
        <div className="mt-1 truncate text-[10px] text-slate-500">{intentLabel(lead.intent)}</div>
      )}
      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
        <span>{lead.lastActivity} ago · {formatPKR(lead.value)}</span>
        <span className="text-slate-600 transition-colors group-hover:text-indigo-400">View →</span>
      </div>
    </button>
  );
});

// ─────────────────────────────────────────────────────────────
// Table
// ─────────────────────────────────────────────────────────────
function TableView({ leads, onSelect }) {
  const [sortKey, setSortKey] = useState('lastActivity');
  const [sortDir, setSortDir] = useState('desc');

  const sorted = useMemo(() => {
    const arr = [...leads];
    arr.sort((a, b) => {
      // lastActivity is a display string — "32d", "5d", "2h". Comparing those
      // as text put 32d above 5d and 10h above 2h, so the one column people
      // sort by date with was the one that never sorted by date. Compare the
      // timestamp behind it instead.
      if (sortKey === 'lastActivity') {
        const cmp = (a.createdAtMs || 0) - (b.createdAtMs || 0);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      const av = a[sortKey], bv = b[sortKey];
      const cmp = (typeof av === 'number' && typeof bv === 'number')
        ? av - bv
        : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [leads, sortKey, sortDir]);

  const headers = [
    ['name',         'Name'],
    ['phone',        'Phone'],
    ['stage',        'Stage'],
    ['score',        'Score'],
    ['source',       'Source'],
    ['lastActivity','Last contact'],
    ['value',        'Value'],
    ['owner',        'Owner'],
  ];

  const onSort = (k) => {
    if (sortKey === k) setSortDir((d) => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(k); setSortDir('desc'); }
  };

  return (
    <div className="glass-card overflow-hidden rounded-xl">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-800/60 bg-surface/40 text-left text-[10px] uppercase tracking-wider text-slate-500">
              {headers.map(([k, label]) => (
                <th key={k} onClick={() => onSort(k)} className="cursor-pointer select-none px-3 py-2 font-semibold transition-colors hover:text-slate-200">
                  {label}
                  <span className="ml-1 text-slate-700">{sortKey === k ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                </th>
              ))}
              <th className="px-3 py-2 text-right text-[10px] uppercase tracking-wider text-slate-500">Actions</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((l) => (
              <tr
                key={l.id}
                onClick={() => onSelect(l.id)}
                className="cursor-pointer border-b border-slate-800/30 transition-colors hover:bg-surface2/40"
              >
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-accent/30 to-accent2/30 text-[10px] font-semibold">
                      {initials(l.name)}
                    </div>
                    <span className="text-slate-100">{l.name}</span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-xs tabular-nums text-slate-400">{l.phone}</td>
                <td className="px-3 py-2.5"><StagePill stage={l.stage} /></td>
                <td className="px-3 py-2.5"><ScorePill score={l.score} /></td>
                <td className="px-3 py-2.5"><SourceBadge source={l.source} /></td>
                <td className="px-3 py-2.5 text-xs tabular-nums text-slate-400">{l.lastActivity} ago</td>
                <td className="px-3 py-2.5 text-xs font-semibold tabular-nums text-slate-200">{formatPKR(l.value)}</td>
                <td className="px-3 py-2.5 text-xs text-slate-500">{l.owner}</td>
                <td className="px-3 py-2.5 text-right text-[11px] text-indigo-400">View →</td>
              </tr>
            ))}
            {sorted.length === 0 && (
              <tr><td colSpan={9} className="px-6 py-12 text-center text-sm text-slate-500">No leads match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Slide-out detail panel
// ─────────────────────────────────────────────────────────────
function DetailPanel({ lead, onClose, onStageChange, onMarkWon, onAddNote, onUpdateValue, onDelete }) {
  // ESC to close
  useEffect(() => {
    if (!lead) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lead, onClose]);

  const open = !!lead;
  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 z-30 bg-black/60 transition-opacity ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      />
      {/* Panel */}
      <aside
        className={`fixed right-0 top-0 z-40 flex h-full w-full max-w-md flex-col border-l border-slate-800/60 bg-bg shadow-2xl transition-transform ${open ? 'translate-x-0' : 'translate-x-full'}`}
      >
        {lead && (
          <DetailContent
            lead={lead}
            onClose={onClose}
            onStageChange={onStageChange}
            onMarkWon={onMarkWon}
            onAddNote={onAddNote}
            onUpdateValue={onUpdateValue}
            onDelete={onDelete}
          />
        )}
      </aside>
    </>
  );
}

// What actually happened to a real lead, from its Activity rows. The demo
// workspace keeps its scripted timeline; a real lead never gets one.
const ACTIVITY_KIND = { AI_ACTION: 'ai', NOTE: 'human', CALL: 'human', EMAIL: 'human', STAGE_CHANGE: 'system', SYSTEM: 'system' };

export const historyFromActivities = (activities = []) => activities.map((a) => ({
  id: `act-${a.id}`,
  label: a.user?.fullName ? `${a.content} — ${a.user.fullName}` : a.content,
  kind: ACTIVITY_KIND[a.type] || 'system',
  when: a.createdAt ? new Date(a.createdAt).toLocaleString() : '',
}));

function useLeadHistory(lead) {
  const isReal = Boolean(lead.apiId);
  // undefined = loading, null = could not load, [] = none yet
  const [history, setHistory] = useState(() => (isReal ? undefined : buildTimeline(lead)));
  useEffect(() => {
    if (!isReal) { setHistory(buildTimeline(lead)); return undefined; }
    let cancelled = false;
    setHistory(undefined);
    leadsAPI.get(lead.apiId)
      .then((res) => { if (!cancelled) setHistory(historyFromActivities((res?.data ?? res)?.activities || [])); })
      .catch(() => { if (!cancelled) setHistory(null); });
    return () => { cancelled = true; };
    // Reload when a different lead is opened, or this one changes stage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id, lead.apiId, lead.stage, isReal]);
  return history;
}

function DetailContent({ lead, onClose, onStageChange, onMarkWon, onAddNote, onUpdateValue, onDelete }) {
  const timeline = useLeadHistory(lead);
  const [stageDraft, setStageDraft] = useState(lead.stage);
  const [saving, setSaving] = useState(false);
  // The card is patched in place after Mark as Won — keep the dropdown in sync.
  useEffect(() => { setStageDraft(lead.stage); }, [lead.id, lead.stage]);

  const stageToApi = (uiStage) => {
    if (uiStage === 'QUALIFIED') return 'QUALIFYING';
    if (uiStage === 'PROPOSAL') return 'PROPOSED';
    if (uiStage === 'WON') return 'CLOSED_WON';
    if (uiStage === 'LOST') return 'CLOSED_LOST';
    return 'NEW';
  };

  const applyStage = async (next) => {
    setSaving(true);
    try {
      await onStageChange?.(lead.id, stageToApi(next));
      setStageDraft(next);
    } catch (err) {
      // Keep simple UX in this panel.
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* Header */}
      <header className="flex items-start gap-3 border-b border-slate-800/60 px-5 py-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent/30 to-accent2/30 text-sm font-semibold text-slate-200">
          {initials(lead.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-base font-semibold text-slate-100">{lead.name}</h3>
            <ScorePill score={lead.score} />
          </div>
          <div className="text-xs tabular-nums text-slate-500">{lead.phone}</div>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-surface2 hover:text-slate-200"
        >
          <IconX className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* Quick stats */}
        <section className="grid grid-cols-3 gap-2 border-b border-slate-800/60 px-5 py-4">
          <Stat label="Stage">
            <select
              value={stageDraft}
              disabled={saving}
              onChange={(e) => applyStage(e.target.value)}
              className="input-dark w-full cursor-pointer rounded-md px-1.5 py-1 text-xs text-slate-200"
            >
              {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </Stat>
          <Stat label="Value"><div className="text-sm font-semibold text-slate-100">{formatPKR(lead.value)}</div></Stat>
          <Stat label="Owner"><div className="text-sm text-slate-200">{lead.owner}</div></Stat>
        </section>

        {/* Source + notes */}
        <section className="space-y-3 border-b border-slate-800/60 px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Source:</span>
            <SourceBadge source={lead.source} />
          </div>
          <div>
            <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Notes</div>
            <p className="text-xs leading-relaxed text-slate-300">{lead.notes}</p>
          </div>
        </section>

        {/* AI Insights */}
        {(lead.intent || lead.nextAction || lead.aiScore > 0 || lead.humanFollowupRequired ||
          Object.keys(lead.qualificationData || {}).some(k => !['lastDiagnosis','lastFix','lastUrgencyTrigger','updatedAt'].includes(k) && lead.qualificationData[k])) && (
          <section className="space-y-3 border-b border-slate-800/60 px-5 py-4">
            <div className="flex items-center justify-between">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">✨ AI Insights</div>
              {lead.aiScore > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-500">Score</span>
                  <span className="text-sm font-bold tabular-nums text-slate-100">
                    {lead.aiScore}<span className="text-[10px] font-normal text-slate-500">/10</span>
                  </span>
                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${(lead.aiScore / 10) * 100}%`,
                        background: lead.aiScore >= 8 ? '#ef4444' : lead.aiScore >= 5 ? '#f59e0b' : '#7f93b5',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            {lead.humanFollowupRequired && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-300">
                <span>🔥</span>
                <span>HOT — human follow-up required, this lead is ready to close</span>
              </div>
            )}

            {lead.intent && (
              <div className="flex items-start gap-2">
                <span className="mt-0.5 w-16 shrink-0 text-[10px] uppercase tracking-wider text-slate-500">Intent</span>
                <span className="text-xs text-slate-200">{intentLabel(lead.intent)}</span>
              </div>
            )}

            {lead.nextAction && (
              <div className="flex items-start gap-2">
                <span className="mt-0.5 w-16 shrink-0 text-[10px] uppercase tracking-wider text-slate-500">Next</span>
                <span className="text-xs text-slate-200">{nextActionLabel(lead.nextAction)}</span>
              </div>
            )}

            {(() => {
              const qd = lead.qualificationData || {};
              const displayKeys = ['budget', 'buyerOption', 'investorType', 'timeline', 'objection'];
              const relevant = displayKeys.filter(k => qd[k]);
              return relevant.length > 0 ? (
                <div className="rounded-lg border border-slate-800/60 bg-surface2/30 px-3 py-2 text-xs space-y-1">
                  {relevant.map(k => (
                    <div key={k} className="flex items-start gap-2">
                      <span className="w-20 shrink-0 capitalize text-slate-500">{k}:</span>
                      <span className="text-slate-200">{String(qd[k])}</span>
                    </div>
                  ))}
                </div>
              ) : null;
            })()}
          </section>
        )}

        {/* Last 3 messages */}
        <section className="border-b border-slate-800/60 px-5 py-4">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-[10px] uppercase tracking-wider text-slate-500">{lead.apiId ? 'Summary' : 'Last 3 WhatsApp messages'}</h4>
            <a href={threadLink(lead)} className="text-[11px] text-indigo-400 transition-colors hover:underline">Open thread →</a>
          </div>
          <ul className="space-y-2">
            {lead.lastMessages.map((m, i) => (
              <li key={i} className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                m.from === 'contact' ? 'border-slate-800/60 bg-surface2/40 text-slate-200'
                : m.from === 'ai'    ? 'border-accent/20 bg-accent/5 text-indigo-400'
                                     : 'border-violet-400/20 bg-violet-500/10 text-violet-200'}`}>
                <div className="mb-0.5 flex items-center gap-1.5 text-[9px] uppercase tracking-wider">
                  <span className="font-semibold">{m.from === 'contact' ? lead.name.split(' ')[0] : m.from === 'ai' ? 'AI' : m.from === 'system' ? 'Note' : 'You'}</span>
                  <span className="text-slate-600">· {m.ts}</span>
                </div>
                <div className="leading-snug">{m.text}</div>
              </li>
            ))}
          </ul>
        </section>

        {/* Timeline */}
        <section className="px-5 py-4">
          <h4 className="mb-2 text-[10px] uppercase tracking-wider text-slate-500">Lead history</h4>
          {timeline === undefined && <p className="text-xs text-slate-500">Loading history…</p>}
          {timeline === null && <p className="text-xs text-slate-500">History could not be loaded.</p>}
          {timeline?.length === 0 && <p className="text-xs text-slate-500">No history recorded yet.</p>}
          <ol className="relative space-y-3 border-l border-slate-800/60 pl-4">
            {(timeline || []).map((t) => (
              <li key={t.id} className="relative">
                <span className={`absolute -left-[1.4rem] top-0.5 h-2 w-2 rounded-full ring-2 ring-bg ${
                  t.kind === 'ai' ? 'bg-accent' : t.kind === 'human' ? 'bg-violet-400' : 'bg-slate-500'
                }`} />
                <div className="text-xs text-slate-200">{t.label}</div>
                <div className="text-[10px] tabular-nums text-slate-600">{t.when}</div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {/* Sticky actions */}
      <footer className="grid grid-cols-2 gap-2 border-t border-slate-800/60 bg-surface/40 px-5 py-3">
        <ActionBtn label="Open WhatsApp" onClick={() => (window.location.href = threadLink(lead))} primary />
        <ActionBtn label="Mark as Won"   onClick={async () => {
          setSaving(true);
          try {
            await onMarkWon?.(lead.id);
          } catch (err) {
            alert(err.message);
          } finally {
            setSaving(false);
          }
        }} />
        <ActionBtn label="Add Note"      onClick={async () => {
          const content = window.prompt('Note for this lead:');
          if (!content?.trim()) return;
          setSaving(true);
          try {
            await onAddNote?.(lead.id, content.trim());
          } catch (err) {
            alert(err.message);
          } finally {
            setSaving(false);
          }
        }} />
        <ActionBtn label="Edit Value"    onClick={async () => {
          const value = window.prompt('Deal value (PKR):', String(lead.value || '0'));
          if (value == null) return;
          setSaving(true);
          try {
            await onUpdateValue?.(lead.id, value);
          } catch (err) {
            alert(err.message);
          } finally {
            setSaving(false);
          }
        }} />
        <ActionBtn
          label="🗑 Delete Lead"
          danger
          onClick={async () => {
            if (!window.confirm(`Permanently delete lead for ${lead.name}? This cannot be undone.`)) return;
            setSaving(true);
            try {
              await onDelete?.(lead.id);
            } catch (err) {
              alert(err.message);
            } finally {
              setSaving(false);
            }
          }}
        />
      </footer>
    </>
  );
}

function Stat({ label, children }) {
  return (
    <div>
      <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      {children}
    </div>
  );
}

function ActionBtn({ label, onClick, primary = false, danger = false }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
        primary ? 'bg-gradient-to-r from-accent to-accent2 text-white shadow-md shadow-accent/20 hover:shadow-accent/30'
        : danger ? 'border border-red-700/50 bg-red-500/10 text-red-300 hover:bg-red-500/20'
        : 'border border-slate-700/60 bg-surface2/40 text-slate-200 hover:bg-surface2/80'
      }`}
    >
      {label}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────
// New lead modal (demo: just collects name + phone + source)
// ─────────────────────────────────────────────────────────────
function NewLeadModal({ onClose, onCreated }) {
  const [name, setName]     = useState('');
  const [phone, setPhone]   = useState('+92 ');
  const [source, setSource] = useState(SOURCES[0]);
  const [score, setScore]   = useState('WARM');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const contactRes = await contactsAPI.create({
        name: name.trim(),
        phone: phone.trim(),
        tags: ['manual'],
        customFields: { source, score },
      });
      await leadsAPI.create({
        contactId: contactRes.data.id,
        stage: 'NEW',
        currency: 'PKR',
      });
      if (onCreated) await onCreated();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        className="glass-card w-full max-w-md rounded-2xl p-6"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight">New Lead</h2>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-surface2 hover:text-slate-200">
            <IconX className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-xs text-red-300">{error}</div>}
          <Field label="Name">
            <input required autoFocus value={name} onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Asma Khan" className="input-dark w-full rounded-lg px-3 py-2 text-sm" />
          </Field>
          <Field label="Phone">
            <input required value={phone} onChange={(e) => setPhone(e.target.value)}
              placeholder="+92 333 1234567" className="input-dark w-full rounded-lg px-3 py-2 text-sm tabular-nums" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Source">
              <select value={source} onChange={(e) => setSource(e.target.value)} className="input-dark w-full rounded-lg px-3 py-2 text-sm">
                {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Score">
              <select value={score} onChange={(e) => setScore(e.target.value)} className="input-dark w-full rounded-lg px-3 py-2 text-sm">
                <option value="HOT">HOT</option>
                <option value="WARM">WARM</option>
                <option value="COLD">COLD</option>
              </select>
            </Field>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-700/60 bg-transparent px-3 py-2 text-xs text-slate-300 hover:bg-surface2/60">
            Cancel
          </button>
          <button disabled={saving} type="submit" className="rounded-lg bg-gradient-to-r from-accent to-accent2 px-3.5 py-2 text-xs font-medium text-white shadow-md shadow-accent/20 disabled:cursor-not-allowed disabled:opacity-60">
            {saving ? 'Creating...' : 'Create lead'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      {children}
    </label>
  );
}

// ─────────────────────────────────────────────────────────────
// Pills + helpers
// ─────────────────────────────────────────────────────────────
function StagePill({ stage }) {
  const s = STAGES.find((x) => x.key === stage) || STAGES[0];
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/60 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-200">
      <span className="h-1 w-1 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

function ScorePill({ score }) {
  if (!score || !SCORE_STYLES[score]) return null;
  const s = SCORE_STYLES[score];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${s.pill}`}>
      <span className={`h-1 w-1 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

function SourceBadge({ source }) {
  const cls = SOURCE_COLOR[source] || 'bg-slate-500/10 text-slate-300 border-slate-500/30';
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider ${cls}`}>
      {source}
    </span>
  );
}

// Deep link to the lead's latest thread (Conversations resolves ?leadId=).
function threadLink(lead) {
  return lead?.apiId ? `/conversations?leadId=${lead.apiId}` : '/conversations';
}

// Merge a lead returned by a mutation (PATCH /leads/:id/stage etc., no
// contact include) into the card already on the board.
function patchUiLead(ui, apiLead) {
  const stageMap = { NEW: 'NEW', QUALIFYING: 'QUALIFIED', DIAGNOSED: 'PROPOSAL', PROPOSED: 'PROPOSAL', CLOSED_WON: 'WON', CLOSED_LOST: 'LOST' };
  const scoreMap = { HOT: 'HOT', WARM: 'WARM', COLD: 'COLD' };
  return {
    ...ui,
    stage: stageMap[apiLead.stage] || ui.stage,
    score: scoreMap[apiLead.scoreLabel] || ui.score,
    value: apiLead.dealValue != null ? Number(apiLead.dealValue) : ui.value,
    intent: apiLead.intent ?? ui.intent,
    nextAction: apiLead.nextAction ?? ui.nextAction,
    humanFollowupRequired: apiLead.humanFollowupRequired ?? ui.humanFollowupRequired,
    leadTemperature: apiLead.leadTemperature ?? ui.leadTemperature,
    aiScore: apiLead.aiScore != null ? (apiLead.aiScore ? Math.round(apiLead.aiScore / 10) : null) : ui.aiScore,
    notes: apiLead.problemSummary || ui.notes,
  };
}

function mapApiLeadToUi(lead) {
  const stageMap = {
    NEW: 'NEW',
    QUALIFYING: 'QUALIFIED',
    DIAGNOSED: 'PROPOSAL',
    PROPOSED: 'PROPOSAL',
    CLOSED_WON: 'WON',
    CLOSED_LOST: 'LOST',
  };
  const scoreMap = { HOT: 'HOT', WARM: 'WARM', COLD: 'COLD' };

  const createdAt = lead.createdAt ? new Date(lead.createdAt) : new Date();
  const cf      = lead.contact?.customFields;
  const tags    = Array.isArray(lead.contact?.tags) ? lead.contact.tags : [];
  const isOrganic = tags.includes('organic')
    || (lead.sourceUtm && typeof lead.sourceUtm === 'object' && lead.sourceUtm.source === 'organic_signup');

  const utmSource = lead.sourceUtm && typeof lead.sourceUtm === 'object' ? lead.sourceUtm.source : null;
  const isWhatsApp = utmSource === 'whatsapp' && !lead.metaCampaignId;  // organic WA (not Meta ad)
  const rawSource =
    cf && typeof cf === 'object' && !Array.isArray(cf) ? cf.source : undefined;
  const source = isOrganic    ? 'Organic'
               : isWhatsApp   ? 'WhatsApp'
               : rawSource === 'DSP_CRM' ? 'DSP CRM'
               : utmSource === 'meta_ad' ? 'WhatsApp Ads'
               : rawSource    ? String(rawSource) : 'Other';

  const notes = lead.problemSummary
    || (isOrganic     ? `Organic signup — ${lead.contact?.email || ''}`.trim()
    : rawSource === 'DSP_CRM' ? 'Imported from DSP CRM'
    : `Lead (${source})`);

  return {
    id: `db-${lead.id}`,
    apiId: lead.id,
    name: displayName(lead.contact?.name, lead.contact?.phone),
    phone: lead.contact?.phone || '-',
    email: lead.contact?.email || '',
    stage: stageMap[lead.stage] || 'NEW',
    score: scoreMap[lead.scoreLabel] || 'COLD',
    source,
    tags,
    lastActivity: timeAgo(createdAt),
    // The sortable value behind the "32d ago" label.
    createdAtMs: createdAt.getTime(),
    value: Number(lead.dealValue || 0),
    owner: lead.agent?.fullName || 'Unassigned',
    notes,
    // ── AI insight fields from dual-agent pipeline ──────────────
    intent:                lead.intent                || null,
    nextAction:            lead.nextAction            || null,
    humanFollowupRequired: !!lead.humanFollowupRequired,
    leadTemperature:       lead.leadTemperature       || lead.scoreLabel || null,
    // aiScore stored as 0-100 in DB (score × 10); display as 1-10
    aiScore:               lead.aiScore ? Math.round(lead.aiScore / 10) : null,
    qualificationData:     lead.qualificationData     || {},
    lastMessages: [
      { from: 'system', text: notes, ts: createdAt.toLocaleString() },
    ],
  };
}

function timeAgo(date) {
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

function formatPKR(n) {
  if (!n) return 'PKR 0';
  if (n >= 10000000) return `PKR ${(n/10000000).toFixed(n % 10000000 === 0 ? 0 : 2)}cr`;
  if (n >= 100000)   return `PKR ${(n/100000).toFixed(n % 100000 === 0 ? 0 : 1)}L`;
  return `PKR ${n.toLocaleString()}`;
}

function initials(name = '') {
  return name.split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
}

// AI label helpers
function intentLabel(intent) {
  const map = {
    high:           '🟢 High intent — ready to invest',
    medium:         '🟡 Medium intent — evaluating options',
    low:            '🔴 Low intent — just browsing',
    high_intent:    '🟢 High intent',
    medium_intent:  '🟡 Medium intent',
    low_intent:     '🔴 Low intent',
  };
  return map[intent] || intent;
}

function nextActionLabel(action) {
  const map = {
    continue_qualifying: 'Continue qualifying — gather more info',
    send_proposal:       'Send proposal / booking details',
    follow_up:           'Follow up — lead went quiet',
    close_deal:          'Close the deal — lead is ready',
    handoff_human:       'Escalate to human agent',
    nurture:             'Nurture — not ready yet',
  };
  return map[action] || action;
}

// Inline icons
function svgProps(p) { return { fill:'none', stroke:'currentColor', strokeWidth:1.75, strokeLinecap:'round', strokeLinejoin:'round', viewBox:'0 0 24 24', ...p }; }
function IconSearch(p){ return <svg {...svgProps(p)}><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>; }
function IconX(p)     { return <svg {...svgProps(p)}><path d="M18 6 6 18M6 6l12 12"/></svg>; }
