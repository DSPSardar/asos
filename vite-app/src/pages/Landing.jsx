// src/pages/Landing.jsx — public marketing landing page.
//
// Composed of focused section components. Sections are ordered as a
// sales argument: promise -> proof -> mechanism -> demonstration ->
// price -> objections -> ask.
//
// overflow-x-clip, NOT overflow-x-hidden: `hidden` forces overflow-y to
// compute as `auto`, which makes this element the scroll container and
// silently breaks the sticky nav. `clip` leaves overflow-y visible while
// still containing the decorative orbs each section renders.
import React from 'react';
import LandingNav from '@components/landing/LandingNav';
import Hero from '@components/landing/Hero';
import StatsBar from '@components/landing/StatsBar';
import HowItWorks from '@components/landing/HowItWorks';
import Templates from '@components/landing/Templates';
import Control from '@components/landing/Control';
import AgentPipeline from '@components/landing/AgentPipeline';
import Features from '@components/landing/Features';
import Pricing from '@components/landing/Pricing';
import Faq from '@components/landing/Faq';
import FinalCta from '@components/landing/FinalCta';
import LandingFooter from '@components/landing/LandingFooter';
import StickyCta from '@components/landing/StickyCta';

// Order follows the questions a visitor asks, in the order they ask them:
// what is it and how do I start (hero) → can I rely on it (proof) → how does
// it work → is there one for my business (agents) → is it safe (control) →
// show me (demo) → what else do I get → what does it cost → remaining
// doubts → ask again.
//
// "lp" scopes the DSP colour scheme to this page (see src/index.css). The
// bottom padding on phones leaves room for the sticky action bar.
export default function Landing() {
  return (
    <div className="lp min-h-screen overflow-x-clip pb-20 md:pb-0">
      <LandingNav />
      <main>
        <Hero />
        <StatsBar />
        <HowItWorks />
        <Templates />
        <Control />
        <AgentPipeline />
        <Features />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <LandingFooter />
      <StickyCta />
    </div>
  );
}
