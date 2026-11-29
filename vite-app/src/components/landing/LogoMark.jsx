// src/components/landing/LogoMark.jsx — brand mark + name.
// Matches .brand-mark on the DSP site: navy square, terracotta-tint letter.
// tone="light" is for the paper-coloured header (navy name); the default is
// for dark bands such as the footer (white name).
import React from 'react';
import { BRAND_NAME } from './links';

export default function LogoMark({ withName = true, tone = 'dark' }) {
  return (
    <span className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className={`grid h-8 w-8 flex-none place-items-center rounded-lg bg-dsp-navy text-base font-extrabold text-dsp-tint ${tone === 'dark' ? 'border border-white/[0.12]' : ''}`}
      >
        A
      </span>
      {withName && (
        <span className={`text-base font-bold tracking-tight ${tone === 'light' ? 'text-dsp-navy' : 'text-white'}`}>{BRAND_NAME}</span>
      )}
    </span>
  );
}
