// src/server.config.test.js — the production server (vite preview) sends
// baseline security headers.
import { describe, it, expect } from 'vitest';
import { SECURITY_HEADERS } from './securityHeaders.js';

describe('production server headers', () => {
  it('sets the baseline security headers', () => {
    expect(SECURITY_HEADERS['Strict-Transport-Security']).toMatch(/max-age=31536000/);
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(SECURITY_HEADERS['Content-Security-Policy']).toContain("frame-ancestors 'self'");
    expect(SECURITY_HEADERS['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });
});
