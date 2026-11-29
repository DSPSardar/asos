// src/components/landing/Pricing.jsx — four-tier pricing with a billing toggle.
//
// Prices mirror src/pages/Billing.jsx (PLANS, line 9), which is the
// in-app source of truth. If you change a number here, change it there
// too — a landing page that contradicts the billing screen loses trust
// at exactly the wrong moment.
import React, { useState } from 'react';
import CtaButton from './CtaButton';
import Eyebrow from './Eyebrow';
import { SIGNUP_HREF } from './links';

const PLANS = [
  {
    name: 'Starter',
    monthly: 29,
    yearlyPerMonth: 23,
    yearlyTotal: 276,
    blurb: 'For solo founders starting with WhatsApp sales automation.',
    features: ['500 contacts', '2,000 AI messages/mo', '1 WhatsApp number', 'Basic analytics', 'Email support'],
    featured: false,
  },
  {
    name: 'Growth',
    monthly: 79,
    yearlyPerMonth: 63,
    yearlyTotal: 756,
    blurb: 'For small teams running active Meta Ad campaigns.',
    features: ['2,500 contacts', '10,000 AI messages/mo', '2 WhatsApp numbers', 'Full analytics', 'Chat support'],
    featured: false,
  },
  {
    name: 'Pro',
    monthly: 149,
    yearlyPerMonth: 119,
    yearlyTotal: 1428,
    blurb: 'For sales teams scaling WhatsApp and Meta into a revenue engine.',
    features: ['10,000 contacts', '50,000 AI messages/mo', '5 WhatsApp numbers', 'Meta CAPI attribution', 'Priority support'],
    featured: true,
  },
  {
    name: 'Agency',
    monthly: 349,
    yearlyPerMonth: 279,
    yearlyTotal: 3348,
    blurb: 'For agencies reselling AI sales automation under their own brand.',
    features: ['Unlimited contacts', '250,000 AI messages/mo', '25 WhatsApp numbers', 'White-label workspaces', 'Dedicated support'],
    featured: false,
  },
];

export default function Pricing() {
  const [cycle, setCycle] = useState('monthly');
  const yearly = cycle === 'yearly';

  return (
    <section id="pricing" aria-labelledby="pricing-heading" className="border-y border-white/[0.12] bg-dsp-ink">
      <div className="lp-section">
        <div className="text-center mb-10">
          <Eyebrow className="mb-4">Pricing</Eyebrow>
          <h2 id="pricing-heading" className="lp-h2 mb-4">
            Plans that pay for <span className="lp-serif lp-accent-text">themselves</span>
          </h2>
          <p className="text-dsp-soft">
            Every plan starts with a 14-day free trial. No credit card required.
          </p>
        </div>

        {/* Billing cycle toggle */}
        <div
          className="flex justify-center mb-12"
          role="group"
          aria-label="Billing cycle"
        >
          <div className="inline-flex p-1 rounded-xl border border-white/[0.12]" style={{ background: 'rgba(22,27,36,0.6)' }}>
            {[
              ['monthly', 'Monthly'],
              ['yearly', 'Yearly'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={cycle === value}
                onClick={() => setCycle(value)}
                className={`px-5 py-2 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-tint ${
                  cycle === value ? 'text-white' : 'text-dsp-muted hover:text-dsp-soft'
                }`}
                style={cycle === value ? { background: 'rgba(229,164,136,0.16)' } : undefined}
              >
                {label}
                {/* Explicit space: JSX drops whitespace between two expression
                    children, so without it the accessible name of this button
                    reads "Yearlysave 20%". */}
                {value === 'yearly' && (
                  <>
                    {' '}
                    <span className="ml-2 text-[10px] font-mono text-dsp-live">save 20%</span>
                  </>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          {PLANS.map((plan) => (
            <article
              key={plan.name}
              className={`lp-card rounded-2xl p-6 flex flex-col ${
                plan.featured ? 'border-white/[0.12] lg:-mt-3 lg:pb-9' : ''
              }`}
              style={plan.featured ? { borderColor: 'rgba(229,164,136,0.4)' } : undefined}
            >
              {plan.featured && (
                <span className="self-start mb-3 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider text-white bg-dsp-accent">
                  Recommended
                </span>
              )}

              <h3 className="text-lg font-semibold text-white">{plan.name}</h3>

              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-bold font-mono text-white">
                  ${yearly ? plan.yearlyPerMonth : plan.monthly}
                </span>
                <span className="text-sm text-dsp-muted">/month</span>
              </div>
              <p className="mt-1 text-xs text-dsp-muted font-mono h-4">
                {yearly ? `billed annually — $${plan.yearlyTotal.toLocaleString()}/yr` : ''}
              </p>

              <p className="mt-4 text-sm text-dsp-muted leading-relaxed">{plan.blurb}</p>

              <ul className="mt-5 space-y-2.5 flex-1">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2 text-sm text-dsp-soft">
                    <span aria-hidden="true" className="text-dsp-tint mt-0.5">✓</span>
                    {feature}
                  </li>
                ))}
              </ul>

              <CtaButton
                href={SIGNUP_HREF}
                variant={plan.featured ? 'primary' : 'secondary'}
                track={`pricing_${plan.name.toLowerCase()}`}
                className="mt-7 block w-full"
              >
                Start free trial
              </CtaButton>
            </article>
          ))}
        </div>

        <p className="mt-8 text-center text-sm text-dsp-muted">
          All plans include the full dual-agent engine. Upgrade, downgrade or cancel at any time.
        </p>
      </div>
    </section>
  );
}
