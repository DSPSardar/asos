// src/stores/agentBuilder.store.js — is the Agent Builder on for this tenant?
//
// The API answers 404 on every /agents route unless the tenant has the
// feature enabled, so one probe of /agents/access decides whether the
// sidebar item and pages exist at all. Anything other than an explicit
// { enabled: true } counts as off. Not persisted: it is re-checked on each
// page load, so turning the feature off takes effect on the next visit.
import { create } from 'zustand';
import { agentBuilderAPI } from '@lib/api';
import { useAuthStore } from '@stores/auth.store';

const initial = { status: 'unknown', canEdit: false, canPublish: false, checkedFor: null };

export const useAgentBuilderStore = create((set, get) => ({
  ...initial,
  inFlight: null,

  load: () => {
    const token = useAuthStore.getState().token;
    if (!token) { set({ ...initial }); return Promise.resolve(); }
    if (get().checkedFor === token) return Promise.resolve();
    if (get().inFlight) return get().inFlight;

    const inFlight = agentBuilderAPI.access()
      .then((res) => {
        const data = res?.data ?? res;
        const on = data?.enabled === true;
        set({ status: on ? 'on' : 'off', canEdit: on && data.canEdit === true, canPublish: on && data.canPublish === true });
      })
      .catch(() => set({ status: 'off', canEdit: false, canPublish: false }))
      .finally(() => set({ checkedFor: token, inFlight: null }));
    set({ inFlight });
    return inFlight;
  },

  reset: () => set({ ...initial, inFlight: null }),
}));
