"use client";

import React, { useState } from "react";
import type { AgentConfig, AgentStatus } from "@/types/studio";
import Spinner from "@/components/Spinner";

interface SettingsViewProps {
  status: AgentStatus | null;
  config: AgentConfig | null;
  query: string;
  setQuery: (val: string) => void;
  persona: string;
  setPersona: (val: string) => void;
  cap: number;
  setCap: (val: number) => void;
  hourlyCap: number;
  setHourlyCap: (val: number) => void;
  smartQuery: boolean;
  setSmartQuery: (val: boolean) => void;
  warmupMode: boolean;
  setWarmupMode: (val: boolean) => void;
  interval: number;
  setIntervalMin: (val: number) => void;
  minDelay: number;
  setMinDelay: (val: number) => void;
  maxDelay: number;
  setMaxDelay: (val: number) => void;
  wake: number;
  setWake: (val: number) => void;
  sleep: number;
  setSleep: (val: number) => void;
  autopilot: boolean;
  setAutopilot: (val: boolean) => void;
  apiKey: string;
  setApiKey: (val: string) => void;
  busy: Record<string, boolean>;
  onSaveSettings: () => Promise<void> | void;
  onVerifyKey: () => Promise<void> | void;
  onOpenConnect: () => void;
  onOpenBilling: () => void;
  onRerunOnboarding: () => void;
  onSignOut: () => void;
}

export default function SettingsView({
  status,
  config,
  query,
  setQuery,
  persona,
  setPersona,
  cap,
  setCap,
  hourlyCap,
  setHourlyCap,
  smartQuery,
  setSmartQuery,
  warmupMode,
  setWarmupMode,
  interval,
  setIntervalMin,
  minDelay,
  setMinDelay,
  maxDelay,
  setMaxDelay,
  wake,
  setWake,
  sleep,
  setSleep,
  autopilot,
  setAutopilot,
  apiKey,
  setApiKey,
  busy,
  onSaveSettings,
  onVerifyKey,
  onOpenConnect,
  onOpenBilling,
  onRerunOnboarding,
  onSignOut,
}: SettingsViewProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showLogs, setShowLogs] = useState(false);

  const logs = status?.recent_logs || [];

  return (
    <div className="flex flex-col gap-gutter-xl max-w-4xl w-full mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Studio Settings</h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Voice Memory learned from {status?.learned_examples_count ?? 0} edits · Changes apply immediately
          </p>
        </div>

        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={onRerunOnboarding}
            className="px-gutter-lg py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:border-brand-violet transition-colors"
          >
            Setup Wizard
          </button>
          <button
            type="button"
            onClick={onSaveSettings}
            disabled={busy.save}
            className="inline-flex items-center justify-center gap-1.5 px-gutter-xl py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md active:scale-95 transition-transform disabled:opacity-75"
          >
            {busy.save && <Spinner className="w-3.5 h-3.5" />}
            <span>{busy.save ? "Saving..." : "Save Changes"}</span>
          </button>
        </div>
      </div>

      {/* 1. Voice & Niche */}
      <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-lg soft-card">
        <header className="flex items-center justify-between">
          <div>
            <h2 className="font-headline text-title-lg">Voice &amp; Niche</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Topics your agents listen to and how they write in your voice
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-label text-label-sm">
            {status?.learned_examples_count ?? 0} edits learned
          </span>
        </header>

        <div className="flex flex-col gap-gutter-xs">
          <label className="font-label text-label-md">Niche &amp; Search Keywords</label>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="AI agents, TypeScript, indie hackers, SaaS..."
            className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-2.5 text-body-md focus:outline-none focus:border-brand-violet"
          />
          <label className="inline-flex items-center gap-2 font-label text-label-sm pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={smartQuery}
              onChange={(e) => setSmartQuery(e.target.checked)}
              className="rounded text-brand-violet focus:ring-brand-violet"
            />
            <span>Smart Query — let SwarmX explore fresh angles around your niche</span>
          </label>
        </div>

        <div className="flex flex-col gap-gutter-xs">
          <label className="font-label text-label-md">Voice &amp; Persona Prompt</label>
          <textarea
            rows={4}
            value={persona}
            onChange={(e) => setPersona(e.target.value)}
            placeholder="Describe your writing style, tone, and topics to emphasize..."
            className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md text-body-md focus:outline-none focus:border-brand-violet"
          />
        </div>
      </section>

      {/* 2. Pace, Active Hours & Autopilot */}
      <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-lg soft-card">
        <header>
          <h2 className="font-headline text-title-lg">Pace &amp; Safety</h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Daily caps, circadian sleep hours, and approval mode
          </p>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Daily action cap
            </span>
            <input
              type="number"
              min={1}
              max={100}
              value={cap}
              onChange={(e) => setCap(Number(e.target.value) || 1)}
              className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-md"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Hourly cap
            </span>
            <input
              type="number"
              min={1}
              max={25}
              value={hourlyCap}
              onChange={(e) => setHourlyCap(Number(e.target.value) || 1)}
              className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-md"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Active start (hour)
            </span>
            <input
              type="number"
              min={0}
              max={23}
              value={wake}
              onChange={(e) => setWake(Number(e.target.value) || 0)}
              className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-md"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Active end (hour)
            </span>
            <input
              type="number"
              min={0}
              max={23}
              value={sleep}
              onChange={(e) => setSleep(Number(e.target.value) || 23)}
              className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-md"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
          <label className="flex items-center justify-between rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md cursor-pointer">
            <div>
              <span className="font-label text-label-md block">Autopilot Mode</span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Auto-schedule high-urgency drafts
              </span>
            </div>
            <input
              type="checkbox"
              checked={autopilot}
              onChange={(e) => setAutopilot(e.target.checked)}
              className="rounded text-brand-violet focus:ring-brand-violet"
            />
          </label>

          <label className="flex items-center justify-between rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md cursor-pointer">
            <div>
              <span className="font-label text-label-md block">Warmup Mode</span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Gentler cadence for newer accounts
              </span>
            </div>
            <input
              type="checkbox"
              checked={warmupMode}
              onChange={(e) => setWarmupMode(e.target.checked)}
              className="rounded text-brand-violet focus:ring-brand-violet"
            />
          </label>
        </div>

        {/* Advanced Cooldown & BYOK */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
          >
            {showAdvanced ? "Hide advanced timing & AI key" : "Advanced timing & personal AI key (BYOK)"}
          </button>

          {showAdvanced && (
            <div className="mt-gutter-md pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-md">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Scan interval (min)</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={interval}
                    onChange={(e) => setIntervalMin(Number(e.target.value) || 20)}
                    className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Min delay (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={minDelay}
                    onChange={(e) => setMinDelay(Number(e.target.value) || 10)}
                    className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm">Max delay (min)</span>
                  <input
                    type="number"
                    min={2}
                    max={240}
                    value={maxDelay}
                    onChange={(e) => setMaxDelay(Number(e.target.value) || 45)}
                    className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-sm"
                  />
                </label>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-sm">
                  Personal AI API Key {config?.masked_api_key ? `(Saved: ${config.masked_api_key})` : "(Optional)"}
                </span>
                <div className="flex flex-wrap gap-gutter-sm">
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="Paste DeepSeek or Gemini key..."
                    className="flex-1 min-w-[200px] rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-sm"
                  />
                  <button
                    type="button"
                    onClick={onVerifyKey}
                    disabled={busy.key}
                    className="inline-flex items-center justify-center gap-1.5 px-gutter-lg py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:border-brand-violet disabled:opacity-70"
                  >
                    {busy.key && <Spinner className="w-3.5 h-3.5" />}
                    <span>{busy.key ? "Verifying..." : "Verify Key"}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. Account, Plan & Diagnostics */}
      <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md soft-card">
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-title-lg">Account &amp; Plan</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              X Session: {status?.is_logged_in ? status.linked_username || "Connected" : "Not connected"} · Plan:{" "}
              {(status?.plan_tier || "trial").toUpperCase()}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-gutter-sm">
            <button
              type="button"
              onClick={onOpenConnect}
              className="px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:border-brand-violet"
            >
              Manage X Session
            </button>
            <button
              type="button"
              onClick={onOpenBilling}
              className="px-gutter-lg py-2 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-md"
            >
              Manage Plan
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="px-gutter-lg py-2 rounded-full border border-light-error/40 text-light-error dark:text-dark-error font-label text-label-md hover:bg-light-error-container/50"
            >
              Sign out
            </button>
          </div>
        </div>

        <div className="pt-gutter-sm border-t border-light-outline-variant dark:border-dark-outline-variant">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
          >
            {showLogs ? "Hide activity diagnostics" : `Show activity diagnostics (${logs.length})`}
          </button>
          {showLogs && (
            <div className="mt-gutter-sm max-h-48 overflow-y-auto rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md font-mono text-mono-xs space-y-1">
              {logs.length === 0 ? (
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  No recent events recorded.
                </p>
              ) : (
                logs.slice(0, 20).map((l, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                      [{l.level}]
                    </span>
                    <span className="break-words">{l.message}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
