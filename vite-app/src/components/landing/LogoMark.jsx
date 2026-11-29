// src/components/landing/LogoMark.jsx — gradient logo square, optionally
// followed by the brand name.
import React from 'react';
import { BRAND_NAME } from './links';

export default function LogoMark({ withName = true, glow = false }) {
  return (
    <span className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className="w-9 h-9 rounded-lg flex items-center justify-center bg-dsp-gold text-dsp-ink font-extrabold"
        style={glow ? { boxShadow: '0 0 22px rgba(255,195,77,0.35)' } : undefined}
      >
        A
      </span>
      {withName && (
        <span className="text-base font-bold text-white tracking-tight">{BRAND_NAME}</span>
      )}
    </span>
  );
}
