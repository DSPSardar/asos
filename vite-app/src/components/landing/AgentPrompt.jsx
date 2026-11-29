// src/components/landing/AgentPrompt.jsx — "say what you want" entry form.
//
// Used in the hero and again at the bottom of the page. The answer is kept
// in this browser only (lib/agentIntent.js) and picked up inside the Agent
// Builder after sign-in.
//
// No router hooks and no state: the hero is prerendered without a Router,
// and a plain GET form works before the page's JavaScript has loaded.
import React from 'react';
import { SIGNUP_HREF } from './links';
import { MAX_DESCRIPTION, TEMPLATE_CHOICES, saveAgentIntent } from '@lib/agentIntent';
import { trackCtaClicked } from '@lib/analytics';

export default function AgentPrompt({ id = 'hero', align = 'left' }) {
  const inputId = `${id}-agent`;
  const centered = align === 'center';

  const onSubmit = (e) => {
    const description = e.currentTarget.querySelector(`#${inputId}`)?.value || '';
    saveAgentIntent({ description });
    trackCtaClicked(`${id}_prompt`);
    // No preventDefault: the form's own GET takes the visitor to sign-up.
  };

  return (
    <div className={centered ? 'mx-auto max-w-2xl text-center' : 'max-w-xl'}>
      {/* GET /auth?tab=register. The text field has no name attribute on
          purpose: what the visitor typed stays in this browser's storage and
          never goes into the URL, server logs or analytics. */}
      <form action="/auth" method="get" onSubmit={onSubmit}>
        <input type="hidden" name="tab" value="register" />
        <label htmlFor={inputId} className="mb-2 block text-sm font-semibold text-dsp-soft">
          What should your agent do?
        </label>
        <div className="flex flex-col gap-2 rounded-xl border border-white/20 bg-white/[0.06] p-2 focus-within:border-dsp-tint sm:flex-row sm:items-center">
          <input
            id={inputId}
            type="text"
            maxLength={MAX_DESCRIPTION}
            autoComplete="off"
            placeholder="e.g. Take cake orders for my bakery"
            className="w-full min-w-0 flex-1 rounded-lg bg-transparent px-3 py-3 text-base text-white placeholder:text-dsp-muted focus:outline-none"
          />
          <button type="submit" className="lp-btn lp-btn-primary lp-btn-caps shrink-0 px-5 text-[0.92rem]">
            Build my agent <span aria-hidden="true">→</span>
          </button>
        </div>
      </form>

      <div className={`mt-4 flex flex-wrap items-center gap-2 ${centered ? 'justify-center' : ''}`}>
        <span className="text-sm text-dsp-muted">Or start from:</span>
        {TEMPLATE_CHOICES.map((t) => (
          <a
            key={t.key}
            href={SIGNUP_HREF}
            title={t.hint}
            onClick={() => { saveAgentIntent({ templateKey: t.key }); trackCtaClicked(`${id}_template_${t.key}`); }}
            className="rounded-full border border-white/25 px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:border-white hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-tint"
          >
            {t.label}
          </a>
        ))}
      </div>

      <p className="mt-4 text-sm text-dsp-muted">
        14-day free trial · No credit card · New accounts are reviewed before first sign-in
      </p>
    </div>
  );
}
