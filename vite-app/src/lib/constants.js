// src/lib/constants.js
//
// AI Agent Mastery enrolment fee — the only product since the 7-day bootcamp
// was sunset (2026-08). Mirrors backend/src/config/constants.js (the backend
// rejects a Won at any other amount) — keep the two in sync when the price
// changes.
export const ENROLMENT_FEE_PKR = 30000;

// The DSP workspace. Its sidebar has a section (Students, DSP Reports) built
// around the DSP course programme, which means nothing to any other business.
// Same id as PROTECTED_TENANT_IDS in the backend's agentBuilder.flag.js.
export const DSP_TENANT_ID = '87bfa1b0-1774-4278-b630-d30836cf4183';
export const isDspWorkspace = (tenant) =>
  typeof tenant?.id === 'string' && tenant.id.trim().toLowerCase() === DSP_TENANT_ID;
