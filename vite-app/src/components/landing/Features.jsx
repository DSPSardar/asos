// src/components/landing/Features.jsx — three-column capability breakdown.
import React from 'react';
import Eyebrow from './Eyebrow';

const FEATURES = [
  {
    icon: '◎',
    title: 'Two agents on every message',
    body: 'One reads the conversation and scores how ready the customer is. The other writes the reply from the facts you configured. The score and a one-line summary of what the customer wants show up on the lead.',
  },
  {
    icon: '◈',
    title: 'A pipeline that fills itself',
    body: 'Every enquiry becomes a lead with a stage, a score and an activity trail. Every record is scoped to your workspace, so agencies can run many clients side by side.',
  },
  {
    icon: '⬗',
    title: 'Meta Ads attribution',
    body: 'Server-side Conversions API events fire as leads progress, so your ad reporting reflects what happened after the click instead of whatever survived the browser.',
  },
];

export default function Features() {
  return (
    <section id="features" aria-labelledby="features-heading">
      <div className="lp-section">
        <div className="text-center mb-14">
          <Eyebrow className="mb-3">Built for selling</Eyebrow>
          <h2 id="features-heading" className="lp-h2">
            More than a chatbot: <span className="lp-serif lp-accent-text">a sales system</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {FEATURES.map((feature) => (
            <article key={feature.title} className="lp-card rounded-2xl p-7">
              <span
                aria-hidden="true"
                className="w-11 h-11 rounded-xl flex items-center justify-center text-xl mb-5"
                style={{ background: 'rgba(229,164,136,0.14)', color: '#e5a488' }}
              >
                {feature.icon}
              </span>
              <h3 className="text-lg font-semibold text-white mb-3">{feature.title}</h3>
              <p className="text-sm text-dsp-muted leading-relaxed">{feature.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
