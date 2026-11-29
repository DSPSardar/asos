// src/components/landing/StatsBar.jsx — what you can rely on, at a glance.
//
// These are statements about how the product works, not measured customer
// outcomes. Do not put a performance number here unless it comes from a
// real production query with a stated sample and period (earlier figures on
// this page were demo fixtures and were removed for that reason).
import React from 'react';

const FACTS = [
  { title: 'Answers day and night', body: 'Replies on your own WhatsApp Business number, including when you are closed.' },
  { title: 'Tested before it goes live', body: 'Try it in a sandbox and run a test sheet. Publishing waits for a passing run unless you override.' },
  { title: 'Hands over to a person', body: 'Refund requests, complaints and “let me talk to someone” go to your team.' },
  { title: 'One click to undo', body: 'Every save is a version. Roll back to an earlier one whenever you like.' },
];

export default function StatsBar() {
  return (
    <section aria-label="What you can rely on" className="border-y border-white/[0.08] bg-dsp-ink1/60">
      <dl className="mx-auto grid max-w-6xl grid-cols-1 gap-x-8 gap-y-6 px-5 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {FACTS.map((fact) => (
          <div key={fact.title} className="flex gap-3">
            <span aria-hidden="true" className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-dsp-mint/15 text-[11px] font-bold text-dsp-mint">✓</span>
            <div>
              <dt className="text-sm font-semibold text-white">{fact.title}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-dsp-muted">{fact.body}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}
