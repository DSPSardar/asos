// src/onboarding.test.jsx — the Getting started page only ticks a step the
// account has really completed, and shows no sample results.
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const settingsGet = vi.fn();
const agentsList = vi.fn();
const access = vi.fn();
vi.mock('@lib/api', () => ({
  settingsAPI: { get: (...a) => settingsGet(...a) },
  agentBuilderAPI: { list: (...a) => agentsList(...a), access: (...a) => access(...a) },
}));

import Onboarding, { buildSteps } from '@pages/Onboarding';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';
import { useAuthStore } from '@stores/auth.store';

const CONNECTED = { waPhoneId: 'id-1', waTokenSaved: true, mockMode: false };

beforeEach(() => {
  settingsGet.mockReset(); agentsList.mockReset(); access.mockReset();
  useAgentBuilderStore.getState().reset();
  useAuthStore.setState({ token: 'jwt-for-test' });
});

const renderPage = () => render(<MemoryRouter><Onboarding /></MemoryRouter>);
const step = (name) => screen.getByRole('heading', { name: new RegExp(name) }).closest('li');

describe('buildSteps', () => {
  it('ticks nothing it cannot read', () => {
    const steps = buildSteps({ builderOn: true, settings: null, agents: null });
    expect(steps.map((s) => s.done)).toEqual([null, null, null, null]);
  });

  it('does not count a half-entered or mock WhatsApp connection', () => {
    const wa = (settings) => buildSteps({ builderOn: false, settings, agents: null })[0].done;
    expect(wa({ waPhoneId: 'id-1', waTokenSaved: false })).toBe(false);
    expect(wa({ waPhoneId: null, waTokenSaved: true })).toBe(false);
    expect(wa({ ...CONNECTED, mockMode: true })).toBe(false);
    expect(wa(CONNECTED)).toBe(true);
  });

  it('counts an agent as published only when one is LIVE', () => {
    const publish = (agents) => buildSteps({ builderOn: true, settings: CONNECTED, agents }).find((s) => s.key === 'publish');
    expect(publish([{ id: 'a', status: 'DRAFT' }, { id: 'b', status: 'PAUSED' }]).done).toBe(false);
    expect(publish([{ id: 'a', status: 'LIVE' }]).done).toBe(true);
    expect(publish([]).disabled).toBe(true);
  });
});

describe('Getting started page', () => {
  it('shows a new account everything still to do, with the first step as the next action', async () => {
    access.mockResolvedValue({ data: { enabled: true, canEdit: true, canPublish: true } });
    settingsGet.mockResolvedValue({ data: { waPhoneId: null, waTokenSaved: false, mockMode: true } });
    agentsList.mockResolvedValue({ data: [] });
    renderPage();

    expect(await screen.findByText('0 of 3')).toBeInTheDocument();
    expect(step('Build your agent')).toHaveAttribute('aria-current', 'step');
    expect(within(step('Build your agent')).getByRole('link', { name: 'Build my agent' })).toHaveAttribute('href', '/agent-builder/new');
    expect(within(step('Publish it')).getByText('Build your agent first')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\+92|Visa|4242|Sonnet|Claude|Round-trip|asos\.io/);
  });

  it('ticks what the account has really done', async () => {
    access.mockResolvedValue({ data: { enabled: true, canEdit: true, canPublish: true } });
    settingsGet.mockResolvedValue({ data: CONNECTED });
    agentsList.mockResolvedValue({ data: [{ id: 'agent-1', status: 'LIVE' }] });
    renderPage();

    expect(await screen.findByText('3 of 3')).toBeInTheDocument();
    expect(within(step('Connect your WhatsApp')).getByText('Done')).toBeInTheDocument();
    expect(within(step('Publish it')).getByRole('link', { name: 'Manage your live agent' })).toHaveAttribute('href', '/agent-builder/agent-1');
  });

  it('never asks for the agent list when the Agent Builder is off', async () => {
    access.mockResolvedValue({ data: { enabled: false } });
    settingsGet.mockResolvedValue({ data: CONNECTED });
    renderPage();

    expect(await screen.findByText('1 of 1')).toBeInTheDocument();
    expect(agentsList).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: /Build your agent/ })).toBeNull();
  });

  it('says so when the setup cannot be checked, and ticks nothing', async () => {
    access.mockResolvedValue({ data: { enabled: false } });
    settingsGet.mockRejectedValue(new Error('down'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be checked');
    expect(screen.queryByText('Done')).toBeNull();
  });
});
