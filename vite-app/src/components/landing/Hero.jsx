// src/components/landing/Hero.jsx — above-the-fold pitch.
//
// The hero is the first step of building an agent: the visitor says what
// they want (or picks a starting point) and goes straight to sign-up. The
// answer is remembered in this browser (lib/agentIntent.js) and picked up
// again inside the Agent Builder.
//
// Rendered without a Router during prerendering (see prerender-entry.jsx),
// so navigation is a plain GET form and plain links — no router hooks, and
// it works before the page's JavaScript has loaded.
import React from 'react';
import Eyebrow from './Eyebrow';
import { SIGNUP_HREF } from './links';
import { MAX_DESCRIPTION, TEMPLATE_CHOICES, saveAgentIntent } from '@lib/agentIntent';

export default function Hero() {
  const onSubmit = (e) => {
    const description = e.currentTarget.querySelector('#hero-agent')?.value || '';
    saveAgentIntent({ description });
    // No preventDefault: the form's own GET takes the visitor to sign-up.
  };

  return (
    <section className="relative overflow-hidden grid-bg" aria-labelledby="hero-heading">
      {/* Decorative background orbs — mirror the /auth page treatment. */}
      <div
        aria-hidden="true"
        className="absolute -top-32 -left-24 w-96 h-96 rounded-full pointer-events-none opacity-20"
        style={{ background: 'radial-gradient(circle,#6366f1,transparent 70%)', filter: 'blur(80px)' }}
      />
      <div
        aria-hidden="true"
        className="absolute -bottom-40 -right-24 w-80 h-80 rounded-full pointer-events-none opacity-15"
        style={{ background: 'radial-gradient(circle,#8b5cf6,transparent 70%)', filter: 'blur(80px)' }}
      />

      <div className="relative max-w-4xl mx-auto px-6 pt-20 pb-16 md:pt-28 md:pb-20 text-center">
        <Eyebrow className="mb-5">Build your own WhatsApp agent</Eyebrow>

        <h1
          id="hero-heading"
          className="text-4xl sm:text-5xl md:text-6xl font-bold leading-[1.1] tracking-tight text-white mb-6"
        >
          What should your{' '}
          <span className="gradient-text">agent do?</span>
        </h1>

        <p className="max-w-2xl mx-auto text-lg md:text-xl text-slate-300 leading-relaxed mb-10">
          Describe it in a sentence, or start from a ready-made agent. Try it in a sandbox
          and test it before it talks to a single customer.
        </p>

        {/* GET /auth?tab=register. The text field has no name attribute on
            purpose: what the visitor typed stays in this browser's storage
            and never goes into the URL, server logs or analytics. */}
        <form action="/auth" method="get" onSubmit={onSubmit} className="mx-auto max-w-2xl">
          <input type="hidden" name="tab" value="register" />
          <div className="glass-card flex flex-col gap-2 rounded-2xl p-2 text-left focus-within:border-indigo-400/60 sm:flex-row sm:items-center">
            <label htmlFor="hero-agent" className="sr-only">Describe the agent you want</label>
            <input
              id="hero-agent"
              type="text"
              maxLength={MAX_DESCRIPTION}
              autoComplete="off"
              placeholder="e.g. Take cake orders for my bakery"
              className="w-full min-w-0 flex-1 bg-transparent px-4 py-3 text-base text-white placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl px-5 py-3 text-sm font-semibold text-white transition-all hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
              style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', boxShadow: '0 4px 24px rgba(99,102,241,0.3)' }}
            >
              Build my agent <span aria-hidden="true">→</span>
            </button>
          </div>
        </form>

        <div className="mt-6">
          <p className="mb-3 text-sm text-slate-400">Or start from a ready-made agent:</p>
          <ul className="flex flex-wrap items-center justify-center gap-2">
            {TEMPLATE_CHOICES.map((t) => (
              <li key={t.key}>
                <a
                  href={SIGNUP_HREF}
                  title={t.hint}
                  onClick={() => saveAgentIntent({ templateKey: t.key })}
                  className="inline-block rounded-full border border-indigo-500/25 bg-slate-900/60 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-indigo-400/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  {t.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-8 text-sm text-slate-400">
          14-day free trial · No credit card required · Cancel anytime ·{' '}
          <a href="#demo" className="text-indigo-300 underline-offset-2 hover:underline">Watch the agents work</a>
        </p>
      </div>
    </section>
  );
}
