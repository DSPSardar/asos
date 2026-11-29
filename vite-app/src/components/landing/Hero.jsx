// src/components/landing/Hero.jsx — above-the-fold pitch.
//
// One promise, one action. Left: what you get and the prompt that starts
// it. Right: what the product looks like when you try an agent, so the
// visitor sees the outcome before reading any further.
//
// Rendered without a Router during prerendering (see prerender-entry.jsx):
// no router hooks here or in anything it renders.
import React from 'react';
import Eyebrow from './Eyebrow';
import AgentPrompt from './AgentPrompt';
import SandboxPreview from './SandboxPreview';

export default function Hero() {
  return (
    <section className="relative overflow-hidden" aria-labelledby="hero-heading">
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-14 pt-12 sm:px-6 md:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:pb-20">
        <div>
          <Eyebrow className="mb-4">WhatsApp agents for your business</Eyebrow>

          <h1
            id="hero-heading"
            className="mb-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-[3.4rem]"
          >
            Build your own WhatsApp agent.{' '}
            <span className="lp-serif lp-accent-text">No prompt writing.</span>
          </h1>

          <p className="mb-8 max-w-xl text-lg leading-relaxed text-dsp-soft">
            Pick a ready-made agent, add your prices and rules, and try it in a sandbox.
            It only goes live on your number when you publish it.
          </p>

          <AgentPrompt id="hero" />
        </div>

        <SandboxPreview />
      </div>
    </section>
  );
}
