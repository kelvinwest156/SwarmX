"use client";

import React, { useState } from "react";
import { buildApiUrl } from "@/lib/api";

interface ExtensionSetupGuideProps {
  onUseFailover: () => void;
  compact?: boolean;
}

const STEPS = [
  {
    title: "Download & unzip",
    detail: "Click Download Extension (.zip) below and extract the folder.",
  },
  {
    title: "Open Extensions",
    detail: "Paste chrome://extensions in a new tab (works in Chrome, Edge, or Brave).",
  },
  {
    title: "Load unpacked",
    detail: "Turn on Developer mode (top-right), click Load unpacked, and pick the extracted folder.",
  },
  {
    title: "Refresh & connect",
    detail: "Come back here, refresh the page, and click Open X Sign-in Window.",
  },
];

export default function ExtensionSetupGuide({
  onUseFailover,
  compact = false,
}: ExtensionSetupGuideProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleCopyExtensionsUrl = async () => {
    try {
      await navigator.clipboard.writeText("chrome://extensions");
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts
    }
  };

  return (
    <div
      className={`rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant ${
        compact ? "p-gutter-md" : "p-gutter-lg"
      } flex flex-col gap-gutter-sm`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-title text-title-sm">1-Minute Setup: SwarmX Connect</p>
        <button
          type="button"
          onClick={handleCopyExtensionsUrl}
          className="px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[11px] hover:border-brand-violet transition-colors"
          title="Copy chrome://extensions"
        >
          {copiedUrl ? "Copied!" : "Copy chrome://extensions"}
        </button>
      </div>

      <ol className="space-y-2 pt-0.5">
        {STEPS.map((s, idx) => (
          <li key={s.title} className="flex items-start gap-2.5">
            <span className="w-5 h-5 rounded-full bg-brand-violet/15 text-brand-violet dark:text-dark-primary font-label text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              {idx + 1}
            </span>
            <div className="font-body text-body-sm leading-snug">
              <span className="font-medium text-light-on-surface dark:text-dark-on-surface">
                {s.title}:{" "}
              </span>
              <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {s.detail}
              </span>
            </div>
          </li>
        ))}
      </ol>

      <div className={`flex ${compact ? "flex-col" : "flex-wrap"} items-stretch sm:items-center gap-gutter-sm pt-1`}>
        <a
          href={buildApiUrl("/api/browser/extension.zip")}
          download="swarmx-connect-extension.zip"
          className="px-gutter-lg py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md inline-flex items-center justify-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[16px]">download</span>
          <span>Download Extension (.zip)</span>
        </a>
        <button
          type="button"
          onClick={onUseFailover}
          className="px-gutter-md py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md text-center"
        >
          Use Failover: Paste Token →
        </button>
      </div>

      <p className="font-body text-[12px] text-light-on-surface-variant/80 dark:text-dark-on-surface-variant/80">
        On mobile? Connect once on desktop Chrome/Edge, or tap <strong>Use Failover: Paste Token</strong>.
      </p>
    </div>
  );
}
