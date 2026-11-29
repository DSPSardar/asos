// src/components/landing/LandingNav.jsx — sticky top navigation.
//
// One primary action, the same words as the hero button. On phones the
// section links sit in a <details> menu, which needs no JavaScript (this
// component is prerendered without a Router or state).
import React from 'react';
import CtaButton from './CtaButton';
import LogoMark from './LogoMark';
import { LOGIN_HREF, NAV_LINKS, SIGNUP_HREF } from './links';

const linkClass =
  'block rounded-lg px-3 py-2 text-sm font-medium text-dsp-muted transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-gold';

export default function LandingNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.08] backdrop-blur-xl" style={{ background: 'rgba(14,17,22,0.88)' }}>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5 sm:px-6">
        <a href="/" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-gold">
          <LogoMark glow />
        </a>

        <ul className="ml-auto hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}><a href={link.href} className={linkClass}>{link.label}</a></li>
          ))}
        </ul>

        <div className="ml-auto flex items-center gap-2 md:ml-0">
          <a href={LOGIN_HREF} className={`${linkClass} hidden sm:block text-dsp-soft`}>Sign in</a>
          <CtaButton href={SIGNUP_HREF} size="sm" track="nav" className="whitespace-nowrap">Build my agent</CtaButton>

          <details className="relative md:hidden [&_summary::-webkit-details-marker]:hidden">
            <summary
              aria-label="Menu"
              className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-lg border border-white/15 text-dsp-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-gold"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </summary>
            <ul className="lp-card absolute right-0 top-12 w-56 rounded-xl p-2 shadow-2xl shadow-black/50">
              {NAV_LINKS.map((link) => (
                <li key={link.href}><a href={link.href} className={linkClass}>{link.label}</a></li>
              ))}
              <li><a href={LOGIN_HREF} className={linkClass}>Sign in</a></li>
            </ul>
          </details>
        </div>
      </nav>
    </header>
  );
}
