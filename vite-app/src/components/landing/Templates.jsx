// src/components/landing/Templates.jsx — the four ready-made agents.
//
// These are the real starter templates in the Agent Builder. Each card is a
// way in: clicking it remembers the choice and goes to sign-up.
import React from 'react';
import Eyebrow from './Eyebrow';
import { SIGNUP_HREF } from './links';
import { saveAgentIntent } from '@lib/agentIntent';
import { trackCtaClicked } from '@lib/analytics';

const AGENTS = [
  {
    key: 'sales',
    name: 'Sales',
    forWho: 'For businesses that get enquiries from ads or referrals.',
    does: ['Asks what the customer is looking for', 'Recommends the option that fits, from your product context', 'Moves ready buyers to the next step'],
  },
  {
    key: 'support',
    name: 'Support',
    forWho: 'For businesses with existing customers who need help.',
    does: ['Acknowledges the problem first', 'Gives the fix from your product context as simple steps', 'Passes what it cannot solve to your team'],
  },
  {
    key: 'booking',
    name: 'Booking',
    forWho: 'For clinics, salons, restaurants and anyone who takes appointments.',
    does: ['Collects what, when and for whom', 'Reads the request back to confirm it', 'Leaves confirming the slot to your team'],
  },
  {
    key: 'order-taking',
    name: 'Order-taking',
    forWho: 'For shops, bakeries and kitchens that take orders by message.',
    does: ['Takes items, quantities and options', 'Asks delivery or pickup and collects details', 'Reads the whole order back before your team confirms'],
  },
];

export default function Templates() {
  return (
    <section id="agents" aria-labelledby="agents-heading" className="border-y border-white/[0.08] bg-dsp-ink1/60">
      <div className="lp-section">
        <div className="mb-12 max-w-2xl">
          <Eyebrow className="mb-3">Ready-made agents</Eyebrow>
          <h2 id="agents-heading" className="lp-h2">
            Start from one that already <span className="lp-serif lp-accent-text">knows the job</span>
          </h2>
          <p className="mt-4 text-dsp-soft">
            Each comes with its steps, its rules and ten test questions. You add your business; you can change everything else.
          </p>
        </div>

        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {AGENTS.map((agent) => (
            <li key={agent.key} className="flex">
              <a
                href={SIGNUP_HREF}
                onClick={() => { saveAgentIntent({ templateKey: agent.key }); trackCtaClicked(`agents_${agent.key}`); }}
                className="lp-card lp-card-hover group flex w-full flex-col rounded-2xl p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-gold"
              >
                <h3 className="text-lg font-bold text-white">{agent.name}</h3>
                <p className="mt-1 text-sm text-dsp-muted">{agent.forWho}</p>
                <ul className="mt-4 flex-1 space-y-2">
                  {agent.does.map((line) => (
                    <li key={line} className="flex gap-2 text-sm text-dsp-soft">
                      <span aria-hidden="true" className="text-dsp-mint">✓</span>{line}
                    </li>
                  ))}
                </ul>
                <span className="mt-5 text-sm font-bold text-dsp-gold">
                  Start with {agent.name} <span aria-hidden="true" className="inline-block transition-transform group-hover:translate-x-1">→</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
