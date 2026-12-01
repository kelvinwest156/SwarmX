"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Bot,
  Play,
  Pin,
  Trash2,
  Plus,
  Clock,
  Sparkles,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  ExternalLink,
} from "lucide-react";

interface SwarmAgent {
  agent_name: string;
  display_name: string;
  role_summary: string;
  is_enabled: boolean;
  cron_expr: string;
  cron_human: string;
  timezone: string;
  settings: Record<string, any>;
  status: string;
  last_run_at: string | null;
  next_run_at: string | null;
  last_summary: string | null;
  last_error: string | null;
  runs_today: number;
  tokens_today: number;
  cost_usd_today: number;
}

interface CronPreset {
  label: string;
  cron: string;
}

interface KnowledgeEntry {
  id: number;
  source_agent: string;
  topic: string;
  summary: string;
  key_facts: string[];
  source_url: string | null;
  suggested_query: string | null;
  relevance_score: number;
  is_pinned: boolean;
  used_by_postman: boolean;
  created_at: string;
}

interface CronPreview {
  valid: boolean;
  error?: string | null;
  human_description: string;
  next_runs: string[];
}

interface SwarmBoardViewProps {
  apiFetch: (path: string, init?: RequestInit) => Promise<Response>;
  notify: (msg: string, type?: "ok" | "err") => void;
}

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Africa/Lagos",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
];

const STATUS_BADGE: Record<string, string> = {
  idle: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50",
  running: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/50",
  paused: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-[#222] dark:text-[#A3A3A3] dark:border-[#333]",
  error: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50",
};

export default function SwarmBoardView({ apiFetch, notify }: SwarmBoardViewProps) {
  const [agents, setAgents] = useState<SwarmAgent[]>([]);
  const [presets, setPresets] = useState<CronPreset[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAgent, setBusyAgent] = useState<Record<string, boolean>>({});
  const [cronDrafts, setCronDrafts] = useState<Record<string, string>>({});
  const [tzDrafts, setTzDrafts] = useState<Record<string, string>>({});
  const [vipDraft, setVipDraft] = useState("");
  const [cronPreviews, setCronPreviews] = useState<Record<string, CronPreview>>({});

  // Add Note modal/form state
  const [showAddNote, setShowAddNote] = useState(false);
  const [noteTopic, setNoteTopic] = useState("");
  const [noteSummary, setNoteSummary] = useState("");
  const [noteUrl, setNoteUrl] = useState("");
  const [notePinned, setNotePinned] = useState(true);
  const [savingNote, setSavingNote] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [agentsRes, kbRes] = await Promise.all([
        apiFetch("/api/swarm/agents"),
        apiFetch("/api/swarm/knowledge?limit=50"),
      ]);
      if (agentsRes.ok) {
        const data = await agentsRes.json();
        const list: SwarmAgent[] = data.agents || [];
        setAgents(list);
        setPresets(data.presets || []);
        const nextCrons: Record<string, string> = {};
        const nextTzs: Record<string, string> = {};
        for (const a of list) {
          nextCrons[a.agent_name] = a.cron_expr;
          nextTzs[a.agent_name] = a.timezone || "UTC";
          if (a.agent_name === "curator") {
            const vips = Array.isArray(a.settings?.vip_accounts) ? a.settings.vip_accounts : [];
            setVipDraft(vips.join(", "));
          }
        }
        setCronDrafts(nextCrons);
        setTzDrafts(nextTzs);
      }
      if (kbRes.ok) {
        const kbData = await kbRes.json();
        setKnowledge(Array.isArray(kbData) ? kbData : []);
      }
    } catch {
      notify("Failed to load Swarm Board data", "err");
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const previewCron = async (agentName: string, cronExpr: string, tz: string) => {
    try {
      const res = await apiFetch("/api/swarm/cron/preview", {
        method: "POST",
        body: JSON.stringify({ cron_expr: cronExpr, timezone: tz }),
      });
      if (res.ok) {
        const data: CronPreview = await res.json();
        setCronPreviews((prev) => ({ ...prev, [agentName]: data }));
      }
    } catch {
      // ignore transient preview error
    }
  };

  const patchAgent = async (
    agentName: string,
    payload: Record<string, any>,
    successMsg?: string
  ) => {
    setBusyAgent((prev) => ({ ...prev, [agentName]: true }));
    try {
      const res = await apiFetch(`/api/swarm/agents/${agentName}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify(err.detail || "Failed to update agent", "err");
        return;
      }
      if (successMsg) notify(successMsg, "ok");
      await loadData();
    } finally {
      setBusyAgent((prev) => ({ ...prev, [agentName]: false }));
    }
  };

  const runAgentNow = async (agentName: string) => {
    setBusyAgent((prev) => ({ ...prev, [agentName]: true }));
    try {
      const res = await apiFetch(`/api/swarm/agents/${agentName}/run`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify(data.detail || "Failed to run agent", "err");
      } else if (data.status === "error") {
        notify(data.error || "Agent run encountered an error", "err");
      } else {
        notify(data.summary || data.message || `${agentName} finished`, "ok");
      }
      await loadData();
    } finally {
      setBusyAgent((prev) => ({ ...prev, [agentName]: false }));
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTopic.trim() || !noteSummary.trim()) return;
    setSavingNote(true);
    try {
      const res = await apiFetch("/api/swarm/knowledge", {
        method: "POST",
        body: JSON.stringify({
          topic: noteTopic.trim(),
          summary: noteSummary.trim(),
          source_url: noteUrl.trim() || null,
          is_pinned: notePinned,
          relevance_score: 90,
        }),
      });
      if (res.ok) {
        notify("Added note to Knowledge Repo", "ok");
        setNoteTopic("");
        setNoteSummary("");
        setNoteUrl("");
        setShowAddNote(false);
        await loadData();
      } else {
        notify("Failed to add note", "err");
      }
    } finally {
      setSavingNote(false);
    }
  };

  const togglePinNote = async (entry: KnowledgeEntry) => {
    const res = await apiFetch(`/api/swarm/knowledge/${entry.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_pinned: !entry.is_pinned }),
    });
    if (res.ok) {
      notify(entry.is_pinned ? "Unpinned note" : "Pinned note for Postman", "ok");
      await loadData();
    }
  };

  const deleteNote = async (id: number) => {
    const res = await apiFetch(`/api/swarm/knowledge/${id}`, { method: "DELETE" });
    if (res.ok) {
      notify("Deleted note", "ok");
      await loadData();
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-slate-500 dark:text-[#A3A3A3]">
        Loading Swarm Board...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Bot className="w-5 h-5 text-indigo-500" />
            Specialist Agent Swarm
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#A3A3A3] mt-0.5">
            5 specialist agents sharing your single isolated X browser. Set custom 5-field cron schedules (minimum 15m interval).
          </p>
        </div>
        <button
          onClick={loadData}
          className="btn !h-8 !px-3 text-xs border border-slate-200 dark:border-[#2E2E2E] bg-white dark:bg-[#181818] hover:bg-slate-50 dark:hover:bg-[#222] flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* 5 Agent Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {agents.map((agent) => {
          const isBusy = Boolean(busyAgent[agent.agent_name]);
          const cronVal = cronDrafts[agent.agent_name] ?? agent.cron_expr;
          const tzVal = tzDrafts[agent.agent_name] ?? agent.timezone ?? "UTC";
          const preview = cronPreviews[agent.agent_name];
          const isCurator = agent.agent_name === "curator";
          const autoExecute = Boolean(agent.settings?.auto_execute);

          return (
            <div
              key={agent.agent_name}
              className="rounded-xl border border-slate-200/80 dark:border-[#262626] bg-white dark:bg-[#141414] p-4 shadow-xs flex flex-col justify-between gap-3"
            >
              {/* Top Row: Name, Status, Toggle */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {agent.display_name}
                    </h3>
                    <span
                      className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full border capitalize ${
                        STATUS_BADGE[agent.status] || STATUS_BADGE.idle
                      }`}
                    >
                      {agent.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-[#A3A3A3] mt-1">
                    {agent.role_summary}
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={agent.is_enabled}
                    disabled={isBusy}
                    onChange={(e) =>
                      patchAgent(
                        agent.agent_name,
                        { is_enabled: e.target.checked },
                        `${agent.display_name} ${e.target.checked ? "enabled" : "paused"}`
                      )
                    }
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {agent.is_enabled ? "On" : "Off"}
                  </span>
                </label>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 dark:bg-[#1A1A1A] rounded-lg p-2 border border-slate-100 dark:border-[#262626]">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">Runs Today</div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-white">{agent.runs_today}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">Tokens Today</div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-white">
                    {agent.tokens_today.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">Cost Today</div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-white">
                    ${agent.cost_usd_today.toFixed(4)}
                  </div>
                </div>
              </div>

              {/* Curator Auto / Manual Review Switch + VIP Accounts */}
              {isCurator && (
                <div className="rounded-lg border border-indigo-100 dark:border-indigo-900/40 bg-indigo-50/40 dark:bg-indigo-950/20 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                      Curator Execution Mode
                    </span>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        patchAgent(
                          "curator",
                          { settings: { auto_execute: !autoExecute } },
                          !autoExecute
                            ? "Curator switched to Auto-Like mode"
                            : "Curator switched to Manual Review mode"
                        )
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                        autoExecute
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-white dark:bg-[#1E1E1E] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-[#333]"
                      }`}
                    >
                      {autoExecute ? "Auto-Like On" : "Manual Review"}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={vipDraft}
                      onChange={(e) => setVipDraft(e.target.value)}
                      placeholder="VIP @handles (comma-separated, e.g. elonmusk, sama)"
                      className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-white dark:bg-[#141414] text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        const list = vipDraft
                          .split(",")
                          .map((s) => s.trim().replace(/^@/, ""))
                          .filter(Boolean);
                        patchAgent("curator", { settings: { vip_accounts: list } }, "Saved Curator VIP accounts");
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-white text-white dark:text-black hover:opacity-90"
                    >
                      Save VIPs
                    </button>
                  </div>
                </div>
              )}

              {/* Custom 5-Field Cron Editor */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={cronVal}
                      onChange={(e) => {
                        const next = e.target.value;
                        setCronDrafts((prev) => ({ ...prev, [agent.agent_name]: next }));
                        previewCron(agent.agent_name, next, tzVal);
                      }}
                      placeholder="*/45 * * * *"
                      className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-slate-50 dark:bg-[#181818] text-slate-900 dark:text-white"
                    />
                  </div>
                  <select
                    value={tzVal}
                    onChange={(e) => {
                      const nextTz = e.target.value;
                      setTzDrafts((prev) => ({ ...prev, [agent.agent_name]: nextTz }));
                      previewCron(agent.agent_name, cronVal, nextTz);
                    }}
                    className="text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-slate-50 dark:bg-[#181818] text-slate-700 dark:text-slate-200"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isBusy || (preview && !preview.valid)}
                    onClick={() =>
                      patchAgent(
                        agent.agent_name,
                        { cron_expr: cronVal, timezone: tzVal },
                        `Saved schedule for ${agent.display_name}`
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>

                {/* Preset Pills */}
                <div className="flex flex-wrap gap-1">
                  {presets.slice(0, 5).map((p) => (
                    <button
                      key={p.cron}
                      type="button"
                      onClick={() => {
                        setCronDrafts((prev) => ({ ...prev, [agent.agent_name]: p.cron }));
                        previewCron(agent.agent_name, p.cron, tzVal);
                      }}
                      className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#202020] text-slate-600 dark:text-[#A3A3A3] hover:bg-slate-200 dark:hover:bg-[#2A2A2A]"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {/* Live Cron Preview / Validation */}
                {preview ? (
                  preview.valid ? (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>{preview.human_description}</span>
                    </div>
                  ) : (
                    <div className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{preview.error}</span>
                    </div>
                  )
                ) : (
                  <div className="text-[11px] text-slate-500 dark:text-[#A3A3A3]">
                    Schedule: {agent.cron_human}
                  </div>
                )}
              </div>

              {/* Last Run Summary / Error + Run Now */}
              <div className="pt-2 border-t border-slate-100 dark:border-[#242424] flex items-center justify-between gap-2">
                <div className="text-[11px] text-slate-500 dark:text-[#A3A3A3] truncate">
                  {agent.last_error ? (
                    <span className="text-rose-500">{agent.last_error}</span>
                  ) : agent.last_summary ? (
                    agent.last_summary
                  ) : (
                    "No runs yet."
                  )}
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => runAgentNow(agent.agent_name)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-slate-200 dark:border-[#2E2E2E] hover:bg-slate-50 dark:hover:bg-[#202020] text-slate-800 dark:text-white disabled:opacity-50"
                >
                  <Play className="w-3 h-3" />
                  <span>{isBusy ? "Running..." : "Run Now"}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Shared Knowledge Repo Panel */}
      <section className="rounded-xl border border-slate-200/80 dark:border-[#262626] bg-white dark:bg-[#141414] p-4 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-amber-500" />
              Shared Knowledge Repo ({knowledge.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-[#A3A3A3]">
              Scout saves live trends here. Postman reads fresh or pinned notes to draft original posts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddNote((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-white text-white dark:text-black hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Note</span>
          </button>
        </div>

        {showAddNote && (
          <form
            onSubmit={handleAddNote}
            className="rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-slate-50 dark:bg-[#1A1A1A] p-3 space-y-2.5"
          >
            <input
              type="text"
              required
              value={noteTopic}
              onChange={(e) => setNoteTopic(e.target.value)}
              placeholder="Topic or headline (e.g., Why vertical AI agents beat generic wrappers)"
              className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-white dark:bg-[#141414] text-slate-900 dark:text-white"
            />
            <textarea
              required
              rows={3}
              value={noteSummary}
              onChange={(e) => setNoteSummary(e.target.value)}
              placeholder="Key insight, stats, or angle for Postman to write about..."
              className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-white dark:bg-[#141414] text-slate-900 dark:text-white"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="url"
                value={noteUrl}
                onChange={(e) => setNoteUrl(e.target.value)}
                placeholder="Optional source URL"
                className="flex-1 min-w-[200px] text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2E2E2E] bg-white dark:bg-[#141414] text-slate-900 dark:text-white"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={notePinned}
                  onChange={(e) => setNotePinned(e.target.checked)}
                />
                Pin for Postman
              </label>
              <button
                type="submit"
                disabled={savingNote}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingNote ? "Saving..." : "Save Note"}
              </button>
            </div>
          </form>
        )}

        {knowledge.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-[#A3A3A3]">
            Knowledge Repo is empty. Click <strong>Run Now</strong> on Scout or <strong>Add Note</strong> above.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#242424]">
            {knowledge.map((entry) => (
              <div key={entry.id} className="py-3 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {entry.topic}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#222] text-slate-600 dark:text-[#A3A3A3] uppercase">
                      {entry.source_agent}
                    </span>
                    {entry.is_pinned && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                        Pinned
                      </span>
                    )}
                    {entry.used_by_postman && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/50 flex items-center gap-1">
                        <Sparkles className="w-2.5 h-2.5" />
                        Used by Postman
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#B3B3B3]">{entry.summary}</p>
                  {entry.source_url && (
                    <a
                      href={entry.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Source
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => togglePinNote(entry)}
                    title={entry.is_pinned ? "Unpin" : "Pin for Postman"}
                    className={`p-1.5 rounded-lg border transition-colors ${
                      entry.is_pinned
                        ? "border-amber-300 bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:border-amber-800"
                        : "border-slate-200 dark:border-[#2E2E2E] text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteNote(entry.id)}
                    title="Delete note"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2E2E2E] text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
