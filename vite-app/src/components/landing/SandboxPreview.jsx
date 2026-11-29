// src/components/landing/SandboxPreview.jsx — a drawn example of the
// sandbox, shown beside the hero.
//
// It is an illustration, labelled as one: the business, prices and replies
// are made up for the example. It mirrors what the real sandbox shows after
// each reply (handoff, score, signal) and the test result line.
//
// Styled after the chat panel on the DSP home page: ink panel, customer
// messages on the left, agent replies on the right in navy, mono system rows.
import React from 'react';

const Customer = ({ children }) => (
  <p className="max-w-[84%] self-start rounded-xl rounded-bl-[4px] border border-white/[0.12] bg-white/[0.07] px-3.5 py-2.5 leading-snug text-dsp-text">{children}</p>
);
const Agent = ({ children }) => (
  <p className="max-w-[84%] self-end rounded-xl rounded-br-[4px] bg-dsp-navy px-3.5 py-2.5 leading-snug text-dsp-text">{children}</p>
);
const Sys = ({ children }) => <p className="lp-sys self-stretch">→ {children}</p>;

export default function SandboxPreview() {
  return (
    <figure className="mx-auto w-full max-w-md lg:max-w-none" aria-label="Example of testing an agent in the sandbox">
      <div className="lp-card overflow-hidden rounded-2xl text-[0.9rem]" style={{ boxShadow: '0 40px 80px -40px rgba(0,0,0,0.7)' }}>
        <div className="flex items-center gap-3 border-b border-white/[0.12] px-4 py-3.5">
          <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-dsp-navy font-bold text-dsp-tint">O</span>
          <div className="min-w-0">
            <div className="font-semibold text-white">Order-taking agent</div>
            <div className="font-mono text-[0.68rem] uppercase tracking-[0.08em] text-dsp-muted">Sandbox · version 2</div>
          </div>
          <span className="ml-auto inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/[0.12] px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.06em] text-[#b8c0cf]">
            <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-dsp-live" style={{ boxShadow: '0 0 0 3px rgba(61,190,139,0.18)' }} />
            Not sent on WhatsApp
          </span>
        </div>

        <div className="flex flex-col gap-2.5 px-4 py-4">
          <Customer>Hi, do you have chocolate cake for Saturday?</Customer>
          <Agent>Yes! A 1&nbsp;kg chocolate cake is 2,500. Would you like delivery or pickup on Saturday?</Agent>
          <Sys>No handoff · score 7/10 · signal: pricing</Sys>
          <Customer>Can I talk to someone about a custom design?</Customer>
          <Agent>Thank you. I am passing this to a member of our team, who will reply to you here shortly.</Agent>
          <Sys>Handed to a person · conversation appears in your inbox</Sys>
        </div>

        <div className="flex items-center gap-3 border-t border-white/[0.12] px-4 py-3">
          <span className="font-mono text-[0.72rem] text-dsp-live">Tests: 10 of 10 passed</span>
          <span className="ml-auto rounded-lg bg-dsp-accent px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.04em] text-white">Publish</span>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-dsp-muted">Illustration with an example bakery. Your agent uses your own prices and rules.</figcaption>
    </figure>
  );
}
