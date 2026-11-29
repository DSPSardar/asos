// src/components/landing/SandboxPreview.jsx — a drawn example of the
// sandbox, shown beside the hero.
//
// It is an illustration, labelled as one: the business, prices and replies
// are made up for the example. It mirrors what the real sandbox shows after
// each reply (handoff, score, signal) and the test result line.
import React from 'react';

const Chip = ({ children, tone = 'muted' }) => (
  <span className={`rounded-full border px-2 py-0.5 text-[11px] ${
    tone === 'good' ? 'border-dsp-mint/40 text-dsp-mint' : tone === 'warn' ? 'border-dsp-gold/50 text-dsp-gold' : 'border-white/15 text-dsp-muted'
  }`}>{children}</span>
);

export default function SandboxPreview() {
  return (
    <figure className="mx-auto w-full max-w-md lg:max-w-none" aria-label="Example of testing an agent in the sandbox">
      <div className="lp-card rounded-2xl shadow-2xl shadow-black/40">
        <div className="flex items-center gap-2 border-b border-white/[0.08] px-4 py-3">
          <span className="text-sm font-semibold text-white">Sandbox</span>
          <span className="rounded-md border border-white/15 px-2 py-0.5 text-[11px] text-dsp-muted">Order-taking agent · v2</span>
          <span className="ml-auto text-[11px] text-dsp-muted">Nothing is sent on WhatsApp</span>
        </div>

        <div className="space-y-3 px-4 py-4 text-sm">
          <p className="ml-10 rounded-lg bg-dsp-navy px-3 py-2 text-dsp-text">Hi, do you have chocolate cake for Saturday?</p>
          <div className="mr-10 space-y-1.5">
            <p className="rounded-lg bg-dsp-panel2 px-3 py-2 text-dsp-text">
              Yes! A 1&nbsp;kg chocolate cake is 2,500. Would you like delivery or pickup on Saturday?
            </p>
            <div className="flex flex-wrap gap-1.5"><Chip>No handoff</Chip><Chip>Score 7/10</Chip><Chip>Signal: pricing</Chip></div>
          </div>

          <p className="ml-10 rounded-lg bg-dsp-navy px-3 py-2 text-dsp-text">Can I talk to someone about a custom design?</p>
          <div className="mr-10 space-y-1.5">
            <p className="rounded-lg border border-dashed border-white/20 px-3 py-2 text-dsp-soft">
              Thank you. I am passing this to a member of our team, who will reply to you here shortly.
            </p>
            <div className="flex flex-wrap gap-1.5"><Chip tone="warn">Handoff to a person</Chip></div>
          </div>
        </div>

        <div className="flex items-center gap-3 border-t border-white/[0.08] px-4 py-3">
          <Chip tone="good">Tests: 10 of 10 passed</Chip>
          <span className="ml-auto rounded-lg bg-dsp-gold px-3 py-1.5 text-xs font-bold text-dsp-ink">Publish</span>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-dsp-muted">Illustration with an example bakery. Your agent uses your own prices and rules.</figcaption>
    </figure>
  );
}
