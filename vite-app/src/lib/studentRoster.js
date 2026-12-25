// src/lib/studentRoster.js — naming, ordering and search for the Students page.

// The name typed on the course enrolment form (stored by the backend's
// mastery webhook), else the contact name — usually a WhatsApp profile name,
// which can be a shop name the owner does not recognise.
export const enrolmentName = (s) => (s?.contact?.customFields?.enrolmentName || '').trim();
export const studentName = (s) => enrolmentName(s) || (s?.contact?.name || '').trim() || 'Unknown';

// The WhatsApp name, only when it adds something to the name already shown.
export const whatsappName = (s) => {
  const wa = (s?.contact?.name || '').trim();
  return wa && wa.toLowerCase() !== studentName(s).toLowerCase() ? wa : '';
};

// Newest enrolment first. The API orders by when the person first became a
// lead, which buried a student who enquired months ago but paid today.
const enrolledTime = (s) => {
  const t = s?.closedAt ? new Date(s.closedAt).getTime() : NaN;
  return Number.isNaN(t) ? -Infinity : t;
};
export const byNewestEnrolment = (a, b) => {
  const x = enrolledTime(a);
  const y = enrolledTime(b);
  return x === y ? 0 : y - x;
};

// Matches either name, email, city, or phone. Phones are compared on digits
// without the leading zeros, so 0333 3222301, +92 333 3222301 and
// 0092 333 3222301 all find 923333222301.
export const matchesStudent = (s, query) => {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  const c = s?.contact || {};
  if ([enrolmentName(s), c.name, c.email, c.city].some((v) => (v || '').toLowerCase().includes(q))) return true;
  if (!/^[\d\s()+.-]+$/.test(q)) return false;
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  return digits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(digits);
};
