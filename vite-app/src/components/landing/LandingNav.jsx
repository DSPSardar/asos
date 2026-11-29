// src/components/landing/LandingNav.jsx — sticky top navigation.
//
// Matches .site-header on the DSP site: translucent paper bar, navy links
// with a terracotta underline on hover, one terracotta button. On phones the
// section links sit in a <details> menu, which needs no JavaScript (this
// component is prerendered without a Router or state).
import React from 'react';
import CtaButton from './CtaButton';
import LogoMark from './LogoMark';
import { LOGIN_HREF, NAV_LINKS, SIGNUP_HREF } from './links';

const linkClass =
  'border-b-[1.5px] border-transparent py-1.5 text-[0.9rem] font-medium text-dsp-navysoft transition-colors hover:border-dsp-accent hover:text-dsp-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-accent rounded-sm';
const menuLinkClass =
  'block border-b border-dsp-line py-3 text-base font-medium text-dsp-navysoft hover:text-dsp-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-accent';

export default function LandingNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-dsp-line backdrop-blur-md" style={{ background: 'rgba(250,248,245,0.9)' }}>
      <nav aria-label="Main" className="mx-auto flex h-[68px] max-w-6xl items-center gap-4 px-5 sm:px-6">
        <a href="/" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-accent">
          <LogoMark tone="light" />
        </a>

        <ul className="ml-auto hidden items-center gap-5 md:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}><a href={link.href} className={linkClass}>{link.label}</a></li>
          ))}
          <li><a href={LOGIN_HREF} className={linkClass}>Sign in</a></li>
        </ul>

        <div className="ml-auto flex items-center gap-2 md:ml-2">
          <CtaButton href={SIGNUP_HREF} size="sm" track="nav" className="whitespace-nowrap">Build my agent</CtaButton>

          <details className="md:hidden [&_summary::-webkit-details-marker]:hidden">
            <summary
              aria-label="Menu"
              className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-lg border border-dsp-line text-dsp-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dsp-accent"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </summary>
            <ul className="absolute inset-x-0 top-[68px] border-b border-dsp-line bg-dsp-paper px-6 pb-4 pt-1 shadow-xl shadow-black/20">
              {NAV_LINKS.map((link) => (
                <li key={link.href}><a href={link.href} className={menuLinkClass}>{link.label}</a></li>
              ))}
              <li><a href={LOGIN_HREF} className={menuLinkClass}>Sign in</a></li>
            </ul>
          </details>
        </div>
      </nav>
    </header>
  );
}
