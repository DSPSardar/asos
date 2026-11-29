// src/components/landing/Control.jsx — the objections, answered with how the
// product actually behaves. Every line here describes something the code
// does today; keep it that way. "Instructed to" is deliberate where the
// behaviour depends on the model following its instructions.
import React from 'react';
import Eyebrow from './Eyebrow';

const POINTS = [
  {
    title: 'It sticks to your facts',
    body: 'The agent is instructed to state only what is in your product context, and to say it will check with the team when the answer is not there. The test sheet lets you check that before customers do.',
  },
  {
    title: 'A person is one message away',
    body: 'Refund requests, complaints, legal issues and “let me talk to someone” are handed to your team without the agent arguing, and the conversation shows up in your inbox.',
  },
  {
    title: 'Bank details are never written by AI',
    body: 'Your payment instructions are saved in your settings and sent as a separate message, word for word. They are not given to the AI and cannot be saved into an agent.',
  },
  {
    title: 'Nothing changes until you publish',
    body: 'Saving creates a new version; your customers keep getting the published one. Publishing waits for a passing test run unless you choose to override.',
  },
];

export default function Control() {
  return (
    <section aria-labelledby="control-heading">
      <div className="lp-section grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <Eyebrow className="mb-3">You stay in control</Eyebrow>
          <h2 id="control-heading" className="lp-h2">
            An agent you can <span className="lp-serif lp-accent-text">trust with customers</span>
          </h2>
          <p className="mt-4 text-dsp-soft">
            Handing your WhatsApp to software is a big step. These are the guard rails, in plain words.
          </p>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {POINTS.map((point) => (
            <div key={point.title} className="lp-card rounded-2xl p-6">
              <dt className="text-base font-bold text-white">{point.title}</dt>
              <dd className="mt-2 text-sm leading-relaxed text-dsp-soft">{point.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
