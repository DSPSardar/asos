// src/components/landing/Faq.jsx — objection handling.
//
// Native <details>/<summary>: zero JS, keyboard-accessible by default.
//
// These answers are EDITABLE PLACEHOLDERS. Do not add specific
// certifications (SOC 2, ISO, HIPAA) or contractual guarantees unless
// they have been verified — an unverified compliance claim on a page
// aimed at paid traffic is a liability, not a conversion lever.
import React from 'react';
import Eyebrow from './Eyebrow';

// Every answer describes current behaviour. Do not add compliance claims,
// uptime promises or performance numbers here (see CLAUDE.md).
const FAQS = [
  {
    q: 'Do I need to write prompts or know anything technical?',
    a: 'No. You start from a ready-made agent and fill in short, plain-language parts: what it is for, how it should sound, the steps to follow and the rules. You then paste in your own product details. The system turns that into the instructions the AI uses.',
  },
  {
    q: 'Can I see what it will say before my customers do?',
    a: 'Yes. The sandbox lets you chat with any saved version as if you were a customer. It sends nothing on WhatsApp and creates no leads. Every agent also comes with a sheet of test questions you can run and add to.',
  },
  {
    q: 'Can the AI make things up about my business?',
    a: 'It is instructed to state only what is in your product context, and to say it will check with the team when the answer is not there. No AI follows instructions perfectly every time, which is why there is a sandbox, a test sheet, and a handover to a person for refunds, complaints and requests to speak to someone.',
  },
  {
    q: 'How long does setup take?',
    a: 'Building and trying an agent can be done in one sitting. New accounts are reviewed before the first sign-in. To go live you connect your own WhatsApp Business number, which depends on your Meta account being ready. Meta Ads attribution takes longer if you have not set up the Conversions API before.',
  },
  {
    q: 'Do I need my own WhatsApp Business account?',
    a: 'Yes. You connect your own WhatsApp Business number so conversations happen under your brand and you keep ownership of the number and the message history.',
  },
  {
    q: 'What happens when a customer wants to pay?',
    a: 'The agent never writes bank or card details. When a customer asks how to pay, the payment instructions you saved in your settings are sent as a separate message, exactly as you wrote them.',
  },
  {
    q: 'Does this replace my team?',
    a: 'No. It answers first, around the clock, and hands over to a person when a customer is ready to go ahead or asks for something outside its brief. Your team spends its time on conversations that need a person.',
  },
  {
    q: 'What does it cost?',
    a: 'You can start on the Free plan with no card: 100 contacts, 1,000 messages and 100,000 AI tokens a month. When the monthly AI tokens run out, conversations are handed to your team instead of being answered automatically. Pro and Enterprise raise those limits; contact us for pricing. Paid plans are paid by bank transfer.',
  },
  {
    q: 'Is my data secure?',
    a: 'Every record is scoped to your own workspace, and your WhatsApp and Meta credentials are encrypted at rest with AES-256-GCM. Traffic is served over TLS. If you need a security review before signing up, contact sales and we will walk you through exactly how the setup works.',
  },
];

export default function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-heading" className="">
      <div className="max-w-3xl mx-auto px-6 py-20 md:py-28">
        <div className="text-center mb-12">
          <Eyebrow className="mb-4">Questions</Eyebrow>
          <h2 id="faq-heading" className="lp-h2">
            Before you <span className="lp-serif lp-accent-text">sign up</span>
          </h2>
        </div>

        <div className="space-y-3">
          {FAQS.map((item) => (
            <details
              key={item.q}
              className="group lp-card rounded-2xl px-6 py-5 [&_summary::-webkit-details-marker]:hidden"
            >
              <summary className="flex items-center justify-between gap-4 cursor-pointer list-none text-base font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-tint rounded-lg">
                {item.q}
                <span
                  aria-hidden="true"
                  className="flex-shrink-0 text-dsp-tint text-xl leading-none transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="mt-4 text-sm text-dsp-muted leading-relaxed">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
