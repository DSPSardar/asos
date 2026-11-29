// src/pages/Onboarding.jsx — Getting started (route: /onboarding).
//
// A checklist of the steps between a new account and an agent answering on
// WhatsApp. Every tick comes from the account's REAL state:
//   - WhatsApp connected:  GET /settings  (phone number id + saved token)
//   - agent built / live:  GET /agents    (only when the Agent Builder is on)
// A step whose state cannot be read is shown without a tick, never as done.
//
// This page used to be a mock wizard that told every account a WhatsApp
// number was connected, a card was on file and a test had passed. Do not
// reintroduce sample results here.
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@pages/Layout';
import { agentBuilderAPI, settingsAPI } from '@lib/api';
import { useAgentBuilderStore } from '@stores/agentBuilder.store';
import { SALES_EMAIL } from '@components/landing/links';

const unwrap = (r) => r?.data ?? r;

// done: true | false | null (null = cannot be read; show no tick).
export const buildSteps = ({ builderOn, settings, agents }) => {
  const waConnected = settings
    ? Boolean(settings.waPhoneId && settings.waTokenSaved && !settings.mockMode)
    : null;

  const connect = {
    key: 'whatsapp',
    title: 'Connect your WhatsApp number',
    body: 'Add your WhatsApp Business number from Meta. Until it is connected, nothing is sent to customers.',
    done: waConnected,
    to: '/settings',
    cta: waConnected ? 'Review connection' : 'Connect WhatsApp',
  };

  if (!builderOn) {
    return [
      connect,
      {
        key: 'ai',
        title: 'Tell the AI about your business',
        body: 'Add what you sell, your prices and your rules. The AI only answers from what you give it.',
        done: null,
        to: '/settings',
        cta: 'Open AI settings',
      },
      {
        key: 'test',
        title: 'Send yourself a test message',
        body: 'Use the test button in Settings to check a message reaches your own phone.',
        done: null,
        to: '/settings',
        cta: 'Open Settings',
      },
    ];
  }

  const list = Array.isArray(agents) ? agents : null;
  const first = list?.[0] || null;
  const hasAgent = list ? list.length > 0 : null;
  const hasLive = list ? list.some((a) => a.status === 'LIVE') : null;
  const agentHref = first ? `/agent-builder/${first.id}` : '/agent-builder/new';

  return [
    {
      key: 'build',
      title: 'Build your agent',
      body: 'Pick a ready-made agent and add your products, prices and rules. No prompt writing.',
      done: hasAgent,
      to: hasAgent ? '/agent-builder' : '/agent-builder/new',
      cta: hasAgent ? 'View your agents' : 'Build my agent',
    },
    {
      key: 'test',
      title: 'Try it and run the tests',
      body: 'Chat with it in the sandbox and run the test sheet. Nothing is sent on WhatsApp.',
      done: null,
      to: agentHref,
      cta: 'Open the sandbox',
      disabled: !hasAgent,
    },
    connect,
    {
      key: 'publish',
      title: 'Publish it to your number',
      body: 'Go live when you are happy. You can pause it or roll back to an earlier version at any time.',
      done: hasLive,
      to: agentHref,
      cta: hasLive ? 'Manage your live agent' : 'Publish',
      disabled: !hasAgent,
    },
  ];
};

export default function Onboarding() {
  const builderStatus = useAgentBuilderStore((s) => s.status);
  const loadBuilder = useAgentBuilderStore((s) => s.load);
  const [state, setState] = useState({ loading: true, settings: null, agents: null, error: null });

  useEffect(() => { loadBuilder(); }, [loadBuilder]);

  const load = useCallback(() => {
    if (builderStatus === 'unknown') return;
    const builderOn = builderStatus === 'on';
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.allSettled([
      settingsAPI.get(),
      builderOn ? agentBuilderAPI.list() : Promise.resolve(null),
    ]).then(([settingsRes, agentsRes]) => {
      const failed = settingsRes.status === 'rejected' || agentsRes.status === 'rejected';
      setState({
        loading: false,
        settings: settingsRes.status === 'fulfilled' ? unwrap(settingsRes.value) : null,
        agents: agentsRes.status === 'fulfilled' ? unwrap(agentsRes.value) : null,
        error: failed ? 'Some of your setup could not be checked just now.' : null,
      });
    });
  }, [builderStatus]);
  useEffect(() => { load(); }, [load]);

  const builderOn = builderStatus === 'on';
  const steps = buildSteps({ builderOn, settings: state.settings, agents: state.agents });
  const checkable = steps.filter((s) => s.done !== null);
  const doneCount = checkable.filter((s) => s.done).length;
  const nextKey = steps.find((s) => s.done === false && !s.disabled)?.key;

  return (
    <>
      <PageHeader
        title="Getting started"
        subtitle="The steps between a new account and an agent answering on WhatsApp."
      />

      <div className="mx-auto max-w-3xl space-y-5 p-6">
        {state.error && (
          <div role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
            {state.error}{' '}
            <button type="button" className="underline underline-offset-2" onClick={load}>Check again</button>
          </div>
        )}

        {state.loading || builderStatus === 'unknown' ? (
          <p className="text-sm text-slate-400">Checking your setup…</p>
        ) : (
          <>
            {checkable.length > 0 && (
              <p className="text-sm text-slate-400" aria-live="polite">
                <span className="font-semibold text-slate-100">{doneCount} of {checkable.length}</span> done
                {doneCount === checkable.length ? ' — you are set up.' : '.'}
              </p>
            )}

            <ol className="space-y-3">
              {steps.map((step, i) => (
                <StepRow key={step.key} step={step} index={i + 1} isNext={step.key === nextKey} />
              ))}
            </ol>
          </>
        )}

        <p className="pt-2 text-center text-xs text-slate-500">
          Stuck on a step?{' '}
          <a href={`mailto:${SALES_EMAIL}?subject=${encodeURIComponent('ASOS setup help')}`} className="text-indigo-400 underline-offset-2 hover:underline">
            Email us
          </a>{' '}
          and we will help you set it up.
        </p>
      </div>
    </>
  );
}

function StepRow({ step, index, isNext }) {
  const status = step.done === true ? 'Done' : step.done === false ? 'To do' : null;
  return (
    <li
      className={`glass-card flex flex-wrap items-center gap-4 rounded-xl p-5 ${isNext ? 'border-indigo-400/60' : ''}`}
      aria-current={isNext ? 'step' : undefined}
    >
      <span
        aria-hidden="true"
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
          step.done === true
            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
            : 'bg-surface2 text-slate-300 ring-1 ring-slate-700/60'
        }`}
      >
        {step.done === true ? '✓' : index}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold text-slate-100">
          {step.title}
          {status && (
            <span className={`ml-2 text-[10px] font-semibold uppercase tracking-wider ${step.done ? 'text-emerald-400' : 'text-slate-500'}`}>
              {status}
            </span>
          )}
        </h2>
        <p className="mt-1 text-sm text-slate-400">{step.body}</p>
      </div>
      {step.disabled ? (
        <span className="text-xs text-slate-500">Build your agent first</span>
      ) : (
        <Link
          to={step.to}
          className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
            isNext
              ? 'bg-accent text-white hover:bg-indigo-700'
              : 'border border-slate-700/60 text-slate-200 hover:bg-surface2/60'
          }`}
        >
          {step.cta}
        </Link>
      )}
    </li>
  );
}
