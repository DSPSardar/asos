// src/components/landing/StickyCta.jsx — phone-only bar that keeps the main
// action within thumb reach while the visitor scrolls. Hidden from md up,
// where the nav button is always visible, and hidden while the hero's own
// button is on screen so the same button is never shown twice at once.
// `invisible` also takes it out of the tab order and the accessibility tree.
import React, { useEffect, useState } from 'react';
import CtaButton from './CtaButton';
import { SIGNUP_HREF } from './links';

export default function StickyCta() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const hero = document.getElementById('hero-agent');
    if (!hero || typeof IntersectionObserver === 'undefined') { setShow(true); return undefined; }
    const observer = new IntersectionObserver(([entry]) => setShow(!entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.12] px-4 py-3 backdrop-blur-xl transition-transform duration-200 md:hidden ${show ? 'translate-y-0' : 'invisible translate-y-full'}`}
      style={{ background: 'rgba(11,31,54,0.94)' }}
    >
      <CtaButton href={SIGNUP_HREF} track="sticky_mobile" className="w-full">Build my agent — free for 14 days</CtaButton>
    </div>
  );
}
