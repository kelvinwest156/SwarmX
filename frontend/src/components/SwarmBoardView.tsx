"use client";

import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import SwarmBotModel, { BOT_PROFILES } from "@/components/SwarmBotModel";
import type { SwarmAgentItem, TweetItem } from "@/types/studio";
import Spinner from "@/components/Spinner";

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
  notify: (msg: string, error?: boolean) => void;
  pending?: TweetItem[];
  history?: TweetItem[];
  isXConnected?: boolean;
  searchQuery?: string;
  onQuickApprove?: (tweetId: string) => Promise<void> | void;
  onGoQueue?: () => void;
  cachedAgents?: SwarmAgentItem[];
  onAgentsUpdated?: (agents: SwarmAgentItem[]) => void;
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

function getPriorityMeta(maxTokens: number) {
  if (maxTokens >= 35000) {
    return {
      label: "High Priority",
      cls: "bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container",
    };
  }
  if (maxTokens >= 17500) {
    return {
      label: "Balanced",
      cls: "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container",
    };
  }
  return {
    label: "Light",
    cls: "bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant",
  };
}

function shortCadence(cronExpr: string, cronHuman: string): string {
  if (cronExpr.startsWith("*/15")) return "15m";
  if (cronExpr.startsWith("*/30")) return "30m";
  if (cronExpr.startsWith("*/45")) return "45m";
  if (cronExpr.includes("*/2")) return "2h";
  if (cronExpr.includes("10,18")) return "2x/day";
  return cronHuman.slice(0, 10) || cronExpr;
}

function formatNextRun(iso: string | null, enabled: boolean): string {
  if (!enabled) return "Paused";
  if (!iso) return "Scheduled";
  try {
    const dt = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
    return `Next: ${dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  } catch {
    return "Scheduled";
  }
}

function matchesAgent(item: TweetItem, agentId: string): boolean {
  const act = (item.action_type || "").toLowerCase();
  const metrics = (item.tweet_metrics || "").toLowerCase();
  if (metrics.includes("swarm ·")) {
    if (agentId === "reply_guy") return metrics.includes("reply guy");
    if (agentId === "commentator") return metrics.includes("commentator");
    if (agentId === "curator") return metrics.includes("curator");
    if (agentId === "postman") return metrics.includes("postman");
  }
  if (agentId === "reply_guy") return act === "reply";
  if (agentId === "commentator") return act === "comment" || act === "reply";
  if (agentId === "curator") return act === "like" || act === "repost" || act === "quote";
  if (agentId === "postman") return act === "post" || act === "original" || act === "thread";
  return false;
}

export default function SwarmBoardView({
  apiFetch,
  notify,
  pending = [],
  history = [],
  isXConnected = false,
  searchQuery = "",
  onQuickApprove,
  onGoQueue,
  cachedAgents,
  onAgentsUpdated,
}: SwarmBoardViewProps) {
  const [agents, setAgents] = useState<SwarmAgentItem[]>(cachedAgents || []);
  const [presets, setPresets] = useState<CronPreset[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string>("commentator");
  const [loading, setLoading] = useState(true);
  const [runningAgent, setRunningAgent] = useState(false);
  const [togglingAgent, setTogglingAgent] = useState(false);
  const [activityFilter, setActivityFilter] = useState<"All" | "Queued" | "Done">("All");

  // Token budgets keyed by agent_name (persisted in agent.settings.max_tokens_daily)
  const [tokenBudgets, setTokenBudgets] = useState<Record<string, number>>({});
  const tokenSaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Modals
  const [repoModalOpen, setRepoModalOpen] = useState(false);
  const [cronModalOpen, setCronModalOpen] = useState(false);

  // Knowledge Repo add form
  const [showAddNote, setShowAddNote] = useState(false);
  const [noteTopic, setNoteTopic] = useState("");
  const [noteSummary, setNoteSummary] = useState("");
  const [noteUrl, setNoteUrl] = useState("");
  const [notePinned, setNotePinned] = useState(true);
  const [savingNote, setSavingNote] = useState(false);

  // Schedule modal state
  const [cronDraft, setCronDraft] = useState("");
  const [tzDraft, setTzDraft] = useState("UTC");
  const [vipDraft, setVipDraft] = useState("");
  const [showAdvancedCron, setShowAdvancedCron] = useState(false);
  const [cronPreview, setCronPreview] = useState<CronPreview | null>(null);
  const [savingCron, setSavingCron] = useState(false);

  // 3D Bot Mouse Physics
  const botSvgRef = useRef<SVGSVGElement>(null);
  const [svgTransform, setSvgTransform] = useState<string>(
    "perspective(750px) scale(1) rotateX(0deg) rotateY(0deg)"
  );
  const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
  const [reactClass, setReactClass] = useState<string>("");
  const [reactionPill, setReactionPill] = useState<string | null>(null);
  const pillTimerRef = useRef<NodeJS.Timeout | null>(null);
  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const reactTimerRef = useRef<NodeJS.Timeout | null>(null);
  const longPressRef = useRef(false);

  const loadData = useCallback(async () => {
    try {
      const [agentsRes, kbRes] = await Promise.all([
        apiFetch("/api/swarm/agents"),
        apiFetch("/api/swarm/knowledge?limit=50"),
      ]);
      if (agentsRes.ok) {
        const data = await agentsRes.json();
        const list: SwarmAgentItem[] = data.agents || [];
        setAgents(list);
        onAgentsUpdated?.(list);
        setPresets(data.presets || []);
        const budgets: Record<string, number> = {};
        for (const a of list) {
          const fallback = BOT_PROFILES[a.agent_name]?.defaultMaxTokens || 20000;
          const stored = Number(a.settings?.max_tokens_daily);
          budgets[a.agent_name] = Number.isFinite(stored) && stored >= 5000 ? stored : fallback;
        }
        setTokenBudgets(budgets);
        setSelectedId((prev) =>
          list.length > 0 && !list.some((x) => x.agent_name === prev) ? list[0].agent_name : prev
        );
      }
      if (kbRes.ok) {
        const kbData = await kbRes.json();
        setKnowledge(Array.isArray(kbData) ? kbData : []);
      }
    } catch {
      notify("Failed to load Swarm Board data", true);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify, onAgentsUpdated]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedAgent = useMemo(
    () => agents.find((a) => a.agent_name === selectedId) || agents[0] || null,
    [agents, selectedId]
  );

  const activeProfile = BOT_PROFILES[selectedId] || BOT_PROFILES.commentator;

  const showBotReaction = useCallback((text: string, duration = 1800) => {
    setReactionPill(text);
    if (pillTimerRef.current) clearTimeout(pillTimerRef.current);
    pillTimerRef.current = setTimeout(() => setReactionPill(null), duration);
  }, []);

  const playBotAnim = useCallback((cls: string, ms: number) => {
    setReactClass("");
    requestAnimationFrame(() => {
      setReactClass(cls);
      if (reactTimerRef.current) clearTimeout(reactTimerRef.current);
      if (ms > 0) {
        reactTimerRef.current = setTimeout(() => setReactClass(""), ms);
      }
    });
  }, []);

  const handleRunNow = useCallback(async () => {
    if (!selectedAgent || runningAgent) return;
    setRunningAgent(true);
    try {
      const res = await apiFetch(`/api/swarm/agents/${selectedAgent.agent_name}/run`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        notify(
          `${selectedAgent.display_name} ran: ${
            data.summary || data.message || "Queued on X session."
          }`
        );
        await loadData();
      } else {
        notify(data.detail || `Could not run ${selectedAgent.display_name}`, true);
      }
    } catch {
      notify("Error running Swarm agent", true);
    } finally {
      setRunningAgent(false);
    }
  }, [selectedAgent, runningAgent, apiFetch, notify, loadData]);

  const handleToggleAgent = async () => {
    if (!selectedAgent || togglingAgent) return;
    setTogglingAgent(true);
    try {
      const nextEnabled = !selectedAgent.is_enabled;
      const res = await apiFetch(`/api/swarm/agents/${selectedAgent.agent_name}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_enabled: nextEnabled }),
      });
      if (res.ok) {
        notify(`${selectedAgent.display_name} ${nextEnabled ? "enabled" : "paused"}.`);
        await loadData();
      } else {
        const err = await res.json().catch(() => ({}));
        notify(err.detail || "Could not update agent state", true);
      }
    } catch {
      notify("Failed to toggle agent", true);
    } finally {
      setTogglingAgent(false);
    }
  };

  const handleTokenSliderChange = (newMax: number) => {
    if (!selectedAgent) return;
    const id = selectedAgent.agent_name;
    setTokenBudgets((prev) => ({ ...prev, [id]: newMax }));

    if (tokenSaveTimerRef.current) clearTimeout(tokenSaveTimerRef.current);
    tokenSaveTimerRef.current = setTimeout(async () => {
      try {
        await apiFetch(`/api/swarm/agents/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            settings: { ...(selectedAgent.settings || {}), max_tokens_daily: newMax },
          }),
        });
      } catch {}
    }, 350);
  };

  const openScheduleModal = () => {
    if (!selectedAgent) return;
    setCronDraft(selectedAgent.cron_expr);
    setTzDraft(selectedAgent.timezone || "UTC");
    const vips = Array.isArray(selectedAgent.settings?.vip_accounts)
      ? selectedAgent.settings.vip_accounts
      : [];
    setVipDraft(vips.join(", "));
    setCronPreview(null);
    setShowAdvancedCron(false);
    setCronModalOpen(true);
  };

  const previewCron = async (expr: string, tz: string) => {
    try {
      const res = await apiFetch("/api/swarm/cron/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cron_expr: expr, timezone: tz }),
      });
      if (res.ok) {
        setCronPreview(await res.json());
      }
    } catch {}
  };

  const applySchedule = async (cronExpr: string, tz = tzDraft) => {
    if (!selectedAgent) return;
    setSavingCron(true);
    try {
      const payload: Record<string, unknown> = {
        cron_expr: cronExpr,
        timezone: tz,
      };
      if (selectedAgent.agent_name === "curator") {
        payload.settings = {
          ...(selectedAgent.settings || {}),
          vip_accounts: vipDraft
            .split(",")
            .map((s) => s.trim().replace(/^@/, ""))
            .filter(Boolean),
        };
      }
      const res = await apiFetch(`/api/swarm/agents/${selectedAgent.agent_name}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setCronModalOpen(false);
        notify(`${selectedAgent.display_name} schedule updated.`);
        await loadData();
      } else {
        const err = await res.json().catch(() => ({}));
        notify(err.detail || "Invalid schedule", true);
      }
    } catch {
      notify("Failed to save schedule", true);
    } finally {
      setSavingCron(false);
    }
  };

  const handleTogglePinNote = async (entry: KnowledgeEntry) => {
    try {
      const res = await apiFetch(`/api/swarm/knowledge/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_pinned: !entry.is_pinned }),
      });
      if (res.ok) {
        await loadData();
      }
    } catch {
      notify("Could not update note", true);
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      const res = await apiFetch(`/api/swarm/knowledge/${id}`, { method: "DELETE" });
      if (res.ok) {
        setKnowledge((prev) => prev.filter((k) => k.id !== id));
        notify("Knowledge note removed.");
      }
    } catch {
      notify("Could not remove note", true);
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTopic.trim() || !noteSummary.trim()) return;
    setSavingNote(true);
    try {
      const res = await apiFetch("/api/swarm/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: noteTopic.trim(),
          summary: noteSummary.trim(),
          source_url: noteUrl.trim() || null,
          is_pinned: notePinned,
          relevance_score: 90,
        }),
      });
      if (res.ok) {
        setNoteTopic("");
        setNoteSummary("");
        setNoteUrl("");
        setShowAddNote(false);
        notify("Added note to Knowledge Repo.");
        await loadData();
      } else {
        const err = await res.json().catch(() => ({}));
        notify(err.detail || "Could not add note", true);
      }
    } catch {
      notify("Failed to add note", true);
    } finally {
      setSavingNote(false);
    }
  };

  // Derive real activity items for selected bot
  const botQueuedItems = useMemo(
    () => pending.filter((p) => matchesAgent(p, selectedId)),
    [pending, selectedId]
  );

  const botActivityFeed = useMemo(() => {
    const items: Array<{
      id: string;
      text: string;
      time: string;
      state: "Queued" | "Done" | "Paused" | "Error";
      tweetId?: string;
    }> = [];

    botQueuedItems.slice(0, 2).forEach((q) => {
      const preview = (q.generated_text || q.tweet_text || "Draft ready").slice(0, 48);
      items.push({
        id: `q-${q.tweet_id}`,
        text: preview,
        time: "In Queue",
        state: "Queued",
        tweetId: q.tweet_id,
      });
    });

    if (selectedAgent?.last_error) {
      items.push({
        id: "err",
        text: selectedAgent.last_error.slice(0, 52),
        time: "Attention",
        state: "Error",
      });
    } else if (selectedAgent?.last_summary) {
      items.push({
        id: "sum",
        text: selectedAgent.last_summary,
        time: selectedAgent.last_run_at ? "Last run" : "Ready",
        state: selectedAgent.is_enabled ? "Done" : "Paused",
      });
    }

    history
      .filter((h) => matchesAgent(h, selectedId))
      .slice(0, 2)
      .forEach((h) => {
        items.push({
          id: `h-${h.tweet_id}`,
          text: (h.generated_text || h.tweet_text || h.action_type).slice(0, 48),
          time: h.status,
          state: "Done",
        });
      });

    if (items.length === 0 && selectedAgent) {
      items.push({
        id: "idle",
        text: selectedAgent.role_summary,
        time: selectedAgent.is_enabled ? "Active" : "Paused",
        state: selectedAgent.is_enabled ? "Done" : "Paused",
      });
    }

    return items
      .filter((u) => activityFilter === "All" || u.state === activityFilter)
      .slice(0, 3);
  }, [botQueuedItems, selectedAgent, history, selectedId, activityFilter]);

  // Donut calculations
  const totalMaxTokens = useMemo(
    () =>
      agents.reduce(
        (sum, a) => sum + (tokenBudgets[a.agent_name] || BOT_PROFILES[a.agent_name]?.defaultMaxTokens || 20000),
        0
      ) || 120000,
    [agents, tokenBudgets]
  );

  const selectedMaxTokens =
    tokenBudgets[selectedId] || activeProfile.defaultMaxTokens || 25000;
  const prio = getPriorityMeta(selectedMaxTokens);
  const sliderPct = ((selectedMaxTokens - 5000) / (50000 - 5000)) * 100;

  const filteredKnowledge = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return knowledge;
    return knowledge.filter(
      (k) =>
        k.topic.toLowerCase().includes(q) ||
        k.summary.toLowerCase().includes(q) ||
        k.source_agent.toLowerCase().includes(q)
    );
  }, [knowledge, searchQuery]);

  if (loading && agents.length === 0) {
    return (
      <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col items-center justify-center gap-2.5 soft-card">
        <Spinner className="w-5 h-5 text-brand-violet" />
        <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Loading SwarmX Studio...
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-sm min-w-0">
      {/* TOP AGENT SWITCHER + GLOBAL ACTIONS */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-full bg-light-surface-container/90 dark:bg-dark-surface-container-high/90 backdrop-blur-md border border-light-outline-variant/80 dark:border-dark-outline-variant soft-card">
          {agents.map((a) => {
            const prof = BOT_PROFILES[a.agent_name] || BOT_PROFILES.commentator;
            const active = a.agent_name === selectedId;
            return (
              <button
                key={a.agent_name}
                type="button"
                onClick={() => setSelectedId(a.agent_name)}
                style={
                  active
                    ? {
                        background: `linear-gradient(135deg, ${prof.accent}, ${prof.tabBg})`,
                        color: "#FFFFFF",
                        boxShadow: `0 6px 16px -4px ${prof.glow}`,
                      }
                    : undefined
                }
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-label text-label-md transition-all duration-200 ${
                  active
                    ? "scale-[1.02]"
                    : "text-light-on-surface dark:text-dark-on-surface hover:-translate-y-0.5 hover:bg-light-surface-container-lowest/90 dark:hover:bg-dark-surface-container"
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full transition-all"
                  style={
                    active
                      ? { backgroundColor: "#FFFFFF", boxShadow: "0 0 0 3px rgba(255,255,255,0.28)" }
                      : { backgroundColor: prof.color, boxShadow: `0 0 0 3px ${prof.aura}` }
                  }
                />
                <span>{a.display_name}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-gutter-sm">
          <div className="hidden xl:flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className={`w-2 h-2 rounded-full ${isXConnected ? "bg-success" : "bg-warning"}`} />
            <span>{isXConnected ? "1 X Session" : "X Disconnected"}</span>
          </div>
          <button
            type="button"
            onClick={() => setRepoModalOpen(true)}
            className="px-gutter-lg py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:-translate-y-0.5 transition-all"
          >
            Knowledge Repo ({knowledge.length})
          </button>
          <button
            type="button"
            onClick={handleRunNow}
            disabled={runningAgent}
            className="px-gutter-lg py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md active:scale-95 transition-transform inline-flex items-center gap-1.5 soft-card disabled:opacity-75"
          >
            {runningAgent ? (
              <Spinner className="w-4 h-4" />
            ) : (
              <span className="material-symbols-outlined text-[18px]">play_arrow</span>
            )}
            <span>{runningAgent ? "Running..." : "Run Now"}</span>
          </button>
        </div>
      </div>

      {/* 2-COLUMN STAGE + MODULAR INSPECTOR */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-gutter-md items-stretch">
        {/* CENTER 3D ROBOT STAGE */}
        <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col justify-between overflow-hidden relative min-h-[380px] soft-card">
          <div className="flex items-start justify-between px-gutter-lg pt-gutter-md pb-0 z-10">
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-gutter-sm">
                <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                  {selectedAgent?.display_name || "Commentator"}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                    selectedAgent?.is_enabled
                      ? "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                      : "bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      selectedAgent?.is_enabled ? "bg-success" : "bg-warning"
                    }`}
                  />
                  <span>{selectedAgent?.is_enabled ? "Active" : "Paused"}</span>
                </span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {selectedAgent?.role_summary || "Drafts comments on niche posts"}
              </p>
            </div>
          </div>

          <div
            className="flex-1 relative flex items-center justify-center px-gutter-lg py-2 transition-all duration-300"
            style={{
              background: `radial-gradient(circle at 50% 48%, ${activeProfile.aura} 0%, transparent 66%)`,
            }}
          >
            {/* Floating Reaction Pill */}
            <div
              className={`pointer-events-none transition-all duration-200 absolute top-1 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1 rounded-full bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-high/95 border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface soft-card whitespace-nowrap ${
                reactionPill ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-1"
              }`}
            >
              {reactionPill || "Ready!"}
            </div>

            <SwarmBotModel
              agentId={selectedId}
              reactClass={reactClass}
              svgRef={botSvgRef}
              eyeOffset={eyeOffset}
              svgStyle={{ transform: svgTransform }}
              onMouseEnter={() => {
                setSvgTransform(
                  `perspective(750px) translateY(${activeProfile.hoverY}px) scale(${activeProfile.hoverScale}) rotateZ(${activeProfile.hoverZ}deg)`
                );
                showBotReaction(activeProfile.quip, 1400);
              }}
              onMouseMove={(e) => {
                const el = botSvgRef.current;
                if (!el) return;
                const rect = el.getBoundingClientRect();
                const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
                const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
                setSvgTransform(
                  `perspective(750px) translateY(${activeProfile.hoverY}px) scale(${activeProfile.hoverScale}) rotateZ(${activeProfile.hoverZ}deg) rotateX(${(-ny * activeProfile.tiltX).toFixed(1)}deg) rotateY(${(nx * activeProfile.tiltY).toFixed(1)}deg)`
                );
                setEyeOffset({ x: nx * 7, y: ny * 5 });
              }}
              onMouseLeave={() => {
                if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
                setReactClass("");
                setSvgTransform("perspective(750px) translateY(0px) scale(1) rotateZ(0deg) rotateX(0deg) rotateY(0deg)");
                setEyeOffset({ x: 0, y: 0 });
              }}
              onPointerDown={() => {
                longPressRef.current = false;
                holdTimerRef.current = setTimeout(() => {
                  longPressRef.current = true;
                  setReactClass("bot-react-charge");
                  showBotReaction(activeProfile.holdMsg, 2200);
                  setTimeout(() => {
                    playBotAnim(activeProfile.clickCls, activeProfile.clickMs);
                    void handleRunNow();
                  }, 420);
                }, 450);
              }}
              onPointerUp={() => {
                if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
                if (reactClass === "bot-react-charge") setReactClass("");
              }}
              onClick={() => {
                if (longPressRef.current) {
                  longPressRef.current = false;
                  return;
                }
                playBotAnim(activeProfile.clickCls, activeProfile.clickMs);
                showBotReaction(activeProfile.clickMsg, 1600);
              }}
              onDoubleClick={() => {
                playBotAnim(activeProfile.dblCls, activeProfile.dblMs);
                showBotReaction(activeProfile.dblMsg, 1900);
              }}
            />

            {/* Right-side Stage Action Buttons */}
            <div className="absolute right-4 top-1/2 -translate-y-1/2 flex flex-col gap-gutter-sm">
              <button
                type="button"
                onClick={handleRunNow}
                disabled={runningAgent}
                title="Run Now"
                aria-label="Run agent now"
                className="w-9 h-9 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-brand-violet flex items-center justify-center soft-card transition-colors disabled:opacity-70"
              >
                {runningAgent ? (
                  <Spinner className="w-4 h-4 text-brand-violet" />
                ) : (
                  <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                )}
              </button>
              <button
                type="button"
                onClick={handleToggleAgent}
                title={selectedAgent?.is_enabled ? "Pause agent" : "Enable agent"}
                aria-label="Toggle agent enabled"
                className="w-9 h-9 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-brand-violet flex items-center justify-center soft-card transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">power_settings_new</span>
              </button>
              <button
                type="button"
                onClick={openScheduleModal}
                title="Edit Schedule"
                aria-label="Edit schedule"
                className="w-9 h-9 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-brand-violet flex items-center justify-center soft-card transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">schedule</span>
              </button>
              <button
                type="button"
                onClick={() => setRepoModalOpen(true)}
                title="Knowledge Repo"
                aria-label="Open Knowledge Repo"
                className="w-9 h-9 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-brand-violet flex items-center justify-center soft-card transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">menu_book</span>
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT INTERACTIVE BOT INSPECTOR */}
        <aside className="flex flex-col gap-gutter-xs">
          {/* Live Work Card */}
          <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-sm flex flex-col gap-1.5 soft-card">
            <header className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    selectedAgent?.is_enabled ? "bg-success animate-pulse" : "bg-warning"
                  }`}
                />
                <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Live Work
                </span>
              </div>
              <span className="font-label text-label-sm text-light-on-secondary-container dark:text-dark-secondary tabular-nums">
                {formatNextRun(selectedAgent?.next_run_at || null, Boolean(selectedAgent?.is_enabled))}
              </span>
            </header>
            <div className="grid grid-cols-3 gap-gutter-xs">
              <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-sm py-1.5 flex flex-col">
                <span className="font-headline text-title-md tabular-nums">
                  {selectedAgent?.runs_today ?? 0}
                </span>
                <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Runs Today
                </span>
              </div>
              <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-sm py-1.5 flex flex-col">
                <span className="font-headline text-title-md tabular-nums">
                  {botQueuedItems.length}
                </span>
                <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  In Queue
                </span>
              </div>
              <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-sm py-1.5 flex flex-col">
                <span className="font-title text-title-sm leading-tight pt-0.5 truncate">
                  {selectedAgent
                    ? shortCadence(selectedAgent.cron_expr, selectedAgent.cron_human)
                    : "45m"}
                </span>
                <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Cadence
                </span>
              </div>
            </div>
          </article>

          {/* Activity + Token Allocation Card */}
          <article className="flex-1 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-sm flex flex-col justify-between gap-gutter-xs soft-card">
            {/* Bot Activity */}
            <div className="flex flex-col gap-1.5">
              <header className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {selectedAgent?.display_name || "Agent"} · Activity
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {(["All", "Queued", "Done"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setActivityFilter(f)}
                      className={`px-2 py-0.5 rounded-full font-label text-[11px] transition-colors ${
                        activityFilter === f
                          ? "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                          : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </header>

              <div className="flex flex-col gap-1">
                {botActivityFeed.length > 0 ? (
                  botActivityFeed.map((u, idx) => (
                    <div
                      key={u.id}
                      className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-sm py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: idx === 0 ? activeProfile.color : "#94A3B8" }}
                        />
                        <span className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface truncate">
                          {u.text}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {u.time}
                        </span>
                        {u.state === "Queued" && u.tweetId ? (
                          <button
                            type="button"
                            onClick={() => (onQuickApprove ? onQuickApprove(u.tweetId!) : onGoQueue?.())}
                            className="px-1.5 py-0.5 rounded-full font-label text-[10px] leading-none bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container hover:opacity-85"
                          >
                            Approve
                          </button>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-full font-label text-[10px] leading-none bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {u.state}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low px-gutter-sm py-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center">
                    No {activityFilter.toLowerCase()} items for {selectedAgent?.display_name}.
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60" />

            {/* Token Allocation Donut */}
            <div className="flex flex-col gap-1.5">
              <header className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Token Allocation
                </span>
                <span className={`px-2 py-0.5 rounded-full font-label text-[11px] shrink-0 ${prio.cls}`}>
                  {prio.label}
                </span>
              </header>

              <div className="flex items-center gap-gutter-sm">
                <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90 overflow-visible" aria-label="Bot Token Allocations">
                    <circle cx="60" cy="60" r="44" fill="none" stroke="rgba(128,128,148,0.14)" strokeWidth="13" />
                    {(() => {
                      const r = 44;
                      const C = 2 * Math.PI * r;
                      const gap = 8;
                      let offset = 0;
                      return agents.map((bot) => {
                        const prof = BOT_PROFILES[bot.agent_name] || BOT_PROFILES.commentator;
                        const maxT = tokenBudgets[bot.agent_name] || prof.defaultMaxTokens;
                        const segLen = Math.max(8, (maxT / totalMaxTokens) * C - gap);
                        const dashOffset = -offset;
                        offset += (maxT / totalMaxTokens) * C;
                        const isSel = bot.agent_name === selectedId;
                        return (
                          <circle
                            key={bot.agent_name}
                            cx="60"
                            cy="60"
                            r={r}
                            fill="none"
                            stroke={prof.color}
                            strokeWidth={isSel ? 16 : 12}
                            strokeLinecap="round"
                            strokeDasharray={`${segLen.toFixed(2)} ${(C - segLen).toFixed(2)}`}
                            strokeDashoffset={dashOffset.toFixed(2)}
                            style={{
                              cursor: "pointer",
                              opacity: isSel ? 1 : 0.72,
                              filter: isSel ? `drop-shadow(0 0 6px ${prof.glow})` : "none",
                              transition: "all 260ms cubic-bezier(0.22, 1, 0.36, 1)",
                            }}
                            onClick={() => setSelectedId(bot.agent_name)}
                          >
                            <title>{`${bot.display_name}: ${maxT.toLocaleString()} max tokens`}</title>
                          </circle>
                        );
                      });
                    })()}
                  </svg>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="font-headline text-title-md leading-none tabular-nums">
                      {Math.round(totalMaxTokens / 1000)}k
                    </span>
                    <span className="font-label text-[9px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                      Total
                    </span>
                  </div>
                </div>

                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  {agents.map((bot) => {
                    const prof = BOT_PROFILES[bot.agent_name] || BOT_PROFILES.commentator;
                    const maxT = tokenBudgets[bot.agent_name] || prof.defaultMaxTokens;
                    const isSel = bot.agent_name === selectedId;
                    return (
                      <button
                        key={bot.agent_name}
                        type="button"
                        onClick={() => setSelectedId(bot.agent_name)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg font-label text-[11px] transition-all ${
                          isSel
                            ? "bg-light-surface-container-low dark:bg-dark-surface-container-high ring-1 ring-light-outline-variant dark:ring-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-semibold"
                            : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: prof.color }} />
                          <span className="truncate">{bot.display_name}</span>
                        </span>
                        <span className="font-mono text-[10px] opacity-80 tabular-nums shrink-0">
                          {Math.round(maxT / 1000)}k
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Token Limit Slider */}
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-[11px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {selectedAgent?.display_name || "Agent"} Limit
                  </span>
                  <div className="flex items-baseline gap-1 shrink-0">
                    <span className="font-title text-label-lg tabular-nums">
                      {(selectedAgent?.tokens_today ?? 0).toLocaleString()}
                    </span>
                    <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      / {selectedMaxTokens.toLocaleString()}
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={5000}
                  max={50000}
                  step={2500}
                  value={selectedMaxTokens}
                  onChange={(e) => handleTokenSliderChange(Number(e.target.value))}
                  aria-label="Adjust max daily tokens for this bot"
                  className="token-slider w-full"
                  style={
                    {
                      "--slider-accent": activeProfile.color,
                      background: `linear-gradient(to right, ${activeProfile.color} 0%, ${activeProfile.accent} ${sliderPct}%, rgba(128,128,148,0.22) ${sliderPct}%, rgba(128,128,148,0.22) 100%)`,
                    } as React.CSSProperties
                  }
                />
                <div className="flex items-center justify-between font-label text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span>5k</span>
                  <span>25k</span>
                  <span>50k</span>
                </div>
              </div>
            </div>
          </article>
        </aside>
      </div>

      {/* KNOWLEDGE REPO MODAL */}
      {repoModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setRepoModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-xl soft-card modal-pop overflow-hidden my-auto"
          >
            <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
              <div>
                <h2 className="font-headline text-title-lg">Knowledge Repo</h2>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Scout notes &amp; manual pins for Postman
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddNote((v) => !v)}
                  className="px-gutter-md py-1.5 rounded-full bg-brand-violet text-light-on-primary font-label text-label-sm"
                >
                  {showAddNote ? "Cancel" : "+ Add Note"}
                </button>
                <button
                  type="button"
                  onClick={() => setRepoModalOpen(false)}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </header>

            <div className="p-gutter-xl flex flex-col gap-gutter-sm max-h-[65vh] overflow-y-auto">
              {showAddNote && (
                <form
                  onSubmit={handleCreateNote}
                  className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-brand-violet/30 p-gutter-md flex flex-col gap-gutter-sm mb-2"
                >
                  <input
                    type="text"
                    required
                    value={noteTopic}
                    onChange={(e) => setNoteTopic(e.target.value)}
                    placeholder="Topic or headline..."
                    className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-body-sm"
                  />
                  <textarea
                    rows={3}
                    required
                    value={noteSummary}
                    onChange={(e) => setNoteSummary(e.target.value)}
                    placeholder="Key facts or insight Postman can write about..."
                    className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-body-sm"
                  />
                  <input
                    type="url"
                    value={noteUrl}
                    onChange={(e) => setNoteUrl(e.target.value)}
                    placeholder="Optional source URL..."
                    className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-body-sm"
                  />
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-1.5 font-label text-label-sm">
                      <input
                        type="checkbox"
                        checked={notePinned}
                        onChange={(e) => setNotePinned(e.target.checked)}
                        className="rounded text-brand-violet"
                      />
                      <span>Pin forever (prevent auto-expiry)</span>
                    </label>
                    <button
                      type="submit"
                      disabled={savingNote}
                      className="inline-flex items-center justify-center gap-1.5 px-gutter-lg py-1.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-sm disabled:opacity-75"
                    >
                      {savingNote && <Spinner className="w-3 h-3" />}
                      <span>{savingNote ? "Saving..." : "Save Note"}</span>
                    </button>
                  </div>
                </form>
              )}

              {filteredKnowledge.length === 0 ? (
                <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-xl text-center">
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No Knowledge Repo notes yet. Run Scout or add a manual note for Postman.
                  </p>
                </div>
              ) : (
                filteredKnowledge.map((entry) => (
                  <article
                    key={entry.id}
                    className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex items-start justify-between gap-gutter-md"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-headline text-title-md">{entry.topic}</span>
                        <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {entry.source_agent} · Score {entry.relevance_score}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                        {entry.summary}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePinNote(entry)}
                        className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                          entry.is_pinned
                            ? "bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container"
                            : "bg-light-surface-container dark:bg-dark-surface-container-high"
                        }`}
                      >
                        {entry.is_pinned ? "Pinned" : "Pin"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(entry.id)}
                        aria-label="Delete note"
                        className="w-7 h-7 rounded-full hover:bg-light-error-container text-light-on-surface-variant hover:text-light-error flex items-center justify-center"
                      >
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* EDIT SCHEDULE MODAL */}
      {cronModalOpen && selectedAgent && (
        <div
          className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setCronModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-md soft-card modal-pop overflow-hidden"
          >
            <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
              <div>
                <h2 className="font-headline text-title-lg">
                  {selectedAgent.display_name} Schedule
                </h2>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Choose how often this bot runs
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCronModalOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </header>

            <div className="p-gutter-xl flex flex-col gap-gutter-md">
              <div className="grid grid-cols-3 gap-gutter-sm">
                {[
                  { label: "Frequent", sub: "Every 15 min", cron: "*/15 * * * *" },
                  { label: "Normal", sub: "Every 45 min", cron: "*/45 * * * *" },
                  { label: "Light", sub: "Every 2 hrs", cron: "0 */2 * * *" },
                ].map((opt) => {
                  const active = selectedAgent.cron_expr === opt.cron;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={savingCron}
                      onClick={() => applySchedule(opt.cron)}
                      className={`py-2.5 px-2 rounded-xl border font-label text-label-md flex flex-col items-center gap-0.5 transition-all ${
                        active
                          ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet"
                          : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant hover:border-brand-violet"
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {opt.sub}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedAgent.agent_name === "curator" && (
                <div className="flex flex-col gap-1">
                  <label className="font-label text-label-sm">VIP X Handles</label>
                  <input
                    type="text"
                    value={vipDraft}
                    onChange={(e) => setVipDraft(e.target.value)}
                    placeholder="@levelsio, @karpathy"
                    className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-body-sm"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowAdvancedCron((v) => !v)}
                className="self-start font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
              >
                {showAdvancedCron ? "Hide custom cron" : "Advanced: custom 5-field cron & timezone"}
              </button>

              {showAdvancedCron && (
                <div className="flex flex-col gap-gutter-sm rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md">
                  <div className="grid grid-cols-2 gap-gutter-sm">
                    <input
                      type="text"
                      value={cronDraft}
                      onChange={(e) => setCronDraft(e.target.value)}
                      placeholder="*/30 * * * *"
                      className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 font-mono text-mono-xs"
                    />
                    <select
                      value={tzDraft}
                      onChange={(e) => setTzDraft(e.target.value)}
                      className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1.5 text-body-sm"
                    >
                      {COMMON_TIMEZONES.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                  {presets.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {presets.slice(0, 4).map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setCronDraft(p.cron);
                            void previewCron(p.cron, tzDraft);
                          }}
                          className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[11px]"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => previewCron(cronDraft, tzDraft)}
                      className="px-3 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      disabled={savingCron}
                      onClick={() => applySchedule(cronDraft, tzDraft)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-full bg-brand-violet text-light-on-primary font-label text-label-sm disabled:opacity-75"
                    >
                      {savingCron && <Spinner className="w-3 h-3" />}
                      <span>{savingCron ? "Saving..." : "Save Cron"}</span>
                    </button>
                  </div>
                  {cronPreview && (
                    <p
                      className={`text-body-sm ${
                        cronPreview.valid
                          ? "text-light-on-secondary-container dark:text-dark-secondary"
                          : "text-light-error dark:text-dark-error"
                      }`}
                    >
                      {cronPreview.valid
                        ? `${cronPreview.human_description}${
                            cronPreview.next_runs?.[0] ? ` · Next: ${cronPreview.next_runs[0]}` : ""
                          }`
                        : cronPreview.error || "Invalid cron expression"}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
