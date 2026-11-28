// src/agentBuilder.access.test.jsx — the Agent Builder is invisible unless
// the API says the tenant has it: no sidebar item, and its URLs render the
// ordinary 404.
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { useAuthStore } from '@stores/auth.store';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';

const access = vi.fn();
vi.mock('@lib/api', () => ({
  agentBuilderAPI: { access: (...a) => access(...a) },
}));
vi.mock('@pages/AgentBuilder', () => ({ default: () => <div data-testid="agent-builder-page" /> }));

import { AppRoutes } from './AppRoutes';
import Layout from '@pages/Layout';

const loginAs = (role, token = `token-${Math.random()}`) => useAuthStore.setState({
  token, user: { id: 'u1', email: 'a@b.c', fullName: 'Test', role }, tenant: { id: 't1', slug: 'test' }, ready: true,
});

const renderSidebar = () => render(
  <MemoryRouter initialEntries={['/dashboard']}>
    <Routes><Route element={<Layout />}><Route path="/dashboard" element={<div data-testid="page" />} /></Route></Routes>
  </MemoryRouter>
);

const renderRoute = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <React.Suspense fallback={<div data-testid="loading" />}><AppRoutes /></React.Suspense>
  </MemoryRouter>
);

describe('Agent Builder visibility', () => {
  beforeEach(() => {
    access.mockReset();
    useAgentBuilderStore.getState().reset();
    useAuthStore.setState({ token: null, user: null, tenant: null, ready: true });
  });

  it('hides the sidebar item when the API answers 404', async () => {
    access.mockRejectedValue(new Error('Not found'));
    loginAs('TENANT_ADMIN');
    renderSidebar();
    await waitFor(() => expect(useAgentBuilderStore.getState().status).toBe('off'));
    expect(screen.queryByRole('link', { name: 'Agent Builder' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('hides the sidebar item unless the answer is an explicit enabled: true', async () => {
    access.mockResolvedValue({ data: null });
    loginAs('TENANT_ADMIN');
    renderSidebar();
    await waitFor(() => expect(useAgentBuilderStore.getState().status).toBe('off'));
    expect(screen.queryByRole('link', { name: 'Agent Builder' })).toBeNull();
  });

  it('shows the sidebar item when the feature is on', async () => {
    access.mockResolvedValue({ data: { enabled: true, canEdit: true, canPublish: true } });
    loginAs('TENANT_ADMIN');
    renderSidebar();
    expect(await screen.findByRole('link', { name: 'Agent Builder' })).toHaveAttribute('href', '/agent-builder');
    expect(useAgentBuilderStore.getState().canEdit).toBe(true);
  });

  it('never probes or shows the item for SUPERADMIN', async () => {
    loginAs('SUPERADMIN');
    renderSidebar();
    expect(await screen.findByRole('link', { name: 'Admin Panel' })).toBeInTheDocument();
    expect(access).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Agent Builder' })).toBeNull();
  });

  it('renders the 404 page at /agent-builder when the feature is off', async () => {
    access.mockRejectedValue(new Error('Not found'));
    loginAs('TENANT_ADMIN');
    renderRoute('/agent-builder');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/page not found/i);
    expect(screen.queryByTestId('agent-builder-page')).toBeNull();
  });

  it('renders the page at /agent-builder when the feature is on', async () => {
    access.mockResolvedValue({ data: { enabled: true, canEdit: false, canPublish: false } });
    loginAs('AGENT');
    renderRoute('/agent-builder');
    expect(await screen.findByTestId('agent-builder-page')).toBeInTheDocument();
  });

  it('sends a logged-out visitor to sign in, without probing', async () => {
    renderRoute('/agent-builder');
    await waitFor(() => expect(screen.queryByTestId('loading')).toBeNull());
    expect(screen.queryByTestId('agent-builder-page')).toBeNull();
    expect(access).not.toHaveBeenCalled();
  });
});
