"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  AgentStatus,
  AnalyticsData,
  RadarTopic,
  SwarmAgentItem,
  TweetItem,
} from "@/types/studio";
import Spinner from "@/components/Spinner";

interface StudioDashboardViewProps {
  status: AgentStatus | null;
  analytics: AnalyticsData | null;
  pending: TweetItem[];
  scanning: boolean;
  refreshingBrief: boolean;
  togglingAgent: boolean;
  onScan: () => void;
  onToggleAgent: () => void;
  onRefreshBrief: () => void;
  onGoQueue: () => void;
  onGoSwarm: () => void;
  onOpenConnect: () => void;
  onDraftFromTopic: (topic: RadarTopic) => Promise<void> | void;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  cachedSwarmAgents?: SwarmAgentItem[];
  onSwarmAgentsLoaded?: (agents: SwarmAgentItem[]) => void;
  cachedRadarTopics?: RadarTopic[];
  onRadarTopicsLoaded?: (topics: RadarTopic[]) => void;
}

const PLAN_QUEUE_MAX: Record<string, number> = {
  trial: 6,
  starter: 8,
  pro: 12,
  growth: 20,
};

const PLAN_LABELS: Record<string, string> = {
  trial: "7-day trial",
  starter: "Starter",
  pro: "Creator Pro",
  growth: "Growth",
};

const AGENT_VISUALS: Record<string, { icon: string; bg: string; text: string }> = {
  reply_guy: { icon: "reply", bg: "bg-[#0EA5E9]", text: "text-white" },
  commentator: { icon: "chat_bubble", bg: "bg-brand-violet", text: "text-white" },
  curator: { icon: "auto_awesome", bg: "bg-[#EC4899]", text: "text-white" },
  scout: { icon: "travel_explore", bg: "bg-success", text: "text-white" },
  postman: { icon: "send", bg: "bg-warning", text: "text-on-warning" },
};

function formatCompact(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return "0";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(Math.round(num));
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export default function StudioDashboardView({
  status,
  analytics,
  pending,
  scanning,
  refreshingBrief,
  togglingAgent,
  onScan,
  onToggleAgent,
  onRefreshBrief,
  onGoQueue,
  onGoSwarm,
  onOpenConnect,
  onDraftFromTopic,
  apiFetch,
  cachedSwarmAgents,
  onSwarmAgentsLoaded,
  cachedRadarTopics,
  onRadarTopicsLoaded,
}: StudioDashboardViewProps) {
  const [swarmAgents, setSwarmAgents] = useState<SwarmAgentItem[]>(cachedSwarmAgents || []);
  const [radarTopics, setRadarTopics] = useState<RadarTopic[]>(cachedRadarTopics || []);
  const [draftingRadar, setDraftingRadar] = useState(false);
  const [rangeLabel, setRangeLabel] = useState<"7d" | "30d">("7d");
  const [chartTip, setChartTip] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const hasCachedAgents = Boolean(cachedSwarmAgents && cachedSwarmAgents.length > 0);
    const hasCachedTopics = Boolean(cachedRadarTopics && cachedRadarTopics.length > 0);

    if (hasCachedAgents) {
      setSwarmAgents(cachedSwarmAgents!);
    } else {
      apiFetch("/api/swarm/agents")
        .then(async (res) => {
          if (res.ok && active) {
            const data = await res.json();
            const list = Array.isArray(data.agents) ? data.agents : [];
            setSwarmAgents(list);
            onSwarmAgentsLoaded?.(list);
          }
        })
        .catch(() => {});
    }

    if (hasCachedTopics) {
      setRadarTopics(cachedRadarTopics!);
    } else {
      apiFetch("/api/radar/topics")
        .then(async (res) => {
          if (res.ok && active) {
            const data = await res.json();
            const topics = Array.isArray(data.topics) ? data.topics : [];
            setRadarTopics(topics);
            onRadarTopicsLoaded?.(topics);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [apiFetch, cachedSwarmAgents, cachedRadarTopics, onSwarmAgentsLoaded, onRadarTopicsLoaded]);

  const handleLabel = status?.linked_username
    ? status.linked_username.startsWith("@")
      ? status.linked_username
      : `@${status.linked_username}`
    : "your workspace";

  const planTier = (status?.plan_tier || "trial").toLowerCase();
  const planName = PLAN_LABELS[planTier] || "Creator Pro";
  const queueMax = PLAN_QUEUE_MAX[planTier] || 12;

  const dailyUsed = status?.daily_actions_used ?? analytics?.kpis?.daily_used ?? 0;
  const dailyCap = status?.daily_action_cap ?? analytics?.kpis?.daily_cap ?? 15;
  const hourlyUsed = status?.hourly_actions_used ?? analytics?.kpis?.hourly_used ?? 0;
  const hourlyCap = status?.hourly_action_cap ?? analytics?.kpis?.hourly_cap ?? 6;

  const estReach =
    analytics?.creator_vitals?.estimated_reach ?? analytics?.kpis?.estimated_reach ?? 0;
  const estReachGrowth =
    analytics?.creator_vitals?.estimated_reach_growth ||
    analytics?.kpis?.estimated_reach_growth ||
    "Live telemetry";

  const highUrgencyCount = pending.filter((p) => (p.urgency_score || 0) >= 8).length;
  const healthScore =
    analytics?.creator_vitals?.account_health_score ??
    analytics?.kpis?.account_health_score ??
    96;
  const streakDays =
    analytics?.creator_vitals?.consistency_streak ??
    analytics?.kpis?.consistency_streak ??
    0;
  const healthLabel =
    analytics?.creator_vitals?.account_health_label ||
    analytics?.kpis?.account_health_label ||
    "Natural pacing";

  const learnedCount =
    status?.learned_examples_count ?? analytics?.kpis?.learned_examples_count ?? 0;

  // Build Usage Trends SVG points
  const chartData = useMemo(() => {
    const raw = analytics?.daily_growth || [];
    const slice = rangeLabel === "7d" ? raw.slice(-7) : raw.slice(-14);
    if (slice.length === 0) {
      return {
        labels: ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6"],
        maxVal: 100,
        reachPts: [
          { x: 15, y: 132, label: "Day 1", val: 0 },
          { x: 109, y: 126, label: "Day 2", val: 0 },
          { x: 203, y: 118, label: "Day 3", val: 0 },
          { x: 297, y: 124, label: "Day 4", val: 0 },
          { x: 391, y: 112, label: "Day 5", val: 0 },
          { x: 485, y: 104, label: "Day 6", val: 0 },
        ],
        actionPts: [
          { x: 15, y: 138, label: "Day 1", val: 0 },
          { x: 109, y: 134, label: "Day 2", val: 0 },
          { x: 203, y: 130, label: "Day 3", val: 0 },
          { x: 297, y: 134, label: "Day 4", val: 0 },
          { x: 391, y: 126, label: "Day 5", val: 0 },
          { x: 485, y: 122, label: "Day 6", val: 0 },
        ],
      };
    }

    const padded =
      slice.length === 1
        ? [{ ...slice[0], date: "Earlier", impressions: 0, interactions: 0 }, slice[0]]
        : slice;

    const maxVal = Math.max(
      10,
      ...padded.map((d) => Math.max(d.impressions || 0, (d.interactions || 0) * 10, d.published || 0))
    );
    const n = padded.length;
    const reachPts = padded.map((d, idx) => {
      const x = 15 + (idx / Math.max(1, n - 1)) * 470;
      const ratio = (d.impressions || 0) / maxVal;
      const y = 142 - ratio * 124;
      const lbl = d.date.length >= 10 ? d.date.slice(5) : d.date;
      return { x, y, label: lbl, val: d.impressions || 0 };
    });
    const actionPts = padded.map((d, idx) => {
      const x = 15 + (idx / Math.max(1, n - 1)) * 470;
      const actVal = (d.interactions || 0) * 10 || d.published || 0;
      const ratio = actVal / maxVal;
      const y = 142 - ratio * 124;
      const lbl = d.date.length >= 10 ? d.date.slice(5) : d.date;
      return { x, y, label: lbl, val: d.interactions || d.published || 0 };
    });

    return {
      labels: padded.map((d) => (d.date.length >= 10 ? d.date.slice(5) : d.date)),
      maxVal,
      reachPts,
      actionPts,
    };
  }, [analytics, rangeLabel]);

  const defaultTip = chartData.reachPts.length
    ? `${chartData.reachPts[chartData.reachPts.length - 1].label} · ${chartData.reachPts[
        chartData.reachPts.length - 1
      ].val.toLocaleString()} reach`
    : "No activity yet";

  // Build Format Performance bars
  const formatBars = useMemo(() => {
    const mix = analytics?.content_mix || [];
    const lookup = (keys: string[]) =>
      mix
        .filter((m) => keys.some((k) => (m.key || m.label).toLowerCase().includes(k)))
        .reduce((sum, m) => sum + (m.count || 0), 0);

    const replies = lookup(["reply", "comment"]);
    const posts = lookup(["original", "post"]);
    const threads = lookup(["thread"]);
    const curator = lookup(["like", "repost", "quote", "curat"]);

    const items = [
      { label: "Replies", count: replies, striped: false },
      { label: "Posts", count: posts, striped: false },
      { label: "Threads", count: threads, striped: true },
      { label: "Curator", count: curator, striped: false },
    ];
    const maxCount = Math.max(1, ...items.map((i) => i.count));
    return items.map((i) => ({
      ...i,
      heightPx: Math.max(20, Math.round((i.count / maxCount) * 136)),
    }));
  }, [analytics]);

  const activeSwarmCount = swarmAgents.filter((a) => a.is_enabled).length;
  const displayedAgents = useMemo(() => {
    if (!swarmAgents.length) return [];
    const sorted = [...swarmAgents].sort((a, b) => Number(b.is_enabled) - Number(a.is_enabled));
    return sorted.slice(0, 3);
  }, [swarmAgents]);

  const topRadar = radarTopics[0] || null;

  const handleDraftRadar = async () => {
    if (!topRadar || draftingRadar) return;
    setDraftingRadar(true);
    try {
      await onDraftFromTopic(topRadar);
    } finally {
      setDraftingRadar(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-xl">
      {/* Title Row */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
            Dashboard
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Welcome back! Here&apos;s what&apos;s happening with {handleLabel} today.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={onToggleAgent}
            disabled={togglingAgent}
            className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:-translate-y-0.5 transition-all disabled:opacity-75"
          >
            {togglingAgent ? (
              <Spinner className="w-3 h-3 text-brand-violet" />
            ) : (
              <span
                className={`w-2 h-2 rounded-full ${
                  status?.is_active ? "bg-success animate-pulse" : "bg-warning"
                }`}
              />
            )}
            <span>{togglingAgent ? "Updating..." : status?.is_active ? "Studio Active" : "Studio Paused"}</span>
          </button>

          <button
            type="button"
            onClick={() => setRangeLabel((r) => (r === "7d" ? "30d" : "7d"))}
            className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-DEFAULT bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:-translate-y-0.5 transition-all"
          >
            <span className="material-symbols-outlined text-[16px]">schedule</span>
            <span>{rangeLabel === "7d" ? "Last 7 days" : "Recent 14d"}</span>
          </button>

          <button
            type="button"
            onClick={onScan}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-gutter-lg py-2 rounded-DEFAULT bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md hover:opacity-95 active:scale-95 transition-all disabled:opacity-75"
          >
            {scanning ? (
              <Spinner className="w-3.5 h-3.5" />
            ) : (
              <span className="material-symbols-outlined text-[16px]">radar</span>
            )}
            <span>{scanning ? "Scanning..." : "Scan Feed Now"}</span>
          </button>
        </div>
      </div>

      {/* Calm X-connection banner if disconnected */}
      {status && !status.is_logged_in && (
        <div className="rounded-xl bg-light-primary-container/70 dark:bg-dark-surface-container-high border border-brand-violet/25 px-gutter-xl py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-[20px] text-brand-violet dark:text-dark-primary">
              link
            </span>
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              Connect your X session so Reply Guy, Commentator, and Curator can scan and publish on your behalf.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenConnect}
            className="px-gutter-lg py-1.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-sm"
          >
            Connect X account
          </button>
        </div>
      )}

      {/* 4 KPI CARDS */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter-lg">
        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex items-start justify-between soft-card hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Actions Today
            </span>
            <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {dailyUsed} / {dailyCap}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {hourlyUsed} of {hourlyCap} this hour
            </span>
            <span className="font-label text-label-sm text-light-on-secondary-container dark:text-dark-secondary">
              ↗ {planName} pace
            </span>
          </div>
          <span className="w-10 h-10 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]">bolt</span>
          </span>
        </article>

        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex items-start justify-between soft-card hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Est. Reach (7d)
            </span>
            <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {formatCompact(estReach)}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              System estimate
            </span>
            <span className="font-label text-label-sm text-light-on-secondary-container dark:text-dark-secondary">
              ↗ {estReachGrowth}
            </span>
          </div>
          <span className="w-10 h-10 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]">trending_up</span>
          </span>
        </article>

        <article
          onClick={onGoQueue}
          className="cursor-pointer rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex items-start justify-between soft-card hover:border-brand-violet/60 hover:-translate-y-0.5 transition-all duration-200"
        >
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Drafts Waiting
            </span>
            <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {pending.length}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Max {queueMax} in queue
            </span>
            <span className="font-label text-label-sm text-light-primary dark:text-dark-primary">
              {highUrgencyCount} high urgency
            </span>
          </div>
          <span className="w-10 h-10 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]">inbox</span>
          </span>
        </article>

        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex items-start justify-between soft-card hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Account Health
            </span>
            <span className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {healthScore}%
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {streakDays}-day streak
            </span>
            <span className="font-label text-label-sm text-light-on-secondary-container dark:text-dark-secondary">
              ↗ {healthLabel}
            </span>
          </div>
          <span className="w-10 h-10 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]">favorite</span>
          </span>
        </article>
      </section>

      {/* MIDDLE ROW: USAGE TRENDS + FORMAT PERFORMANCE */}
      <section className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-gutter-lg">
        {/* Usage Trends */}
        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md soft-card relative">
          <header className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Usage Trends
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Estimated reach and actions over recent days
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-mono text-mono-xs tabular-nums">
              {chartTip || defaultTip}
            </span>
          </header>

          <div className="grid grid-cols-[42px_1fr] gap-gutter-sm items-end pt-gutter-sm">
            <div className="h-44 flex flex-col justify-between text-right font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums pr-1">
              <span>{formatCompact(chartData.maxVal)}</span>
              <span>{formatCompact(chartData.maxVal * 0.75)}</span>
              <span>{formatCompact(chartData.maxVal * 0.5)}</span>
              <span>{formatCompact(chartData.maxVal * 0.25)}</span>
              <span>0</span>
            </div>
            <div className="h-44 relative">
              <svg viewBox="0 0 500 160" className="w-full h-full overflow-visible">
                <path
                  d={buildSmoothPath(chartData.reachPts)}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d={buildSmoothPath(chartData.actionPts)}
                  fill="none"
                  stroke="#7C3AED"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                {chartData.reachPts.map((pt, i) => (
                  <circle
                    key={`r-${i}`}
                    cx={pt.x}
                    cy={pt.y}
                    r="4.5"
                    fill="#10B981"
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setChartTip(`${pt.label} · ${pt.val.toLocaleString()} reach`)
                    }
                  />
                ))}
                {chartData.actionPts.map((pt, i) => (
                  <circle
                    key={`a-${i}`}
                    cx={pt.x}
                    cy={pt.y}
                    r="4"
                    fill="#7C3AED"
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setChartTip(`${pt.label} · ${pt.val.toLocaleString()} actions`)
                    }
                  />
                ))}
              </svg>
            </div>
          </div>

          <div className="grid grid-cols-[42px_1fr] gap-gutter-sm">
            <span />
            <div className="flex items-center justify-between font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant px-2">
              {chartData.labels.map((lbl, idx) => (
                <span key={`${lbl}-${idx}`}>{lbl}</span>
              ))}
            </div>
          </div>
        </article>

        {/* Format Performance */}
        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col justify-between gap-gutter-md soft-card">
          <header>
            <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
              Format Performance
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Engagement by content type
            </p>
          </header>
          <div className="h-44 flex items-end justify-around gap-gutter-lg pt-gutter-md">
            {formatBars.map((bar) => (
              <div key={bar.label} className="flex flex-col items-center gap-gutter-xs flex-1">
                <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  {bar.count}
                </span>
                <div
                  style={{ height: `${bar.heightPx}px` }}
                  className={`w-11 rounded-t-md bg-brand-violet hover:opacity-90 transition-all ${
                    bar.striped ? "striped-bar" : ""
                  }`}
                />
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {bar.label}
                </span>
              </div>
            ))}
          </div>
        </article>
      </section>

      {/* BOTTOM ROW: LIVE SWARM AGENTS + STRATEGY BRIEF & VOICE */}
      <section className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-gutter-lg">
        {/* Live Swarm Agents */}
        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md soft-card">
          <header className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Live Swarm Agents
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {activeSwarmCount} active · Serialized on 1 X session
              </p>
            </div>
            <button
              type="button"
              onClick={onGoSwarm}
              className="px-gutter-md py-1.5 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:-translate-y-0.5 transition-all"
            >
              Manage Swarm
            </button>
          </header>

          <div className="flex flex-col gap-gutter-sm">
            {displayedAgents.length > 0 ? (
              displayedAgents.map((agent) => {
                const vis = AGENT_VISUALS[agent.agent_name] || AGENT_VISUALS.commentator;
                return (
                  <div
                    key={agent.agent_name}
                    onClick={onGoSwarm}
                    className="cursor-pointer rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex items-center justify-between gap-gutter-md hover:border-brand-violet/50 transition-colors"
                  >
                    <div className="flex items-center gap-gutter-md min-w-0">
                      <span
                        className={`w-9 h-9 rounded-DEFAULT ${vis.bg} ${vis.text} flex items-center justify-center shrink-0`}
                      >
                        <span className="material-symbols-outlined text-[18px]">{vis.icon}</span>
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="font-headline text-title-md truncate">
                          {agent.display_name}
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                          {agent.last_summary || agent.role_summary}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-label text-label-sm shrink-0 ${
                        agent.is_enabled
                          ? "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                          : "bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      }`}
                    >
                      {agent.is_enabled ? (agent.status === "running" ? "Running" : "Idle") : "Paused"}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex items-center justify-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Spinner className="w-4 h-4 text-brand-violet" />
                <p className="font-body text-body-sm">
                  Loading Swarm worker status...
                </p>
              </div>
            )}
          </div>
        </article>

        {/* Strategy Brief & Voice */}
        <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col justify-between gap-gutter-md soft-card">
          <header className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                  Strategy Brief &amp; Voice
                </h2>
                <button
                  type="button"
                  onClick={onRefreshBrief}
                  disabled={refreshingBrief}
                  title="Refresh AI Strategy Brief"
                  className="w-7 h-7 rounded-full hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  <span
                    className={`material-symbols-outlined text-[16px] ${
                      refreshingBrief ? "animate-spin" : ""
                    }`}
                  >
                    refresh
                  </span>
                </button>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Learned from {learnedCount} edits
              </p>
            </div>
            <span className="w-12 h-12 rounded-full border-4 border-brand-violet flex items-center justify-center font-headline text-label-lg tabular-nums shrink-0">
              {healthScore}%
            </span>
          </header>

          <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-brand-violet dark:text-dark-primary">
              {analytics?.strategy_brief?.headline || "Recommended Focus"}
            </span>
            <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
              {analytics?.strategy_brief?.insight ||
                analytics?.strategy_brief?.recommended_action ||
                "Approve or edit a few replies in your Queue so Voice Memory locks onto your natural tone."}
            </p>
          </div>

          <div className="flex items-center justify-between gap-gutter-sm pt-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {topRadar
                ? `Radar: "${topRadar.title}"`
                : `Niche: ${status?.active_search_query || "Technology"}`}
            </span>
            {topRadar ? (
              <button
                type="button"
                onClick={handleDraftRadar}
                disabled={draftingRadar}
                className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded-full bg-brand-violet text-light-on-primary font-label text-label-sm hover:opacity-95 active:scale-95 transition-all shrink-0 disabled:opacity-70"
              >
                {draftingRadar && <Spinner className="w-3 h-3" />}
                <span>{draftingRadar ? "Drafting..." : "Draft Post"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoQueue}
                className="px-gutter-md py-1.5 rounded-full bg-brand-violet text-light-on-primary font-label text-label-sm hover:opacity-95 active:scale-95 transition-all shrink-0"
              >
                Open Queue
              </button>
            )}
          </div>
        </article>
      </section>
    </div>
  );
}
