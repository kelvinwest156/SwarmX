"use client";

import React, { useMemo, useState } from "react";
import type { AgentStatus, AnalyticsData, TweetItem } from "@/types/studio";

interface HistoryViewProps {
  history: TweetItem[];
  analytics: AnalyticsData | null;
  status: AgentStatus | null;
  userName?: string | null;
  searchQuery?: string;
  onReuseAngle: (topicSeed: string) => void;
}

function renderFormattedTweet(text: string): React.ReactNode {
  const lines = text.split("\n");
  return lines.map((line, lIdx) => {
    const tokens = line.split(/(#[a-zA-Z0-9_]+)/g);
    return (
      <React.Fragment key={lIdx}>
        {tokens.map((tok, tIdx) =>
          /^#[a-zA-Z0-9_]+$/.test(tok) ? (
            <span key={tIdx} className="text-brand-violet dark:text-dark-primary font-medium">
              {tok}
            </span>
          ) : (
            <React.Fragment key={tIdx}>{tok}</React.Fragment>
          )
        )}
        {lIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

function parseTweetMetrics(metricsStr?: string | null) {
  if (!metricsStr) return { replies: 0, reposts: 0, likes: 0, impressions: "—" };
  const extract = (rx: RegExp) => {
    const m = metricsStr.match(rx);
    return m ? Number(m[1]) || 0 : 0;
  };
  const likes = extract(/(\d+)\s*like/i);
  const replies = extract(/(\d+)\s*repl/i);
  const reposts = extract(/(\d+)\s*(?:repost|retweet)/i);
  const impMatch = metricsStr.match(/([\d\.]+[KkMm]?)\s*(?:imp|view)/i);
  const impressions = impMatch ? impMatch[1] : likes > 0 ? `${Math.max(1, likes * 32)}` : "—";
  return { replies, reposts, likes, impressions };
}

function formatTimeAgo(iso?: string | null): string {
  if (!iso) return "Recently";
  const dt = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  const diffMin = Math.max(0, Math.round((Date.now() - dt.getTime()) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.round(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? "Yesterday" : `${days}d ago`;
}

function getAgentBadge(actionType: string): string {
  const act = (actionType || "").toLowerCase();
  if (act === "reply") return "Reply Guy";
  if (act === "comment") return "Commentator";
  if (act === "like" || act === "repost" || act === "quote") return "Curator";
  return "Postman";
}

function getTypeLabel(item: TweetItem): string {
  const act = (item.action_type || "").toLowerCase();
  if (act === "thread") return "Thread";
  if (act === "original") return "Original Post";
  if (act === "quote") return "Quote";
  if (act === "repost") return "Repost";
  if (act === "like") return "Like";
  return "Reply";
}

function getStatusLabel(status: string): string {
  const s = (status || "").toLowerCase();
  if (s === "posted") return "Posted";
  if (s === "scheduled") return "Scheduled";
  if (s === "dispatching") return "Dispatching";
  if (s === "failed") return "Failed";
  return "Skipped";
}

function getInitials(name?: string | null): string {
  const clean = (name || "AR").replace(/^@/, "").trim();
  return clean.slice(0, 2).toUpperCase() || "AR";
}

export default function HistoryView({
  history,
  analytics,
  status,
  userName,
  searchQuery = "",
  onReuseAngle,
}: HistoryViewProps) {
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [selectedItem, setSelectedItem] = useState<TweetItem | null>(null);

  const creatorName = userName || status?.linked_username || "Creator";
  const creatorHandle = status?.linked_username
    ? status.linked_username.startsWith("@")
      ? status.linked_username
      : `@${status.linked_username}`
    : "@creator";
  const creatorInitials = getInitials(creatorName);

  const postedCount = history.filter((h) => h.status === "posted").length;
  const estImpressions =
    analytics?.creator_vitals?.estimated_reach ?? analytics?.kpis?.estimated_reach ?? 0;
  const healthScore =
    analytics?.creator_vitals?.account_health_score ??
    analytics?.kpis?.account_health_score ??
    96;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      const statusLbl = getStatusLabel(item.status);
      const typeLbl = getTypeLabel(item);
      const matchesFilter =
        activeFilter === "all" ||
        statusLbl === activeFilter ||
        typeLbl.startsWith(activeFilter);
      const matchesQuery =
        !q ||
        (item.generated_text || "").toLowerCase().includes(q) ||
        (item.tweet_text || "").toLowerCase().includes(q) ||
        (item.tweet_author || "").toLowerCase().includes(q) ||
        getAgentBadge(item.action_type).toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [history, activeFilter, searchQuery]);

  const filterButtons = [
    { key: "all", label: "All" },
    { key: "Posted", label: "Posted" },
    { key: "Reply", label: "Replies" },
    { key: "Thread", label: "Threads" },
    { key: "Skipped", label: "Skipped" },
  ];

  return (
    <div className="flex flex-col gap-gutter-xl min-w-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Post History</h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {postedCount} posts published ·{" "}
            {estImpressions >= 1000
              ? `${(estImpressions / 1000).toFixed(1)}K`
              : estImpressions}{" "}
            est. impressions · {healthScore}% Voice Memory match
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs" role="tablist" aria-label="Filter history">
          {filterButtons.map((btn) => {
            const isAct = activeFilter === btn.key;
            return (
              <button
                key={btn.key}
                type="button"
                onClick={() => setActiveFilter(btn.key)}
                className={`px-gutter-lg py-1.5 rounded-full font-label text-label-md transition-all ${
                  isAct
                    ? "bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary"
                    : "bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-brand-violet"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* History List */}
      <section className="flex flex-col gap-gutter-lg max-w-4xl w-full mx-auto">
        {filtered.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl text-center soft-card">
            <span className="material-symbols-outlined text-[32px] text-brand-violet dark:text-dark-primary mb-2">
              history
            </span>
            <h2 className="font-headline text-title-lg">No matching posts</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              Try another filter or search term.
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const actType = (item.action_type || "").toLowerCase();
            const isOriginal = actType === "original" || actType === "thread";
            const statusLbl = getStatusLabel(item.status);
            const isPosted = statusLbl === "Posted";
            const statusTone = isPosted
              ? "bg-success/15 text-light-secondary dark:text-dark-secondary"
              : statusLbl === "Failed"
              ? "bg-error/15 text-light-error dark:text-dark-error"
              : "bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant";
            const targetAuthor = item.tweet_author
              ? item.tweet_author.startsWith("@")
                ? item.tweet_author
                : `@${item.tweet_author}`
              : "@creator";
            const metrics = parseTweetMetrics(item.tweet_metrics);
            const body = item.generated_text || item.tweet_text || "(No body)";

            return (
              <article
                key={item.tweet_id}
                onClick={() => setSelectedItem(item)}
                className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md cursor-pointer hover:border-brand-violet/60 hover:-translate-y-0.5 transition-all soft-card"
              >
                {!isOriginal ? (
                  <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md flex items-start gap-gutter-md">
                    <div className="w-7 h-7 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {getInitials(targetAuthor)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-body-sm">
                        <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {targetAuthor}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                        {item.tweet_text || "Original post on X"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-gutter-sm px-1 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary">
                      menu_book
                    </span>
                    <span className="font-label text-label-sm">
                      {item.tweet_text || "Original SwarmX composition"}
                    </span>
                  </div>
                )}

                <div className="flex items-start gap-gutter-md">
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary font-headline font-bold text-title-md flex items-center justify-center shrink-0 relative">
                    {creatorInitials}
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-center">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          isPosted ? "bg-success" : "bg-light-outline"
                        }`}
                      />
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col gap-gutter-sm">
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-headline text-title-md font-bold truncate">
                          {creatorName}
                        </span>
                        <span className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary">
                          verified
                        </span>
                        <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {creatorHandle}
                        </span>
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">·</span>
                        <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {formatTimeAgo(item.timestamp)}
                        </span>
                      </div>

                      <div className="flex items-center gap-gutter-xs shrink-0">
                        <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-label text-label-sm">
                          {getTypeLabel(item)}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full ${statusTone} font-label text-label-sm`}>
                          {statusLbl}
                        </span>
                      </div>
                    </div>

                    {!isOriginal && (
                      <div className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant -mt-1">
                        Replying to{" "}
                        <span className="text-brand-violet dark:text-dark-primary font-medium">
                          {targetAuthor}
                        </span>
                      </div>
                    )}

                    <p className="font-body text-body-md leading-relaxed">
                      {renderFormattedTweet(body)}
                    </p>

                    <div className="pt-gutter-sm mt-gutter-xs border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70 flex flex-wrap items-center justify-between gap-gutter-md">
                      <div className="flex flex-wrap items-center gap-gutter-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Agent">
                          <span className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary">
                            smart_toy
                          </span>
                          {getAgentBadge(item.action_type)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Replies">
                          <span className="material-symbols-outlined text-[16px]">chat_bubble_outline</span>
                          {metrics.replies}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Reposts">
                          <span className="material-symbols-outlined text-[16px]">repeat</span>
                          {metrics.reposts}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Likes">
                          <span className="material-symbols-outlined text-[16px]">favorite_border</span>
                          {metrics.likes}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Impressions">
                          <span className="material-symbols-outlined text-[16px]">bar_chart</span>
                          {metrics.impressions}
                        </span>
                      </div>

                      <div
                        className="flex items-center gap-gutter-sm shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onReuseAngle(body.slice(0, 120))}
                          className="px-gutter-md py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant hover:border-brand-violet font-label text-label-md transition-colors"
                        >
                          Reuse Angle
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="px-gutter-lg py-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-md active:scale-95 transition-transform"
                        >
                          Inspect
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* HISTORY INSPECT MODAL */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-2xl soft-card modal-pop my-auto"
          >
            <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
              <div className="flex items-center gap-gutter-sm flex-wrap">
                <h2 className="font-headline text-title-lg font-bold">
                  {selectedItem.status === "posted" ? "Published Post" : `${getStatusLabel(selectedItem.status)} Draft`}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-label text-label-sm">
                  {getTypeLabel(selectedItem)}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-success/15 text-light-secondary dark:text-dark-secondary font-label text-label-sm">
                  {getStatusLabel(selectedItem.status)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </header>

            <div className="p-gutter-xl flex flex-col">
              <div className="flex items-stretch gap-gutter-md">
                <div className="flex flex-col items-center shrink-0">
                  <div className="w-10 h-10 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-mono-xs font-bold flex items-center justify-center">
                    {selectedItem.tweet_author ? getInitials(selectedItem.tweet_author) : "KR"}
                  </div>
                  <div className="w-0.5 flex-1 bg-light-outline-variant dark:bg-dark-outline-variant my-1.5 min-h-[24px]" />
                </div>
                <div className="flex-1 min-w-0 pb-gutter-lg">
                  <div className="flex items-center gap-1.5">
                    <span className="font-headline text-title-md font-bold">
                      {selectedItem.tweet_author || "Knowledge Repo"}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                    {selectedItem.tweet_text || "Original SwarmX composition"}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-gutter-md">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary font-headline font-bold text-title-md flex items-center justify-center shrink-0">
                  {creatorInitials}
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="font-headline text-title-md font-bold">{creatorName}</span>
                      <span className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary">
                        verified
                      </span>
                      <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {creatorHandle}
                      </span>
                    </div>
                    <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {formatTimeAgo(selectedItem.timestamp)}
                    </span>
                  </div>

                  <p className="font-body text-body-md leading-relaxed">
                    {renderFormattedTweet(selectedItem.generated_text || selectedItem.tweet_text || "")}
                  </p>

                  {selectedItem.error_message && (
                    <div className="rounded-lg bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container p-gutter-sm text-body-sm">
                      {selectedItem.error_message}
                    </div>
                  )}

                  {(() => {
                    const m = parseTweetMetrics(selectedItem.tweet_metrics);
                    return (
                      <div className="grid grid-cols-4 gap-gutter-sm pt-gutter-md mt-gutter-xs border-t border-light-outline-variant dark:border-dark-outline-variant">
                        {[
                          ["Replies", m.replies],
                          ["Reposts", m.reposts],
                          ["Likes", m.likes],
                          ["Impressions", m.impressions],
                        ].map(([lbl, val]) => (
                          <div
                            key={String(lbl)}
                            className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-gutter-sm text-center"
                          >
                            <div className="font-headline text-title-md font-bold">{val}</div>
                            <div className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                              {lbl}
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            <footer className="flex items-center justify-between px-gutter-xl py-gutter-lg border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container-low/50 rounded-b-xl">
              <span className="inline-flex items-center gap-1.5 font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary">
                  smart_toy
                </span>
                Drafted by {getAgentBadge(selectedItem.action_type)}
              </span>
              <button
                type="button"
                onClick={() => {
                  const seed = (selectedItem.generated_text || selectedItem.tweet_text || "").slice(0, 120);
                  setSelectedItem(null);
                  onReuseAngle(seed);
                }}
                className="inline-flex items-center gap-1.5 px-gutter-lg py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md active:scale-95 transition-transform"
              >
                <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
                <span>Reuse Angle in Queue</span>
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
