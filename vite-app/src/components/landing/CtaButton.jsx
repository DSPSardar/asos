// src/components/landing/CtaButton.jsx — the landing page's call-to-action
// button. Defined once so a brand change is a one-file edit.
//
// `track` names where on the page the button sits; clicks are reported as
// cta_clicked so the funnel can be read section by section.
import React from 'react';
import { trackCtaClicked } from '@lib/analytics';

const SIZES = {
  sm: 'px-4 py-2 text-sm',
  md: 'px-5 py-3 text-sm',
  lg: 'px-7 py-4 text-base',
};

export default function CtaButton({
  href,
  variant = 'primary',
  size = 'md',
  className = '',
  track = null,
  onClick,
  children,
}) {
  const handleClick = (e) => {
    if (track) trackCtaClicked(track);
    onClick?.(e);
  };
  return (
    <a
      href={href}
      onClick={handleClick}
      className={`lp-btn ${variant === 'primary' ? 'lp-btn-primary' : 'lp-btn-ghost'} ${SIZES[size]} ${className}`}
    >
      {children}
    </a>
  );
}
