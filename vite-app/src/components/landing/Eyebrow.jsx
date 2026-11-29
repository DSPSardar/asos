// src/components/landing/Eyebrow.jsx — small label above a section heading.
// Matches .eyebrow on the DSP site: mono, uppercase, wide tracking, muted.
import React from 'react';

export default function Eyebrow({ as: Tag = 'p', className = '', children }) {
  return (
    <Tag className={`font-mono text-[0.76rem] uppercase tracking-[0.14em] text-dsp-muted ${className}`}>
      {children}
    </Tag>
  );
}
