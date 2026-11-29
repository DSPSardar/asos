// src/components/landing/Hero.jsx — above-the-fold pitch.
//
// One promise, one action. Left: what you get and the prompt that starts
// it. Right: what the product looks like when you try an agent.
//
// Styled after the DSP home hero: navy gradient band, uppercase serif
// headline with an italic terracotta-tint second line.
//
// Rendered without a Router during prerendering (see prerender-entry.jsx):
// no router hooks here or in anything it renders.
import React from 'react';
import Eyebrow from './Eyebrow';
import AgentPrompt from './AgentPrompt';
import SandboxPreview from './SandboxPreview';

export default function Hero() {
  return (
    <section className="lp-hero relative overflow-hidden" aria-labelledby="hero-heading">
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-14 pt-12 sm:px-6 md:pb-20 md:pt-20 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <Eyebrow className="mb-4">ASOS · WhatsApp agents for your business</Eyebrow>

          <h1 id="hero-heading" className="lp-display mb-5 text-[2.5rem] leading-[1.02] sm:text-6xl lg:text-[4.2rem]">
            <span className="uppercase">Build your own WhatsApp agent.</span>{' '}
            <em className="block text-dsp-tint">No prompt writing.</em>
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
