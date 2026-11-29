// src/components/landing/HowItWorks.jsx — the three steps from sign-up to a
// live agent. Each step names what the visitor does, not what the system is.
import React from 'react';
import CtaButton from './CtaButton';
import Eyebrow from './Eyebrow';
import { SIGNUP_HREF } from './links';

const STEPS = [
  {
    n: '1',
    title: 'Describe it',
    body: 'Choose a ready-made agent and fill in seven short parts: its role, goal, tone, steps and rules. Then paste in your product context — what you sell, prices, opening hours, policies.',
    detail: 'No prompt to write. The parts are compiled for you.',
  },
  {
    n: '2',
    title: 'Try it and test it',
    body: 'Chat with it as a customer would. After each reply you see whether it would hand over to a person and how it scored the conversation. Then run the test sheet that comes with every agent.',
    detail: 'The sandbox sends nothing on WhatsApp and creates no leads.',
  },
  {
    n: '3',
    title: 'Publish to your number',
    body: 'Connect your own WhatsApp Business number and publish. From the next message on, the agent answers your customers, and conversations that need a person appear in your inbox.',
    detail: 'Pause it or roll back to an earlier version at any time.',
  },
];

export default function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-heading">
      <div className="lp-section">
        <div className="mb-12 max-w-2xl">
          <Eyebrow className="mb-3">How it works</Eyebrow>
          <h2 id="how-heading" className="lp-h2">
            From idea to a live agent in <span className="lp-serif lp-accent-text">three steps</span>
          </h2>
        </div>

        <ol className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.n} className="lp-card flex flex-col rounded-2xl p-6">
              <span aria-hidden="true" className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg bg-dsp-tint/15 font-mono text-sm font-bold text-dsp-tint">{step.n}</span>
              <h3 className="mb-2 text-lg font-bold text-white"><span className="sr-only">Step {step.n}: </span>{step.title}</h3>
              <p className="flex-1 text-sm leading-relaxed text-dsp-soft">{step.body}</p>
              <p className="mt-4 border-t border-white/[0.12] pt-3 text-xs text-dsp-muted">{step.detail}</p>
            </li>
          ))}
        </ol>

        <div className="mt-8">
          <CtaButton href={SIGNUP_HREF} track="how_it_works">Start with step 1 →</CtaButton>
        </div>
      </div>
    </section>
  );
}
