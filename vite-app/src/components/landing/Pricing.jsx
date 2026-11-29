// src/components/landing/Pricing.jsx — the plans.
//
// Shows the three plans an account can actually be on, with the limits the
// backend enforces (src/lib/plans.js). No prices: paid plans are arranged
// with the team and paid by bank transfer. Do not add a number, a "most
// popular" badge or a discount here unless it is real (see CLAUDE.md).
import React from 'react';
import CtaButton from './CtaButton';
import Eyebrow from './Eyebrow';
import { SALES_EMAIL, SIGNUP_HREF } from './links';
import { PLANS, planFeatureLines } from '@lib/plans';

const contactHref = (plan) =>
  `mailto:${SALES_EMAIL}?subject=${encodeURIComponent(`ASOS ${plan.name} plan pricing`)}`;

export default function Pricing() {
  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="border-y border-white/[0.12] bg-dsp-ink">
      <div className="lp-section">
        <div className="mb-12 text-center">
          <Eyebrow className="mb-4">Plans</Eyebrow>
          <h2 id="pricing-heading" className="lp-h2 mb-4">
            Start free. <span className="lp-serif lp-accent-text">Grow when you need to.</span>
          </h2>
          <p className="mx-auto max-w-2xl text-dsp-soft">
            Every plan includes the Agent Builder, the sandbox, test sheets and the pipeline. Plans differ only in how
            much you can use.
          </p>
        </div>

        <div className="mx-auto grid max-w-5xl grid-cols-1 items-stretch gap-4 md:grid-cols-3">
          {PLANS.map((plan) => (
            <article key={plan.key} className="lp-card flex flex-col rounded-2xl p-6">
              <h3 className="text-lg font-bold text-white">{plan.name}</h3>
              <p className="mt-3 font-serif text-4xl text-white">{plan.paid ? 'Contact us' : 'Free'}</p>
              <p className="mt-1 h-5 text-sm text-dsp-muted">{plan.paid ? 'Paid by bank transfer, in PKR' : 'No credit card'}</p>
              <p className="mt-4 text-sm leading-relaxed text-dsp-soft">{plan.blurb}</p>

              <ul className="mt-5 flex-1 space-y-2.5">
                {planFeatureLines(plan).map((line) => (
                  <li key={line} className="flex items-start gap-2 text-sm text-dsp-soft">
                    <span aria-hidden="true" className="mt-0.5 text-dsp-live">✓</span>
                    {line}
                  </li>
                ))}
              </ul>

              {plan.paid ? (
                <CtaButton href={contactHref(plan)} variant="secondary" track={`pricing_${plan.key.toLowerCase()}`} className="mt-7 w-full">
                  Ask for {plan.name} pricing
                </CtaButton>
              ) : (
                <CtaButton href={SIGNUP_HREF} track="pricing_free" className="mt-7 w-full">Build my agent</CtaButton>
              )}
            </article>
          ))}
        </div>

        <p className="mx-auto mt-8 max-w-2xl text-center text-sm text-dsp-muted">
          AI tokens measure how much the agent reads and writes. When a plan’s monthly tokens run out, conversations
          are handed to your team instead of being answered automatically, until the next month or an upgrade.
        </p>
      </div>
    </section>
  );
}
