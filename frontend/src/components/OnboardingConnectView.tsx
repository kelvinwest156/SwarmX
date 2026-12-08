"use client";

import React, { useState, useEffect, useCallback } from "react";
import Spinner from "@/components/Spinner";
import { buildApiUrl } from "@/lib/api";
import {
  connectViaSwarmXExtension,
  isSwarmXExtensionInstalled,
  subscribeSwarmXExtension,
} from "@/lib/extensionConnect";

interface OnboardingConnectViewProps {
  userEmail?: string | null;
  userName?: string | null;
  tenantId?: string;
  planTier?: string;
  trialDaysRemaining?: number | null;
  isLoggedIn: boolean;
  linkedUsername?: string | null;
  supportsInteractiveBrowser?: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onSignOut: () => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onSessionConnected: () => Promise<void> | void;
  onContinueToStudio: () => void;
}

const NICHE_PRESETS = [
  { id: "ai", label: "AI & Machine Learning", kw: ["AI agents", "LLMs", "machine learning", "prompt engineering"] },
  { id: "tech", label: "Tech & Software", kw: ["software engineering", "TypeScript", "web development", "open source"] },
  { id: "saas", label: "SaaS & Startups", kw: ["SaaS", "startups", "indie hackers", "product-led growth"] },
  { id: "marketing", label: "Marketing & Growth", kw: ["content marketing", "SEO", "growth hacking", "personal branding"] },
  { id: "creator", label: "Creator Economy", kw: ["content creation", "newsletters", "building in public", "audience growth"] },
  { id: "design", label: "Design & UX", kw: ["product design", "UX", "UI design", "design systems"] },
  { id: "crypto", label: "Crypto & Web3", kw: ["crypto", "web3", "DeFi", "blockchain"] },
  { id: "finance", label: "Finance & Investing", kw: ["investing", "personal finance", "markets", "fintech"] },
  { id: "health", label: "Health & Fitness", kw: ["fitness", "nutrition", "wellness", "mental health"] },
  { id: "gaming", label: "Gaming & Culture", kw: ["gaming", "esports", "game dev", "internet culture"] },
  { id: "career", label: "Career & Productivity", kw: ["productivity", "career growth", "remote work", "learning"] },
  { id: "other", label: "Something else", kw: [] },
];

const VOICE_PRESETS = [
  { id: "witty", label: "Witty & dry", text: "Clever, understated humor, short punchy sentences, no buzzwords." },
  { id: "direct", label: "Direct & no-fluff", text: "Straight to the point, practical, concise, no hype.", rec: true },
  { id: "warm", label: "Friendly & warm", text: "Approachable, encouraging, conversational, positive." },
  { id: "expert", label: "Expert & authoritative", text: "Confident, evidence-led, precise, professional." },
  { id: "bold", label: "Bold & contrarian", text: "Sharp takes, challenges common beliefs, respectful but provocative." },
  { id: "teacher", label: "Teacher & explainer", text: "Clear step-by-step explanations, analogies, helpful." },
  { id: "custom", label: "Write my own", text: "" },
];

const PACE_PRESETS = [
  { id: "gentle", label: "Gentle", badge: "Recommended", desc: "Low and slow; safest for new accounts", day: 8, hour: 3, scan: 30, warmup: true },
  { id: "balanced", label: "Balanced", badge: "Trial cap: 10/day", desc: "Steady daily presence", day: 10, hour: 4, scan: 20, warmup: false },
  { id: "active", label: "Active", badge: "Pro plan", desc: "Maximum presence (35/day, 10/hr)", day: 35, hour: 10, scan: 15, warmup: false },
  { id: "custom", label: "Custom", badge: "1–50/day", desc: "Set your own numbers", day: 8, hour: 3, scan: 30, warmup: true },
];

const HOURS_PRESETS = [
  { id: "daytime", label: "Daytime", start: 8, end: 23, preview: "Works between 8 AM and 11 PM" },
  { id: "business", label: "Business hours", start: 9, end: 18, preview: "Works between 9 AM and 6 PM" },
  { id: "early", label: "Early bird", start: 6, end: 14, preview: "Works between 6 AM and 2 PM" },
  { id: "evening", label: "Evening", start: 15, end: 23, preview: "Works between 3 PM and 11 PM" },
  { id: "always", label: "Always daylight", start: 6, end: 23, preview: "Works between 6 AM and 11 PM" },
  { id: "custom", label: "Custom", start: 8, end: 23, preview: "Pick your own start and end hours" },
];

const TEAM_PRESETS = [
  { id: "starter", label: "Starter team", agents: ["scout", "commentator"], desc: "Light research + niche engagement" },
  { id: "engage", label: "Engagement team", agents: ["commentator", "reply_guy"], desc: "Growing through conversations" },
  { id: "content", label: "Content team", agents: ["scout", "postman"], desc: "Publishing original posts from research" },
  { id: "full", label: "Full swarm", agents: ["reply_guy", "commentator", "curator", "scout", "postman"], desc: "All five agents (VIP list for Curator)" },
  { id: "manual", label: "Manual only", agents: [], desc: "I'll turn agents on myself later" },
  { id: "custom", label: "Custom", agents: ["scout", "commentator"], desc: "Individual agent on/off toggles" },
];

const ALL_AGENTS = [
  { id: "reply_guy", label: "Reply Guy" },
  { id: "commentator", label: "Commentator" },
  { id: "curator", label: "Curator" },
  { id: "scout", label: "Scout" },
  { id: "postman", label: "Postman" },
];

const CADENCE_CRON: Record<"Light" | "Normal" | "Frequent", string> = {
  Light: "0 */2 * * *",
  Normal: "*/45 * * * *",
  Frequent: "*/15 * * * *",
};

export default function OnboardingConnectView({
  userEmail,
  userName,
  tenantId = "default",
  planTier = "trial",
  trialDaysRemaining,
  isLoggedIn,
  linkedUsername,
  supportsInteractiveBrowser = true,
  theme,
  onToggleTheme,
  onSignOut,
  apiFetch,
  onSessionConnected,
  onContinueToStudio,
}: OnboardingConnectViewProps) {
  const firstName = (userName || userEmail?.split("@")[0] || "Creator").split(" ")[0];
  const isTrialPlan = !planTier || planTier === "trial";
  const storageDraftKey = `swarm_onboarding_draft_${tenantId}`;
  const storageDoneKey = `swarm_onboarding_done_${tenantId}`;

  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showSummaryDrawer, setShowSummaryDrawer] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showAutopilotDialog, setShowAutopilotDialog] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Step 1: X connection state — Option 1 (Private Window) is primary everywhere
  const [xMethod, setXMethod] = useState<"token" | "window">("window");
  const [extInstalled, setExtInstalled] = useState<boolean>(() => isSwarmXExtensionInstalled());
  const [extConnecting, setExtConnecting] = useState(false);
  const [xTokenInput, setXTokenInput] = useState("");
  const [connectingX, setConnectingX] = useState(false);
  const [windowOpened, setWindowOpened] = useState(false);
  const [verifyingX, setVerifyingX] = useState(false);
  const [xFeedback, setXFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    return subscribeSwarmXExtension(() => setExtInstalled(true));
  }, []);

  // Step 2: Niche
  const [selectedNiches, setSelectedNiches] = useState<string[]>(["tech"]);
  const [keywords, setKeywords] = useState<string[]>([
    "software engineering",
    "TypeScript",
    "web development",
    "open source",
  ]);
  const [kwDraft, setKwDraft] = useState("");
  const [smartQuery, setSmartQuery] = useState(true);

  // Step 3: Voice
  const [voiceId, setVoiceId] = useState("direct");
  const [personaText, setPersonaText] = useState(
    "Straight to the point, practical, concise, no hype."
  );
  const [showVoiceCustomize, setShowVoiceCustomize] = useState(false);
  const [emojiStyle, setEmojiStyle] = useState("Light");
  const [lengthStyle, setLengthStyle] = useState("Short");

  // Step 4: Pace
  const [paceId, setPaceId] = useState("gentle");
  const [customDayCap, setCustomDayCap] = useState(8);
  const [customHourCap, setCustomHourCap] = useState(3);
  const [customScanMin, setCustomScanMin] = useState(30);

  // Step 5: Active hours
  const [hoursId, setHoursId] = useState("daytime");
  const [customStart, setCustomStart] = useState(8);
  const [customEnd, setCustomEnd] = useState(23);

  // Step 6: Review style
  const [autopilot, setAutopilot] = useState(false);

  // Step 7: Agent team
  const [teamId, setTeamId] = useState("starter");
  const [customAgents, setCustomAgents] = useState<string[]>(["scout", "commentator"]);
  const [frequency, setFrequency] = useState<"Light" | "Normal" | "Frequent">("Normal");
  const [vipHandles, setVipHandles] = useState("@levelsio, @karpathy");

  // Step 8: Launch toggle
  const [startAutomation, setStartAutomation] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
  }, []);

  // Restore saved draft if user paused earlier
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(storageDraftKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.step === "number") setStep(saved.step);
      if (typeof saved.maxStep === "number") setMaxStep(saved.maxStep);
      if (Array.isArray(saved.selectedNiches)) setSelectedNiches(saved.selectedNiches);
      if (Array.isArray(saved.keywords)) setKeywords(saved.keywords);
      if (typeof saved.smartQuery === "boolean") setSmartQuery(saved.smartQuery);
      if (typeof saved.voiceId === "string") setVoiceId(saved.voiceId);
      if (typeof saved.personaText === "string") setPersonaText(saved.personaText);
      if (typeof saved.paceId === "string") setPaceId(saved.paceId);
      if (typeof saved.hoursId === "string") setHoursId(saved.hoursId);
      if (typeof saved.autopilot === "boolean") setAutopilot(saved.autopilot);
      if (typeof saved.teamId === "string") setTeamId(saved.teamId);
      if (Array.isArray(saved.customAgents)) setCustomAgents(saved.customAgents);
      if (saved.frequency === "Light" || saved.frequency === "Normal" || saved.frequency === "Frequent") {
        setFrequency(saved.frequency);
      }
    } catch {}
  }, [storageDraftKey]);

  // Poll desktop sign-in window
  useEffect(() => {
    if (!windowOpened || isLoggedIn) return;
    let cancelled = false;
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts++;
      if (attempts > 20) {
        clearInterval(timer);
        setWindowOpened(false);
        return;
      }
      try {
        const res = await apiFetch("/api/browser/check-session", { method: "POST" });
        const data = await res.json();
        if (!cancelled && res.ok && data.is_logged_in) {
          clearInterval(timer);
          setWindowOpened(false);
          setXFeedback({
            text: `Connected ${data.linked_username || "your X account"}!`,
            isError: false,
          });
          showToast(`Connected ${data.linked_username || "@account"} · Session live`);
          await onSessionConnected();
        }
      } catch {}
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [windowOpened, isLoggedIn, apiFetch, onSessionConnected, showToast]);

  const activeTeamAgents =
    teamId === "custom"
      ? customAgents
      : TEAM_PRESETS.find((t) => t.id === teamId)?.agents || ["scout", "commentator"];

  const stepMeta = [
    { title: `Welcome, ${firstName}`, helper: "2 minutes · all choices editable later", next: "Start setup", skip: "" },
    { title: "Connect your X account", helper: "Link the account your agents will work on.", next: "Next", skip: "Do this later" },
    { title: "Your niche", helper: "Pick topics to listen to. Select one or several presets.", next: "Next", skip: "Skip" },
    { title: "Your voice", helper: "Choose the writing style your agents use.", next: "Next", skip: "Skip" },
    { title: "Your pace", helper: `Set safe daily limits and scan timing.${isTrialPlan ? " Trial cap: 10 actions/day." : ""}`, next: "Next", skip: "Skip" },
    { title: "Your active hours", helper: "Choose when automation is allowed to work.", next: "Next", skip: "Skip" },
    { title: "Review style", helper: "Decide who approves drafts before they go out.", next: "Next", skip: "Skip" },
    { title: "Your agent team", helper: "Pick a starting Swarm bundle and cadence.", next: "Review & launch", skip: "Skip" },
    { title: "Review & launch", helper: "Everything looks good. You can adjust any row before launching.", next: "Launch my Studio", skip: "" },
  ];

  const meta = stepMeta[step];

  const goStep = (next: number) => {
    setStep(next);
    setMaxStep((prev) => Math.max(prev, next));
  };

  const handleConnectToken = async () => {
    if (connectingX) return;
    const clean = xTokenInput.trim();
    if (!clean) {
      setXFeedback({ text: "Paste your X auth_token cookie or cookie JSON first.", isError: true });
      return;
    }
    setConnectingX(true);
    setXFeedback(null);
    try {
      const res = await apiFetch("/api/browser/connect-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auth_token: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.is_logged_in) {
        setXTokenInput("");
        showToast(`Connected ${data.linked_username || "X account"} · Session live`);
        await onSessionConnected();
      } else {
        setXFeedback({
          text: data.message || data.detail || "X rejected or expired this session token.",
          isError: true,
        });
      }
    } catch (err: unknown) {
      setXFeedback({
        text: err instanceof Error ? err.message : "Failed to connect session token.",
        isError: true,
      });
    } finally {
      setConnectingX(false);
    }
  };

  const handleConnectExtension = async () => {
    if (extConnecting) return;
    setExtConnecting(true);
    setXFeedback({
      text: "Opening X sign-in window... Sign into X and it will close automatically.",
      isError: false,
    });
    try {
      const extRes = await connectViaSwarmXExtension();
      if (!extRes.ok || !extRes.cookies?.length) {
        setXFeedback({
          text: extRes.error || "Could not read X session from browser window.",
          isError: !extRes.cancelled,
        });
        return;
      }
      setXFeedback({
        text: "X login detected! Verifying & encrypting your session...",
        isError: false,
      });
      const res = await apiFetch("/api/browser/connect-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cookies: extRes.cookies }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.is_logged_in) {
        setXFeedback({
          text: data.message || `Connected ${data.linked_username || "X account"}!`,
          isError: false,
        });
        showToast(`Connected ${data.linked_username || "X account"} · Session live`);
        await onSessionConnected();
      } else {
        setXFeedback({
          text: data.message || data.detail || "X rejected or expired this session.",
          isError: true,
        });
      }
    } catch (err: unknown) {
      setXFeedback({
        text: err instanceof Error ? err.message : "Failed to sync X session.",
        isError: true,
      });
    } finally {
      setExtConnecting(false);
    }
  };

  const handleLaunchBrowser = async () => {
    setXFeedback(null);
    setWindowOpened(true);
    try {
      const res = await apiFetch("/api/browser/launch-login", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setWindowOpened(false);
        if (res.status === 400) setXMethod("token");
        throw new Error(data.detail || "Could not open sign-in window.");
      }
      setXFeedback({
        text: "Private sign-in window opened. Sign into X — SwarmX will verify automatically.",
        isError: false,
      });
    } catch (err: unknown) {
      setWindowOpened(false);
      setXFeedback({
        text: err instanceof Error ? err.message : "Could not open sign-in window.",
        isError: true,
      });
    }
  };

  const handleVerifySession = async () => {
    setVerifyingX(true);
    setXFeedback(null);
    try {
      const res = await apiFetch("/api/browser/check-session", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.is_logged_in) {
        showToast(`Verified ${data.linked_username || "X session"}`);
        await onSessionConnected();
      } else {
        setXFeedback({
          text: data.login_in_progress
            ? "Sign-in window is still open. Complete X login then click Verify."
            : "No active X session detected yet.",
          isError: !data.login_in_progress,
        });
      }
    } catch {
      setXFeedback({ text: "Could not verify X session.", isError: true });
    } finally {
      setVerifyingX(false);
    }
  };

  const handleDisconnectX = async () => {
    try {
      const res = await apiFetch("/api/browser/disconnect", { method: "POST" });
      if (res.ok) {
        showToast("X account disconnected.");
        await onSessionConnected();
      }
    } catch {}
  };

  const toggleNiche = (id: string) => {
    const next = selectedNiches.includes(id)
      ? selectedNiches.filter((x) => x !== id)
      : [...selectedNiches, id];
    setSelectedNiches(next);
    const merged: string[] = [];
    next.forEach((nid) => {
      const preset = NICHE_PRESETS.find((x) => x.id === nid);
      preset?.kw.forEach((k) => {
        if (!merged.includes(k)) merged.push(k);
      });
    });
    if (merged.length > 0) setKeywords(merged);
  };

  const handleAddKeyword = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = kwDraft.trim();
      if (val && !keywords.includes(val)) {
        setKeywords([...keywords, val]);
      }
      setKwDraft("");
    }
  };

  const selectVoice = (id: string) => {
    setVoiceId(id);
    const preset = VOICE_PRESETS.find((v) => v.id === id);
    if (preset && preset.text) {
      setPersonaText(preset.text);
    }
  };

  const handleSaveClose = () => {
    setShowCloseConfirm(false);
    setPaused(true);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(
          storageDraftKey,
          JSON.stringify({
            step,
            maxStep,
            selectedNiches,
            keywords,
            smartQuery,
            voiceId,
            personaText,
            paceId,
            hoursId,
            autopilot,
            teamId,
            customAgents,
            frequency,
          })
        );
      } catch {}
    }
    showToast("Progress saved. Resume anytime.");
  };

  const handleLaunchStudio = async () => {
    setLaunching(true);
    try {
      const pace = PACE_PRESETS.find((p) => p.id === paceId) || PACE_PRESETS[0];
      const hrs = HOURS_PRESETS.find((h) => h.id === hoursId) || HOURS_PRESETS[0];

      const effectiveDay = paceId === "custom" ? customDayCap : pace.day;
      const effectiveHour = paceId === "custom" ? customHourCap : pace.hour;
      const effectiveScan = paceId === "custom" ? customScanMin : pace.scan;
      const startHour = hoursId === "custom" ? customStart : hrs.start;
      const endHour = hoursId === "custom" ? customEnd : hrs.end;

      const personaSuffix = showVoiceCustomize
        ? ` Emoji usage: ${emojiStyle}. Target length: ${lengthStyle}.`
        : "";
      const finalPersona = (personaText.trim() + personaSuffix).trim();
      const finalQuery = keywords.join(", ");

      await apiFetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          search_query: finalQuery,
          smart_query_enabled: smartQuery,
          persona_prompt: finalPersona,
          daily_action_cap: effectiveDay,
          hourly_action_cap: effectiveHour,
          polling_interval_minutes: effectiveScan,
          warmup_mode: pace.warmup,
          active_hours_start: startHour,
          active_hours_end: endHour,
          auto_pilot_mode: autopilot,
          is_active: Boolean(isLoggedIn && startAutomation),
        }),
      });

      const cronForWorker = CADENCE_CRON[frequency];
      const parsedVips = vipHandles
        .split(",")
        .map((s) => s.trim().replace(/^@/, ""))
        .filter(Boolean);

      await Promise.all(
        ALL_AGENTS.map((a) => {
          const enabled = activeTeamAgents.includes(a.id);
          const cronExpr = a.id === "postman" ? "0 10,18 * * *" : cronForWorker;
          const payload: Record<string, unknown> = {
            is_enabled: enabled,
            cron_expr: cronExpr,
          };
          if (a.id === "curator" && parsedVips.length > 0) {
            payload.settings = { vip_accounts: parsedVips };
          }
          return apiFetch(`/api/swarm/agents/${a.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }).catch(() => null);
        })
      );

      if (typeof window !== "undefined") {
        localStorage.setItem(storageDoneKey, "true");
        localStorage.removeItem(storageDraftKey);
      }
      setShowWelcomeModal(true);
    } catch {
      showToast("Saved partial setup — you can adjust anything in Settings.");
      if (typeof window !== "undefined") {
        localStorage.setItem(storageDoneKey, "true");
      }
      setShowWelcomeModal(true);
    } finally {
      setLaunching(false);
    }
  };

  const handleNext = () => {
    if (step === 2 && keywords.length === 0) {
      showToast("Add at least 1 keyword or press Skip.");
      return;
    }
    if (step < 8) {
      goStep(step + 1);
    } else {
      void handleLaunchStudio();
    }
  };

  const handleSkip = () => {
    if (step === 2 && keywords.length === 0) {
      setKeywords(["software engineering", "TypeScript", "web development", "open source"]);
    }
    goStep(Math.min(8, step + 1));
  };

  const summaryItems: Array<[string, string]> = [
    ["Account", isLoggedIn ? linkedUsername || "Connected" : "Later"],
    ["Niche", `${keywords.length} keywords`],
    ["Voice", VOICE_PRESETS.find((v) => v.id === voiceId)?.label || "Custom"],
    ["Pace", PACE_PRESETS.find((p) => p.id === paceId)?.label || "Gentle"],
    ["Hours", HOURS_PRESETS.find((h) => h.id === hoursId)?.label || "Daytime"],
    ["Review", autopilot ? "Autopilot" : "Approve all"],
    ["Team", TEAM_PRESETS.find((t) => t.id === teamId)?.label || "Starter"],
    ["Cadence", frequency],
  ];

  const handleFinishNow = () => {
    if (typeof window !== "undefined") {
      localStorage.setItem(storageDoneKey, "true");
    }
    onContinueToStudio();
  };

  const displayHandle = linkedUsername
    ? linkedUsername.startsWith("@")
      ? linkedUsername
      : `@${linkedUsername}`
    : "Connected X account";

  return (
    <div className="min-h-screen w-full flex flex-col bg-light-background dark:bg-dark-background text-light-on-surface dark:text-dark-on-surface font-body antialiased transition-colors duration-200">
      {/* CALM STUDIO BACKDROP HEADER */}
      <header className="h-16 flex items-stretch shrink-0">
        <div className="w-32 sm:w-44 bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-gutter-lg sm:px-gutter-xl flex items-center gap-gutter-sm shrink-0 rounded-br-xl">
          <span className="font-headline text-headline-md font-bold tracking-tight swarm-logo-gradient">
            SwarmX
          </span>
        </div>
        <div className="flex-1 bg-gradient-to-r from-brand-violet to-brand-magenta rounded-bl-xl rounded-br-xl mr-gutter-sm sm:mr-gutter-lg px-gutter-md sm:px-gutter-xl flex items-center justify-between gap-gutter-md">
          <div className="hidden sm:flex items-center gap-gutter-sm px-gutter-lg py-1.5 rounded-full bg-light-surface-container-lowest/15 text-light-on-primary border border-light-surface-container-lowest/15">
            <span className="w-2 h-2 rounded-full bg-warning" />
            <span className="font-label text-label-md">
              First-run setup · {trialDaysRemaining ? `${trialDaysRemaining}-day trial` : "Free 7-day trial"}
            </span>
          </div>
          <div className="flex items-center gap-gutter-sm ml-auto">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle Light and Dark theme"
              className="w-8 h-8 rounded-full hover:bg-light-surface-container-lowest/15 text-light-on-primary flex items-center justify-center transition-colors"
            >
              <span className="material-symbols-outlined text-[20px]">
                {theme === "dark" ? "light_mode" : "dark_mode"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleFinishNow}
              className="hidden sm:inline-flex px-gutter-md py-1.5 rounded-full bg-light-surface-container-lowest/15 hover:bg-light-surface-container-lowest/25 text-light-on-primary font-label text-label-md transition-colors"
            >
              Studio
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex px-gutter-md py-1.5 rounded-full bg-light-surface-container-lowest/15 hover:bg-light-surface-container-lowest/25 text-light-on-primary font-label text-label-md transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* BACKDROP WHEN PAUSED */}
      <main className="flex-1 flex flex-col items-center justify-center p-gutter-xl gap-gutter-lg">
        {paused && !showWelcomeModal && (
          <div className="max-w-md w-full rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl soft-card flex flex-col gap-gutter-md text-center">
            <span className="w-11 h-11 mx-auto rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">rocket_launch</span>
            </span>
            <h2 className="font-headline text-title-lg">Setup paused</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Your choices are saved on this device. Pick up right where you left off.
            </p>
            <div className="flex flex-col gap-gutter-sm">
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="px-gutter-xl py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg active:scale-95 transition-transform"
              >
                Finish setup (Step {step} of 8)
              </button>
              <button
                type="button"
                onClick={handleFinishNow}
                className="px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high font-label text-label-md"
              >
                Open Studio anyway
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ONBOARDING SETUP MODAL OVERLAY */}
      {!paused && !showWelcomeModal && (
        <div className="fixed inset-0 z-40 bg-dark-background/40 backdrop-blur-sm flex items-center justify-center p-0 sm:p-gutter-lg overflow-y-auto">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="step-title"
            className="w-full max-w-2xl min-h-screen sm:min-h-0 sm:rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant soft-card modal-pop flex flex-col my-auto"
          >
            {/* MODAL TOP BAR */}
            <header className="px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-md min-w-0">
                <span className="px-2.5 py-1 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-mono text-mono-xs shrink-0 tabular-nums">
                  Step {step} / 8
                </span>
                <div className="hidden sm:flex items-center gap-1.5">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
                    const active = i === step;
                    const done = i < step || i <= maxStep;
                    return (
                      <button
                        key={i}
                        type="button"
                        title={`Step ${i}`}
                        disabled={i > maxStep}
                        onClick={() => i <= maxStep && goStep(i)}
                        className={`h-2 rounded-full transition-all ${
                          active
                            ? "w-6 bg-brand-violet"
                            : done
                            ? "w-2 bg-brand-violet/45 hover:bg-brand-violet cursor-pointer"
                            : "w-2 bg-light-surface-container-high dark:bg-dark-surface-container-high cursor-not-allowed"
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-gutter-sm shrink-0">
                <button
                  type="button"
                  onClick={() => setShowSummaryDrawer((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-brand-violet transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px]">checklist</span>
                  <span>Your setup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCloseConfirm(true)}
                  aria-label="Save and finish later"
                  className="w-8 h-8 rounded-full hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </header>

            {/* LIVE SUMMARY DRAWER */}
            {showSummaryDrawer && (
              <div className="px-gutter-xl py-gutter-md bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant text-body-sm">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
                  {summaryItems.map(([k, v]) => (
                    <div
                      key={k}
                      className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container px-2.5 py-1.5 border border-light-outline-variant dark:border-dark-outline-variant"
                    >
                      <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                        {k}
                      </span>
                      <span className="font-title text-title-md truncate block">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STEP BODY */}
            <div className="p-gutter-xl flex-1 flex flex-col gap-gutter-lg">
              <div className="flex flex-col gap-gutter-xs">
                <h1
                  id="step-title"
                  className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface"
                >
                  {meta.title}
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {meta.helper}
                </p>
              </div>

              {/* STEP 0: WELCOME */}
              {step === 0 && (
                <div className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
                  <div className="flex items-center gap-gutter-md">
                    <span className="w-11 h-11 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[22px]">auto_awesome</span>
                    </span>
                    <div>
                      <p className="font-title text-title-md">Presets first, custom second</p>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Every step has a safe recommended option pre-selected so you can breeze through.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant dark:border-dark-outline-variant">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Want to jump straight in?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMaxStep(8);
                        setStep(8);
                      }}
                      className="px-gutter-lg py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:border-brand-violet transition-colors"
                    >
                      Skip setup &amp; use recommended defaults
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 1: CONNECT X */}
              {step === 1 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() => setXMethod("window")}
                      className={`px-gutter-lg py-2 rounded-full font-label text-label-md border transition-all ${
                        xMethod === "window"
                          ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                          : "border-light-outline-variant dark:border-dark-outline-variant"
                      }`}
                    >
                      1. Private Browser Window
                    </button>
                    <button
                      type="button"
                      onClick={() => setXMethod("token")}
                      className={`px-gutter-lg py-2 rounded-full font-label text-label-md border transition-all ${
                        xMethod === "token"
                          ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                          : "border-light-outline-variant dark:border-dark-outline-variant"
                      }`}
                    >
                      2. Paste Session Token (Failover)
                    </button>
                  </div>

                  {isLoggedIn ? (
                    <div className="rounded-lg bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container p-gutter-md flex items-center justify-between">
                      <div className="flex items-center gap-gutter-sm">
                        <span className="w-2.5 h-2.5 rounded-full bg-success" />
                        <span className="font-title text-title-md">{displayHandle} connected · Live</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleDisconnectX}
                        className="font-label text-label-sm underline"
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : xMethod === "window" ? (
                    supportsInteractiveBrowser ? (
                      <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
                        <p className="font-body text-body-sm">
                          Opens a private browser window. Sign into X and SwarmX auto-detects, verifies, and closes it automatically.
                        </p>
                        <div className="flex items-center gap-gutter-sm">
                          <button
                            type="button"
                            onClick={handleLaunchBrowser}
                            disabled={windowOpened}
                            className="px-gutter-lg py-2 rounded-full bg-brand-violet text-light-on-primary font-label text-label-md inline-flex items-center gap-1.5 disabled:opacity-75"
                          >
                            {windowOpened && <Spinner className="w-3.5 h-3.5" />}
                            <span>{windowOpened ? "Waiting for sign-in..." : "Open sign-in window"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleVerifySession}
                            disabled={verifyingX}
                            className="px-gutter-md py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md inline-flex items-center gap-1.5 disabled:opacity-70"
                          >
                            {verifyingX && <Spinner className="w-3.5 h-3.5" />}
                            <span>{verifyingX ? "Checking..." : "Verify"}</span>
                          </button>
                        </div>
                      </div>
                    ) : extInstalled ? (
                      <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
                        <div className="flex items-center gap-2 text-success font-label text-label-sm">
                          <span className="w-2 h-2 rounded-full bg-success" />
                          <span>SwarmX Connect Extension ready</span>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Opens a clean private X login window (or syncs your active X session) and closes it automatically as soon as you&apos;re connected.
                        </p>
                        <div className="flex flex-wrap items-center gap-gutter-sm pt-1">
                          <button
                            type="button"
                            onClick={handleConnectExtension}
                            disabled={extConnecting}
                            className="px-gutter-xl py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md inline-flex items-center gap-1.5 disabled:opacity-75"
                          >
                            {extConnecting && <Spinner className="w-3.5 h-3.5" />}
                            <span>{extConnecting ? "Waiting for X sign-in..." : "Open X Sign-in Window"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setXMethod("token")}
                            className="px-gutter-md py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                          >
                            Use Failover Token
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
                        <p className="font-title text-title-sm">1-Click Private Window (SwarmX Extension)</p>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Install the tiny SwarmX Connect extension once in Chrome/Edge/Brave to open an auto-closing X sign-in window with zero manual cookie copying.
                        </p>
                        <ol className="list-decimal pl-5 space-y-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <li>Download &amp; unzip the extension package below.</li>
                          <li>Open <code className="font-mono">chrome://extensions</code> and turn on <strong>Developer mode</strong>.</li>
                          <li>Click <strong>Load unpacked</strong>, select the unzipped folder, then refresh this page.</li>
                        </ol>
                        <div className="flex flex-wrap items-center gap-gutter-sm pt-1">
                          <a
                            href={buildApiUrl("/api/browser/extension.zip")}
                            download="swarmx-connect-extension.zip"
                            className="px-gutter-lg py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md inline-flex items-center gap-1.5"
                          >
                            <span className="material-symbols-outlined text-[16px]">download</span>
                            <span>Download Extension (.zip)</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => setXMethod("token")}
                            className="px-gutter-md py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md"
                          >
                            Use Failover: Paste Token →
                          </button>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface-variant/80 dark:text-dark-on-surface-variant/80 pt-1">
                          On mobile? Connect once on desktop Chrome/Edge, or tap <strong>Use Failover: Paste Token</strong>.
                        </p>
                      </div>
                    )
                  ) : (
                    <div className="flex flex-col gap-gutter-sm">
                      <label className="font-label text-label-md">
                        X <code className="font-mono">auth_token</code> cookie
                      </label>
                      <div className="flex gap-gutter-sm">
                        <input
                          type="password"
                          value={xTokenInput}
                          onChange={(e) => setXTokenInput(e.target.value)}
                          placeholder="Paste auth_token or cookie JSON..."
                          className="flex-1 px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm focus:outline-none focus:border-brand-violet"
                        />
                        <button
                          type="button"
                          onClick={handleConnectToken}
                          disabled={connectingX}
                          className="px-gutter-lg py-2 rounded-full bg-brand-violet text-light-on-primary font-label text-label-md shrink-0 inline-flex items-center gap-1.5 disabled:opacity-75"
                        >
                          {connectingX && <Spinner className="w-3.5 h-3.5" />}
                          <span>{connectingX ? "Connecting..." : "Connect"}</span>
                        </button>
                      </div>
                      <details className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md text-body-sm">
                        <summary className="font-label text-label-md cursor-pointer">
                          How do I find my auth_token?
                        </summary>
                        <ol className="list-decimal pl-5 mt-2 space-y-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <li>Open x.com signed into your own account.</li>
                          <li>Open DevTools → Application → Cookies → https://x.com.</li>
                          <li>
                            Copy the <code className="font-mono">auth_token</code> value and paste above.
                          </li>
                        </ol>
                      </details>
                    </div>
                  )}

                  {xFeedback && (
                    <div
                      className={`rounded-lg px-gutter-md py-gutter-sm text-body-sm ${
                        xFeedback.isError
                          ? "bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container"
                          : "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                      }`}
                    >
                      {xFeedback.text}
                    </div>
                  )}

                  <div className="flex items-center gap-gutter-sm text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span className="material-symbols-outlined text-[16px] text-success">lock</span>
                    <span>Encrypted at rest, verified live, password never stored.</span>
                  </div>
                </div>
              )}

              {/* STEP 2: NICHE */}
              {step === 2 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-gutter-sm">
                    {NICHE_PRESETS.map((p) => {
                      const on = selectedNiches.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleNiche(p.id)}
                          className={`px-gutter-md py-2 rounded-lg border text-left font-label text-label-md transition-all ${
                            on
                              ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                              : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant hover:border-brand-violet/50"
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-label text-label-md">
                        Keywords ({keywords.length} · 3–8 recommended)
                      </span>
                      <label className="inline-flex items-center gap-1.5 font-label text-label-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={smartQuery}
                          onChange={(e) => setSmartQuery(e.target.checked)}
                          className="rounded text-brand-violet focus:ring-brand-violet"
                        />
                        <span>Let AI find fresh angles</span>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-1.5 p-gutter-md rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                      {keywords.map((k, idx) => (
                        <span
                          key={`${k}-${idx}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm"
                        >
                          {k}
                          <button
                            type="button"
                            onClick={() => setKeywords(keywords.filter((_, i) => i !== idx))}
                            aria-label={`Remove ${k}`}
                            className="hover:text-light-error ml-0.5"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={kwDraft}
                        onChange={(e) => setKwDraft(e.target.value)}
                        onKeyDown={handleAddKeyword}
                        placeholder="+ Add keyword & press Enter"
                        className="bg-transparent border-0 p-1 text-body-sm focus:outline-none focus:ring-0 min-w-[160px]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: VOICE */}
              {step === 3 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-gutter-sm">
                    {VOICE_PRESETS.map((v) => {
                      const on = voiceId === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => selectVoice(v.id)}
                          className={`px-gutter-md py-2.5 rounded-lg border text-left transition-all ${
                            on
                              ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                              : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                          }`}
                        >
                          <span className="font-label text-label-md block">{v.label}</span>
                          {v.rec && <span className="font-body text-body-sm opacity-80">Recommended</span>}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-label text-label-md">Persona preview</span>
                      <button
                        type="button"
                        onClick={() => setShowVoiceCustomize((v) => !v)}
                        className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
                      >
                        {showVoiceCustomize ? "Hide Customize" : "Customize tone"}
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={personaText}
                      onChange={(e) => setPersonaText(e.target.value)}
                      placeholder="Describe how your X account sounds..."
                      className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm p-gutter-md focus:outline-none focus:border-brand-violet"
                    />
                    {showVoiceCustomize && (
                      <div className="grid grid-cols-2 gap-gutter-sm pt-1">
                        <select
                          value={emojiStyle}
                          onChange={(e) => setEmojiStyle(e.target.value)}
                          className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-sm p-2"
                        >
                          <option value="Light">Emoji: Light</option>
                          <option value="None">Emoji: None</option>
                          <option value="Frequent">Emoji: Frequent</option>
                        </select>
                        <select
                          value={lengthStyle}
                          onChange={(e) => setLengthStyle(e.target.value)}
                          className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-body-sm p-2"
                        >
                          <option value="Short">Length: Short</option>
                          <option value="Medium">Length: Medium</option>
                        </select>
                      </div>
                    )}
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      The AI also learns from every edit you make later.
                    </span>
                  </div>
                </div>
              )}

              {/* STEP 4: PACE */}
              {step === 4 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                    {PACE_PRESETS.map((p) => {
                      const locked = p.id === "active" && isTrialPlan;
                      const on = paceId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            if (locked) {
                              showToast("Active (35/day) requires Creator Pro. Trial allows up to 10/day.");
                            } else {
                              setPaceId(p.id);
                            }
                          }}
                          className={`p-gutter-md rounded-lg border text-left flex flex-col gap-1 transition-all ${
                            locked
                              ? "opacity-65 cursor-not-allowed bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                              : on
                              ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                              : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-title text-title-md">{p.label}</span>
                            <span className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container font-label text-label-sm">
                              {locked ? "🔒 " : ""}
                              {p.badge}
                            </span>
                          </div>
                          <span className="font-body text-body-sm">{p.desc}</span>
                          <span className="font-mono text-mono-xs opacity-80">
                            {p.id === "custom" ? customDayCap : p.day}/day · {p.id === "custom" ? customHourCap : p.hour}/hr · scan{" "}
                            {p.id === "custom" ? customScanMin : p.scan}m
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {paceId === "custom" && (
                    <div className="grid grid-cols-3 gap-gutter-sm rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md">
                      <label className="flex flex-col gap-1 text-label-sm">
                        <span>Daily cap</span>
                        <input
                          type="number"
                          min={1}
                          max={isTrialPlan ? 10 : 50}
                          value={customDayCap}
                          onChange={(e) => setCustomDayCap(Number(e.target.value) || 8)}
                          className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-label-sm">
                        <span>Hourly cap</span>
                        <input
                          type="number"
                          min={1}
                          max={15}
                          value={customHourCap}
                          onChange={(e) => setCustomHourCap(Number(e.target.value) || 3)}
                          className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-label-sm">
                        <span>Scan (min)</span>
                        <input
                          type="number"
                          min={10}
                          max={120}
                          value={customScanMin}
                          onChange={(e) => setCustomScanMin(Number(e.target.value) || 30)}
                          className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                    </div>
                  )}
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Original posts per day follow your plan (Trial: 2/day · Starter: 3 · Pro: 6).
                  </p>
                </div>
              )}

              {/* STEP 5: ACTIVE HOURS */}
              {step === 5 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-gutter-sm">
                    {HOURS_PRESETS.map((h) => {
                      const on = hoursId === h.id;
                      const rangeLabel =
                        h.id === "custom" ? `${customStart}:00 – ${customEnd}:00` : `${h.start}:00 – ${h.end}:00`;
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setHoursId(h.id)}
                          className={`p-gutter-md rounded-lg border text-left transition-all ${
                            on
                              ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                              : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                          }`}
                        >
                          <span className="font-label text-label-md block">{h.label}</span>
                          <span className="font-mono text-mono-xs opacity-80">{rangeLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                  {hoursId === "custom" && (
                    <div className="grid grid-cols-2 gap-gutter-sm rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md">
                      <label className="flex flex-col gap-1 text-label-sm">
                        <span>Start hour (0–23)</span>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={customStart}
                          onChange={(e) => setCustomStart(Number(e.target.value) || 0)}
                          className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-label-sm">
                        <span>End hour (0–23)</span>
                        <input
                          type="number"
                          min={0}
                          max={23}
                          value={customEnd}
                          onChange={(e) => setCustomEnd(Number(e.target.value) || 23)}
                          className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-2 py-1 text-body-sm"
                        />
                      </label>
                    </div>
                  )}
                  <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between">
                    <span className="font-body text-body-sm">
                      {HOURS_PRESETS.find((h) => h.id === hoursId)?.preview}
                    </span>
                    <span className="font-mono text-mono-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Local hours
                    </span>
                  </div>
                </div>
              )}

              {/* STEP 6: REVIEW STYLE */}
              {step === 6 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
                  <button
                    type="button"
                    onClick={() => setAutopilot(false)}
                    className={`p-gutter-lg rounded-xl border text-left flex flex-col gap-gutter-xs transition-all ${
                      !autopilot
                        ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                        : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                    }`}
                  >
                    <span className="font-title text-title-md">I approve everything</span>
                    <span className="font-label text-label-sm opacity-80">Recommended · Autopilot off</span>
                    <p className="font-body text-body-sm mt-1">
                      Every draft waits in your Queue until you post, schedule, or skip it.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAutopilotDialog(true)}
                    className={`p-gutter-lg rounded-xl border text-left flex flex-col gap-gutter-xs transition-all ${
                      autopilot
                        ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                        : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                    }`}
                  >
                    <span className="font-title text-title-md">Autopilot for high-urgency</span>
                    <span className="font-label text-label-sm opacity-80">Autopilot on</span>
                    <p className="font-body text-body-sm mt-1">
                      Automatically schedules your highest-urgency drafts at natural times.
                    </p>
                  </button>
                </div>
              )}

              {/* STEP 7: AGENT TEAM */}
              {step === 7 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-gutter-sm">
                    {TEAM_PRESETS.map((t) => {
                      const on = teamId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTeamId(t.id)}
                          className={`p-gutter-md rounded-lg border text-left transition-all ${
                            on
                              ? "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet text-light-on-primary-container dark:text-dark-primary"
                              : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                          }`}
                        >
                          <span className="font-label text-label-md block">{t.label}</span>
                          <span className="font-body text-body-sm opacity-80">{t.desc}</span>
                        </button>
                      );
                    })}
                  </div>

                  {teamId === "custom" && (
                    <div className="flex flex-wrap gap-2">
                      {ALL_AGENTS.map((a) => {
                        const on = customAgents.includes(a.id);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() =>
                              setCustomAgents((prev) =>
                                prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]
                              )
                            }
                            className={`px-3 py-1.5 rounded-full border font-label text-label-sm transition-colors ${
                              on
                                ? "bg-brand-violet text-light-on-primary border-brand-violet"
                                : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                            }`}
                          >
                            {a.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md">
                    <span className="font-label text-label-md">Cadence</span>
                    <div className="flex items-center gap-1.5">
                      {(["Light", "Normal", "Frequent"] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setFrequency(f)}
                          className={`px-3 py-1 rounded-full font-label text-label-sm ${
                            frequency === f
                              ? "bg-brand-violet text-light-on-primary"
                              : "bg-light-surface-container-lowest dark:bg-dark-surface-container"
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  {activeTeamAgents.includes("curator") && (
                    <div className="flex flex-col gap-1">
                      <label className="font-label text-label-sm">Curator VIP accounts</label>
                      <input
                        type="text"
                        value={vipHandles}
                        onChange={(e) => setVipHandles(e.target.value)}
                        placeholder="@levelsio, @karpathy"
                        className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-2 text-body-sm"
                      />
                    </div>
                  )}

                  {!isLoggedIn &&
                    activeTeamAgents.some((a) => a !== "scout" && a !== "postman") && (
                      <div className="rounded-lg bg-warning/15 border border-warning/30 px-gutter-md py-gutter-sm font-body text-body-sm">
                        Reply Guy, Commentator &amp; Curator need your X account connected — they will wait until you connect.
                      </div>
                    )}
                </div>
              )}

              {/* STEP 8: REVIEW & LAUNCH */}
              {step === 8 && (
                <div className="flex flex-col gap-gutter-md">
                  <div className="flex flex-col gap-1.5">
                    {[
                      [1, "Account", isLoggedIn ? `${displayHandle} (Live)` : "Connect later"],
                      [2, "Niche", keywords.slice(0, 4).join(", ") + (keywords.length > 4 ? "…" : "")],
                      [3, "Voice", VOICE_PRESETS.find((v) => v.id === voiceId)?.label || "Custom"],
                      [4, "Pace", PACE_PRESETS.find((p) => p.id === paceId)?.label || "Gentle"],
                      [5, "Active hours", HOURS_PRESETS.find((h) => h.id === hoursId)?.label || "Daytime"],
                      [6, "Review style", autopilot ? "Autopilot for high-urgency" : "I approve everything"],
                      [
                        7,
                        "Agent team",
                        `${TEAM_PRESETS.find((t) => t.id === teamId)?.label || "Starter"} · ${frequency}`,
                      ],
                      [8, "Plan & trial", trialDaysRemaining ? `Free trial — ${trialDaysRemaining} days left` : "Free 7-day trial — 7 days left"],
                    ].map(([idx, k, v]) => (
                      <div
                        key={String(k)}
                        className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-2 flex items-center justify-between gap-gutter-md"
                      >
                        <div className="min-w-0">
                          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {k}:{" "}
                          </span>
                          <span className="font-title text-title-md">{v}</span>
                        </div>
                        {Number(idx) <= 7 && (
                          <button
                            type="button"
                            onClick={() => goStep(Number(idx))}
                            className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline shrink-0"
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <label
                    className={`flex items-center justify-between rounded-lg border border-light-outline-variant dark:border-dark-outline-variant px-gutter-md py-gutter-sm ${
                      !isLoggedIn ? "opacity-65" : "cursor-pointer"
                    }`}
                  >
                    <div>
                      <span className="font-label text-label-md block">Start automation now</span>
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {isLoggedIn
                          ? "Your active agents will begin on launch."
                          : "Connect your X account in Step 1 to start immediately."}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={isLoggedIn && startAutomation}
                      disabled={!isLoggedIn}
                      onChange={(e) => setStartAutomation(e.target.checked)}
                      className="rounded text-brand-violet focus:ring-brand-violet"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* MODAL FOOTER */}
            <footer className="px-gutter-xl py-gutter-lg border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-sm">
                {step > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep((s) => Math.max(0, s - 1))}
                    className="px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md hover:-translate-y-0.5 transition-all"
                  >
                    Back
                  </button>
                )}
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  You can change any of this later in Settings.
                </span>
              </div>

              <div className="flex items-center gap-gutter-sm ml-auto">
                {meta.skip && (
                  <button
                    type="button"
                    onClick={handleSkip}
                    className="px-gutter-md py-2 rounded-full font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                  >
                    {meta.skip}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={launching}
                  className="px-gutter-xl py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg hover:opacity-95 active:scale-95 transition-all inline-flex items-center gap-1.5 disabled:opacity-75"
                >
                  {launching && <Spinner className="w-4 h-4" />}
                  <span>{launching ? "Launching..." : meta.next}</span>
                  {!launching && <span className="material-symbols-outlined text-[18px]">arrow_forward</span>}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {/* SAVE & FINISH LATER CONFIRMATION */}
      {showCloseConfirm && (
        <div className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-sm soft-card modal-pop p-gutter-xl flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-lg">Save and finish later?</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Your choices so far are saved. You can resume setup anytime from the Studio.
            </p>
            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                onClick={() => setShowCloseConfirm(false)}
                className="px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high font-label text-label-md"
              >
                Keep going
              </button>
              <button
                type="button"
                onClick={handleSaveClose}
                className="px-gutter-lg py-2 rounded-full bg-brand-violet text-light-on-primary font-label text-label-md"
              >
                Save &amp; close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUTOPILOT CONFIRMATION */}
      {showAutopilotDialog && (
        <div className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-sm soft-card modal-pop p-gutter-xl flex flex-col gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <span className="w-9 h-9 rounded-full bg-warning/20 text-warning flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">bolt</span>
              </span>
              <h2 className="font-headline text-title-lg">Enable Autopilot?</h2>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Posts may go out without your review when urgency is high. Everything else still waits in your Queue.
            </p>
            <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
              <button
                type="button"
                onClick={() => {
                  setAutopilot(false);
                  setShowAutopilotDialog(false);
                }}
                className="px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high font-label text-label-md"
              >
                Stay on Approve
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutopilot(true);
                  setShowAutopilotDialog(false);
                }}
                className="px-gutter-lg py-2 rounded-full bg-brand-violet text-light-on-primary font-label text-label-md"
              >
                Yes, enable
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WELCOME MODAL (POST-ONBOARDING) */}
      {showWelcomeModal && (
        <div className="fixed inset-0 z-50 bg-dark-background/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-md soft-card modal-pop p-gutter-xl sm:p-section flex flex-col items-center text-center gap-gutter-lg relative">
            <button
              type="button"
              onClick={handleFinishNow}
              aria-label="Close welcome modal"
              className="absolute top-4 right-4 w-8 h-8 rounded-full hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high flex items-center justify-center transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>

            <div className="relative mt-2">
              <span className="sparkle-float absolute -top-2 -left-3 w-3 h-3 rounded-full bg-warning" />
              <span
                className="sparkle-float absolute -bottom-1 -right-3 w-2.5 h-2.5 rounded-full bg-success"
                style={{ animationDelay: "0.4s" }}
              />
              <span
                className="sparkle-float absolute top-1 -right-4 w-2 h-2 rounded-full bg-brand-magenta"
                style={{ animationDelay: "0.8s" }}
              />
              <div className="welcome-badge-anim w-16 h-16 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary flex items-center justify-center soft-card">
                <span className="material-symbols-outlined text-[32px]">celebration</span>
              </div>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                Welcome to SwarmX, {firstName}!
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                Your SwarmX Studio is configured and ready. You can adjust any setting anytime in Settings or the Swarm tab.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="px-3 py-1 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-label text-label-sm">
                {TEAM_PRESETS.find((t) => t.id === teamId)?.label || "Starter team"}
              </span>
              <span className="px-3 py-1 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm">
                {trialDaysRemaining ? `${trialDaysRemaining}-day trial` : "7-day free trial"}
              </span>
              <span className="px-3 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm">
                {PACE_PRESETS.find((p) => p.id === paceId)?.label || "Gentle"} pace
              </span>
            </div>

            <div className="w-full pt-gutter-xs">
              <button
                type="button"
                onClick={handleFinishNow}
                className="w-full py-3 px-gutter-xl rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg hover:opacity-95 active:scale-95 transition-all inline-flex items-center justify-center gap-1.5 soft-card"
              >
                <span>Proceed to Dashboard</span>
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface soft-card toast-anim">
          <span className="w-2 h-2 rounded-full bg-brand-violet" />
          <span className="font-body text-body-sm">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
