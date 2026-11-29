// src/components/landing/Eyebrow.jsx — small label above a section heading.
import React from 'react';

export default function Eyebrow({ as: Tag = 'p', className = '', children }) {
  return (
    <Tag className={`text-xs font-semibold text-dsp-gold uppercase tracking-[0.18em] font-mono ${className}`}>
      {children}
    </Tag>
  );
}
