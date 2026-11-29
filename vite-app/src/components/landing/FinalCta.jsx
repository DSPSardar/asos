// src/components/landing/FinalCta.jsx — closing ask. Repeats the hero's
// prompt so a convinced reader does not have to scroll back up.
import React from 'react';
import AgentPrompt from './AgentPrompt';

export default function FinalCta() {
  return (
    <section aria-labelledby="cta-heading" className="lp-band-gradient relative overflow-hidden border-t border-white/[0.12]">
      <div className="relative mx-auto max-w-3xl px-5 py-20 text-center sm:px-6 md:py-28">
        <h2 id="cta-heading" className="lp-h2 mb-4 md:text-6xl">
          Your next customer is <span className="lp-serif lp-accent-text">already typing</span>
        </h2>
        <p className="mx-auto mb-9 max-w-xl text-lg leading-relaxed text-dsp-soft">
          Build the agent now, try it in the sandbox, and decide later whether it goes live.
        </p>
        <AgentPrompt id="final" align="center" />
      </div>
    </section>
  );
}
