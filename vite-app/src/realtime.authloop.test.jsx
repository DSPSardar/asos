// src/realtime.authloop.test.jsx — an account the realtime server always
// refuses (an operator has no tenant) must not refresh its token in a loop.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';

vi.mock('@lib/api', () => ({ API_BASE_URL: 'https://api.example.test/api/v1' }));

import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { useAuthStore } from '@stores/auth.store';

const sockets = [];
class FakeSocket {
  static OPEN = 1; static CONNECTING = 0;
  constructor(url) { this.url = url; this.readyState = 0; sockets.push(this); }
  send() {}
  close() { this.readyState = 3; }
  reject(code) { this.readyState = 3; this.onclose?.({ code }); }
  accept() { this.readyState = 1; this.onopen?.(); }
}

const Holder = () => { useRealtimeSync(); return null; };
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

let n;
beforeEach(() => {
  sockets.length = 0; n = 0;
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ data: { accessToken: `fresh-${++n}` } }) })));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  useAuthStore.setState({ token: 'first', refreshToken: 'r', user: { id: 'u' }, tenant: null });
});
afterEach(() => { act(() => useAuthStore.setState({ token: null })); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('realtime socket', () => {
  it('refreshes once when refused, then stops if the fresh token is refused too', async () => {
    render(<Holder />);
    expect(sockets).toHaveLength(1);

    act(() => sockets[0].reject(4003));
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(2);
    expect(sockets[1].url).toContain('fresh-1');

    act(() => sockets[1].reject(4003));
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(2);
  });

  it('still recovers an expired token: a socket that opens resets the guard', async () => {
    render(<Holder />);
    act(() => sockets[0].reject(4001));
    await flush();
    act(() => sockets[1].accept());
    act(() => sockets[1].reject(4001));
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sockets).toHaveLength(3);
  });
});
