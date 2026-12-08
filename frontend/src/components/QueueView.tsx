"use client";

import React, { useMemo, useState } from "react";
import type { AgentStatus, TweetItem } from "@/types/studio";
import Spinner from "@/components/Spinner";

interface QueueViewProps {
  pending: TweetItem[];
  drafts: Record<string, string>;
  setDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  variantSel: Record<string, string>;
  setVariantSel: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  likeOverrides: Record<string, boolean>;
  setLikeOverrides: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  queueSort: "urgency" | "newest";
  setQueueSort: React.Dispatch<React.SetStateAction<"urgency" | "newest">>;
  busy: Record<string, boolean>;
  creating: string | null;
  status: AgentStatus | null;
  userName?: string | null;
  searchQuery?: string;
  onApprove: (id: string, random: boolean, defaultLike?: boolean) => Promise<void> | void;
  onSkip: (id: string) => Promise<void> | void;
  onRegenerate: (id: string) => Promise<void> | void;
  onGenerateAngles: (id: string) => Promise<void> | void;
  onCreateOriginal: (mode: "auto" | "post" | "thread", topic?: string) => Promise<void> | void;
  onClearStale: () => Promise<void> | void;
  onClearAll: () => Promise<void> | void;
  createModalOpen: boolean;
  setCreateModalOpen: (open: boolean) => void;
  createSeedTopic?: string;
  setCreateSeedTopic?: (val: string) => void;
}

const PLAN_QUEUE_MAX: Record<string, number> = {
  trial: 6,
  starter: 8,
  pro: 12,
  growth: 20,
};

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

function formatTimeAgo(iso?: string | null): string {
  if (!iso) return "Just now";
  const dt = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  const diffMin = Math.max(0, Math.round((Date.now() - dt.getTime()) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.round(diffMin / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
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
  if (act === "thread") {
    const parts = (item.generated_text || "")
      .split(/\n?---\n?/)
      .filter((p) => p.trim()).length;
    return `Thread (${Math.max(1, parts)} parts)`;
  }
  if (act === "original") return "Original Post";
  if (act === "quote") return "Quote";
  if (act === "repost") return "Repost";
  if (act === "like") return "Like";
  return "Reply";
}

function parseVariants(raw?: string | null): Record<string, string> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {}
  return null;
}

function getInitials(name?: string | null): string {
  const clean = (name || "AR").replace(/^@/, "").trim();
  return clean.slice(0, 2).toUpperCase() || "AR";
}

export default function QueueView({
  pending,
  drafts,
  setDrafts,
  variantSel,
  setVariantSel,
  likeOverrides,
  setLikeOverrides,
  queueSort,
  setQueueSort,
  busy,
  creating,
  status,
  userName,
  searchQuery = "",
  onApprove,
  onSkip,
  onRegenerate,
  onGenerateAngles,
  onCreateOriginal,
  onClearStale,
  onClearAll,
  createModalOpen,
  setCreateModalOpen,
  createSeedTopic = "",
  setCreateSeedTopic,
}: QueueViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<"auto" | "post" | "thread">("auto");
  const [localTopic, setLocalTopic] = useState("");

  const creatorName = userName || status?.linked_username || "Creator";
  const creatorHandle = status?.linked_username
    ? status.linked_username.startsWith("@")
      ? status.linked_username
      : `@${status.linked_username}`
    : "@creator";
  const creatorInitials = getInitials(creatorName);
  const planTier = (status?.plan_tier || "trial").toLowerCase();
  const queueMax = PLAN_QUEUE_MAX[planTier] || 12;

  const sortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = pending.filter((item) => {
      if (!q) return true;
      return (
        (item.generated_text || "").toLowerCase().includes(q) ||
        (item.tweet_text || "").toLowerCase().includes(q) ||
        (item.tweet_author || "").toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      if (queueSort === "urgency") {
        const diff = (b.urgency_score || 0) - (a.urgency_score || 0);
        if (diff !== 0) return diff;
      }
      return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    });
  }, [pending, queueSort, searchQuery]);

  const activeItem = useMemo(
    () => pending.find((p) => p.tweet_id === selectedId) || null,
    [pending, selectedId]
  );

  const activeDraftText = activeItem
    ? drafts[activeItem.tweet_id] ?? activeItem.generated_text ?? ""
    : "";

  const activeVariants = activeItem ? parseVariants(activeItem.variants_json) : null;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const seed = (setCreateSeedTopic ? createSeedTopic : localTopic).trim();
    await onCreateOriginal(createMode, seed || undefined);
    if (setCreateSeedTopic) setCreateSeedTopic("");
    else setLocalTopic("");
    setCreateModalOpen(false);
  };

  return (
    <div className="flex flex-col gap-gutter-xl min-w-0">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h1 className="font-headline text-headline-lg">Approval Queue</h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {pending.length} {pending.length === 1 ? "draft" : "drafts"} waiting · max {queueMax} on{" "}
            {planTier === "trial" ? "Trial" : planTier === "starter" ? "Starter" : planTier === "growth" ? "Growth" : "Creator Pro"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => setQueueSort((s) => (s === "urgency" ? "newest" : "urgency"))}
            className="px-gutter-lg py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:-translate-y-0.5 transition-all"
          >
            Sort: {queueSort === "urgency" ? "Urgency" : "Newest"}
          </button>

          {pending.length > 0 && (
            <>
              <button
                type="button"
                onClick={onClearStale}
                disabled={busy.clear_stale}
                className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-brand-violet transition-colors disabled:opacity-70"
              >
                {busy.clear_stale && <Spinner className="w-3 h-3" />}
                <span>{busy.clear_stale ? "Clearing..." : "Clear Stale"}</span>
              </button>
              <button
                type="button"
                onClick={onClearAll}
                disabled={busy.clear_all}
                className="inline-flex items-center gap-1.5 px-gutter-md py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-light-error hover:text-light-error transition-colors disabled:opacity-70"
              >
                {busy.clear_all && <Spinner className="w-3 h-3" />}
                <span>{busy.clear_all ? "Dismissing..." : "Clear All"}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="px-gutter-lg py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md active:scale-95 transition-transform"
          >
            + Create Draft
          </button>
        </div>
      </div>

      {/* Queue List */}
      <section className="flex flex-col gap-gutter-lg max-w-4xl w-full mx-auto">
        {sortedItems.length === 0 ? (
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl text-center soft-card">
            <span className="material-symbols-outlined text-[32px] text-brand-violet dark:text-dark-primary mb-2">
              task_alt
            </span>
            <h2 className="font-headline text-title-lg">Queue is clear</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              All drafts have been reviewed. Create a new draft or scan your niche feed.
            </p>
          </div>
        ) : (
          sortedItems.map((item) => {
            const text = drafts[item.tweet_id] ?? item.generated_text ?? "";
            const actType = (item.action_type || "").toLowerCase();
            const isOriginal = actType === "original" || actType === "thread";
            const urgency = item.urgency_score ?? 7;
            const urgencyTone =
              urgency >= 9
                ? "bg-error/10 text-light-error dark:text-dark-error"
                : urgency >= 8
                ? "bg-warning/15 text-on-warning dark:text-warning"
                : "bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary";
            const targetAuthor = item.tweet_author
              ? item.tweet_author.startsWith("@")
                ? item.tweet_author
                : `@${item.tweet_author}`
              : "@creator";
            const typeLabel = getTypeLabel(item);
            const agentLabel = getAgentBadge(item.action_type);
            const isPosting = Boolean(busy[`p_${item.tweet_id}`]);

            return (
              <article
                key={item.tweet_id}
                onClick={() => setSelectedId(item.tweet_id)}
                className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-md cursor-pointer hover:border-brand-violet/60 hover:-translate-y-0.5 transition-all soft-card"
              >
                {/* Parent Tweet Context or Original Source */}
                {!isOriginal ? (
                  <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md flex items-start gap-gutter-md">
                    <div className="w-7 h-7 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {getInitials(targetAuthor)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-body-sm">
                        <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {targetAuthor}
                        </span>
                        {item.tweet_url && (
                          <a
                            href={item.tweet_url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-label text-label-sm text-brand-violet dark:text-dark-primary hover:underline"
                          >
                            <span>View on X</span>
                            <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                          </a>
                        )}
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                        {item.tweet_text || "Referenced conversation on X"}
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

                {/* Main Draft Row */}
                <div className="flex items-start gap-gutter-md">
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary font-headline font-bold text-title-md flex items-center justify-center shrink-0 relative">
                    {creatorInitials}
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-center">
                      <span className="w-2.5 h-2.5 rounded-full bg-success" />
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col gap-gutter-sm">
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-headline text-title-md font-bold text-light-on-surface dark:text-dark-on-surface truncate">
                          {creatorName}
                        </span>
                        <span
                          className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary"
                          title="SwarmX Verified Agent"
                        >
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
                          {typeLabel}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full ${urgencyTone} font-label text-label-sm`}>
                          Urgency {urgency}/10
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

                    <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface leading-relaxed">
                      {renderFormattedTweet(text)}
                    </p>

                    <div className="pt-gutter-sm mt-gutter-xs border-t border-light-outline-variant/70 dark:border-dark-outline-variant/70 flex flex-wrap items-center justify-between gap-gutter-md">
                      <div className="flex items-center gap-gutter-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Agent">
                          <span className="material-symbols-outlined text-[16px] text-brand-violet dark:text-dark-primary">
                            smart_toy
                          </span>
                          {agentLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-mono-xs" title="Character Count">
                          <span className="material-symbols-outlined text-[16px]">text_fields</span>
                          {text.length}/280
                        </span>
                        {item.status === "scheduled" && (
                          <span className="inline-flex items-center gap-1 font-mono text-mono-xs text-brand-violet dark:text-dark-primary">
                            <span className="material-symbols-outlined text-[16px]">schedule</span>
                            Scheduled
                          </span>
                        )}
                      </div>

                      <div
                        className="flex items-center gap-gutter-sm shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedId(item.tweet_id)}
                          className="px-gutter-md py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant hover:border-brand-violet font-label text-label-md transition-colors"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onSkip(item.tweet_id)}
                          className="px-gutter-md py-1.5 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-md active:scale-95 transition-transform"
                        >
                          Skip
                        </button>
                        <button
                          type="button"
                          disabled={isPosting}
                          onClick={() => onApprove(item.tweet_id, false, Boolean(item.should_like))}
                          className="inline-flex items-center justify-center gap-1.5 px-gutter-lg py-1.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md active:scale-95 transition-transform disabled:opacity-70"
                        >
                          {isPosting && <Spinner className="w-3.5 h-3.5" />}
                          <span>{isPosting ? "Posting..." : "Post Now"}</span>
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

      {/* DRAFT DETAIL MODAL */}
      {activeItem && (
        <div
          className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-2xl soft-card modal-pop my-auto"
          >
            <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
              <div className="flex items-center gap-gutter-sm flex-wrap">
                <h2 className="font-headline text-title-lg font-bold">
                  Review {getTypeLabel(activeItem)}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-label text-label-sm">
                  {getTypeLabel(activeItem)}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-error/10 text-light-error dark:text-dark-error font-label text-label-sm">
                  Urgency {activeItem.urgency_score ?? 7}/10
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </header>

            <div className="p-gutter-xl flex flex-col">
              {/* Parent Context Row */}
              <div className="flex items-stretch gap-gutter-md">
                <div className="flex flex-col items-center shrink-0">
                  <div className="w-10 h-10 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-highest text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-mono-xs font-bold flex items-center justify-center">
                    {activeItem.tweet_author ? getInitials(activeItem.tweet_author) : "KR"}
                  </div>
                  <div className="w-0.5 flex-1 bg-light-outline-variant dark:bg-dark-outline-variant my-1.5 min-h-[24px]" />
                </div>
                <div className="flex-1 min-w-0 pb-gutter-lg">
                  <div className="flex items-center gap-1.5">
                    <span className="font-headline text-title-md font-bold">
                      {activeItem.tweet_author || "Knowledge Repo"}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                    {activeItem.tweet_text || "Original SwarmX composition"}
                  </p>
                </div>
              </div>

              {/* Composer Row */}
              <div className="flex items-start gap-gutter-md">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary font-headline font-bold text-title-md flex items-center justify-center shrink-0 relative">
                  {creatorInitials}
                  <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-center">
                    <span className="w-2 h-2 rounded-full bg-success" />
                  </span>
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
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Drafted by{" "}
                      <span className="text-brand-violet dark:text-dark-primary font-medium">
                        {getAgentBadge(activeItem.action_type)}
                      </span>
                    </span>
                  </div>

                  <textarea
                    rows={5}
                    value={activeDraftText}
                    onChange={(e) =>
                      setDrafts((p) => ({ ...p, [activeItem.tweet_id]: e.target.value }))
                    }
                    className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant focus:outline-none focus:border-brand-violet p-gutter-md font-body text-body-md leading-relaxed resize-y"
                  />

                  {/* Angles + Actions + Char Count */}
                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 font-label text-label-sm text-brand-violet dark:text-dark-primary mr-1">
                        <span className="material-symbols-outlined text-[15px]">auto_awesome</span>
                        Angles:
                      </span>
                      {activeVariants ? (
                        Object.entries(activeVariants).map(([key, val]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setVariantSel((p) => ({ ...p, [activeItem.tweet_id]: key }));
                              setDrafts((p) => ({ ...p, [activeItem.tweet_id]: val }));
                            }}
                            className={`px-2.5 py-1 rounded-full font-label text-label-sm transition-colors capitalize ${
                              variantSel[activeItem.tweet_id] === key
                                ? "bg-brand-violet text-light-on-primary"
                                : "bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-primary-container dark:hover:bg-dark-surface-container-highest"
                            }`}
                          >
                            {key}
                          </button>
                        ))
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busy[`v_${activeItem.tweet_id}`])}
                          onClick={() => onGenerateAngles(activeItem.tweet_id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high hover:bg-light-primary-container dark:hover:bg-dark-surface-container-highest font-label text-label-sm transition-colors disabled:opacity-70"
                        >
                          {busy[`v_${activeItem.tweet_id}`] && <Spinner className="w-3 h-3" />}
                          <span>{busy[`v_${activeItem.tweet_id}`] ? "Generating..." : "Generate 3 Angles"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(busy[`r_${activeItem.tweet_id}`])}
                        onClick={() => onRegenerate(activeItem.tweet_id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-brand-violet disabled:opacity-70"
                      >
                        {busy[`r_${activeItem.tweet_id}`] && <Spinner className="w-3 h-3" />}
                        <span>{busy[`r_${activeItem.tweet_id}`] ? "Rewriting..." : "Rewrite"}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-gutter-md">
                      <span className="inline-flex items-center gap-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        <span className="w-1.5 h-1.5 rounded-full bg-success" />
                        Voice Memory learns
                      </span>
                      <span
                        className={`font-mono text-mono-xs px-2 py-0.5 rounded-full ${
                          activeDraftText.length > 280 && activeItem.action_type !== "thread"
                            ? "bg-error/15 text-light-error dark:text-dark-error"
                            : activeDraftText.length > 240 && activeItem.action_type !== "thread"
                            ? "bg-warning/15 text-on-warning dark:text-warning"
                            : "bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        }`}
                      >
                        {activeDraftText.length}/280
                      </span>
                    </div>
                  </div>

                  {activeItem.tweet_author && (
                    <label className="inline-flex items-center gap-2 font-label text-label-sm pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          likeOverrides[activeItem.tweet_id] !== undefined
                            ? likeOverrides[activeItem.tweet_id]
                            : Boolean(activeItem.should_like)
                        }
                        onChange={(e) =>
                          setLikeOverrides((p) => ({
                            ...p,
                            [activeItem.tweet_id]: e.target.checked,
                          }))
                        }
                        className="rounded text-brand-violet"
                      />
                      <span>Also like parent post</span>
                    </label>
                  )}
                </div>
              </div>
            </div>

            <footer className="flex items-center justify-between px-gutter-xl py-gutter-lg border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container-low/50 rounded-b-xl">
              <button
                type="button"
                onClick={async () => {
                  const id = activeItem.tweet_id;
                  setSelectedId(null);
                  await onSkip(id);
                }}
                className="px-gutter-lg py-2 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high font-label text-label-md active:scale-95 transition-transform"
              >
                Skip
              </button>
              <div className="flex items-center gap-gutter-sm">
                <button
                  type="button"
                  disabled={Boolean(busy[`s_${activeItem.tweet_id}`])}
                  onClick={async () => {
                    const id = activeItem.tweet_id;
                    const like = Boolean(activeItem.should_like);
                    setSelectedId(null);
                    await onApprove(id, true, like);
                  }}
                  className="inline-flex items-center gap-1.5 px-gutter-lg py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container font-label text-label-md hover:border-brand-violet active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[16px]">schedule</span>
                  <span>Schedule</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy[`p_${activeItem.tweet_id}`])}
                  onClick={async () => {
                    const id = activeItem.tweet_id;
                    const like = Boolean(activeItem.should_like);
                    setSelectedId(null);
                    await onApprove(id, false, like);
                  }}
                  className="inline-flex items-center gap-1.5 px-gutter-xl py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md active:scale-95 transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]">send</span>
                  <span>Post Now</span>
                </button>
              </div>
            </footer>
          </div>
        </div>
      )}

      {/* CREATE DRAFT MODAL */}
      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setCreateModalOpen(false)}
        >
          <form
            onSubmit={handleCreateSubmit}
            onClick={(e) => e.stopPropagation()}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-md soft-card modal-pop overflow-hidden"
          >
            <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2 className="font-headline text-title-lg">Create Draft</h2>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </header>
            <div className="p-gutter-xl flex flex-col gap-gutter-md">
              <select
                value={createMode}
                onChange={(e) => setCreateMode(e.target.value as "auto" | "post" | "thread")}
                className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-2 text-body-md"
              >
                <option value="auto">Smart Auto (AI chooses)</option>
                <option value="post">Original Post</option>
                <option value="thread">Thread</option>
              </select>
              <input
                type="text"
                value={setCreateSeedTopic ? createSeedTopic : localTopic}
                onChange={(e) =>
                  setCreateSeedTopic ? setCreateSeedTopic(e.target.value) : setLocalTopic(e.target.value)
                }
                placeholder="Optional angle or topic..."
                className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-2 text-body-md"
              />
              <button
                type="submit"
                disabled={creating !== null}
                className="w-full py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg active:scale-95 transition-transform inline-flex items-center justify-center gap-1.5 disabled:opacity-75"
              >
                {creating !== null && <Spinner className="w-4 h-4" />}
                <span>{creating ? "Creating..." : "Create"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
