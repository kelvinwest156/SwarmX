"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import LandingView from "@/components/LandingView";
import OnboardingConnectView from "@/components/OnboardingConnectView";
import StudioDashboardView from "@/components/StudioDashboardView";
import SwarmBoardView from "@/components/SwarmBoardView";
import QueueView from "@/components/QueueView";
import HistoryView from "@/components/HistoryView";
import SettingsView from "@/components/SettingsView";
import ConnectAccountModal from "@/components/ConnectAccountModal";
import BillingModal from "@/components/BillingModal";
import { isSupabaseConfigured, subscribeToAuth, signOutUser } from "@/lib/supabase";
import { buildApiUrl } from "@/lib/api";
import type {
  AgentConfig,
  AgentStatus,
  AnalyticsData,
  RadarTopic,
  SwarmAgentItem,
  TweetItem,
} from "@/types/studio";

type NavTab = "dashboard" | "swarm" | "queue" | "history" | "settings";

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: string }> = [
  { id: "dashboard", label: "Dashboard", icon: "grid_view" },
  { id: "swarm", label: "Swarm", icon: "smart_toy" },
  { id: "queue", label: "Queue", icon: "inbox" },
  { id: "history", label: "History", icon: "show_chart" },
  { id: "settings", label: "Settings", icon: "tune" },
];

function cleanErrorMessage(raw: string): string {
  if (!raw) return "An unexpected error occurred.";
  const lower = raw.toLowerCase();
  if (raw.includes("Insufficient Balance") || lower.includes("insufficient_quota") || lower.includes("balance")) {
    return "AI account balance is low. Please check your credits or switch models.";
  }
  if (raw.includes("401") || lower.includes("invalid api key") || raw.includes("AuthenticationError")) {
    return "Invalid AI API key. Please check or replace your key in Settings.";
  }
  if (
    lower.includes("review queue is full") ||
    lower.includes("anti-detection") ||
    lower.includes("original post cap") ||
    lower.includes("daily ai token cap")
  ) {
    return raw.replace(/\n/g, " ").trim().slice(0, 220);
  }
  if (raw.includes("429") || lower.includes("rate_limit") || lower.includes("resource_exhausted") || lower.includes("quota")) {
    return "AI rate limit reached. Automatically retrying with backup failover.";
  }
  if (raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return "API permission denied. Please verify your API key in Settings.";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "AI request timed out. Please try again.";
  }
  const cleaned = raw.replace(/\{.*?\}/g, "").replace(/\n/g, " ").trim();
  return cleaned.length > 0 ? (cleaned.length > 220 ? cleaned.slice(0, 220) + "..." : cleaned) : raw.slice(0, 220);
}

async function extractApiError(res: Response, fallback = "Action failed"): Promise<string> {
  try {
    const text = await res.text();
    try {
      const data = JSON.parse(text);
      if (data && typeof data === "object") {
        const detail = data.detail || data.message || data.error;
        if (typeof detail === "string") return cleanErrorMessage(detail);
        if (typeof detail === "object") return cleanErrorMessage(JSON.stringify(detail));
      }
    } catch {
      if (text && !text.trim().startsWith("<")) {
        return cleanErrorMessage(text);
      }
    }
  } catch {}
  if (res.status === 429) {
    return "Server rate limit active (429). Background sync paused for 60 seconds.";
  }
  if (res.status === 401 || res.status === 403) {
    return "Authentication error (401/403). Please verify your session.";
  }
  if (res.status >= 500) {
    return `Server encountered an error (${res.status}). Please try again shortly.`;
  }
  return fallback;
}

export default function HomePage() {
  const [tab, setTab] = useState<NavTab>("dashboard");
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [pending, setPending] = useState<TweetItem[]>([]);
  const [history, setHistory] = useState<TweetItem[]>([]);
  const [swarmAgents, setSwarmAgents] = useState<SwarmAgentItem[]>([]);
  const [radarTopics, setRadarTopics] = useState<RadarTopic[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [variantSel, setVariantSel] = useState<Record<string, string>>({});
  const [likeOverrides, setLikeOverrides] = useState<Record<string, boolean>>({});
  const [queueSort, setQueueSort] = useState<"urgency" | "newest">("urgency");
  const [refreshingBrief, setRefreshingBrief] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [scanning, setScanning] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [createDraftOpen, setCreateDraftOpen] = useState(false);
  const [createSeedTopic, setCreateSeedTopic] = useState("");
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [ready, setReady] = useState(false);

  const [tenantId, setTenantId] = useState<string>("default");
  const [userProfile, setUserProfile] = useState<{
    email?: string | null;
    name?: string | null;
    uid?: string | null;
  } | null>(null);
  const [onboardingBypassed, setOnboardingBypassed] = useState(false);
  const [forceOnboarding, setForceOnboarding] = useState(false);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [authToken, setAuthToken] = useState<string>("");
  const [authInitialized, setAuthInitialized] = useState<boolean>(false);

  // Settings form states
  const [apiKey, setApiKey] = useState("");
  const [query, setQuery] = useState("");
  const [persona, setPersona] = useState("");
  const [cap, setCap] = useState(15);
  const [hourlyCap, setHourlyCap] = useState(6);
  const [smartQuery, setSmartQuery] = useState(true);
  const [warmupMode, setWarmupMode] = useState(false);
  const [interval, setIntervalMin] = useState(20);
  const [minDelay, setMinDelay] = useState(10);
  const [maxDelay, setMaxDelay] = useState(45);
  const [wake, setWake] = useState(8);
  const [sleep, setSleep] = useState(23);
  const [autopilot, setAutopilot] = useState(false);

  const isRefreshingRef = useRef(false);
  const syncEtagRef = useRef<string | null>(null);
  const lastSyncAtRef = useRef<number>(0);
  const rateLimitedUntilRef = useRef<number>(0);
  const last429NoticeRef = useRef<number>(0);

  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const notify = useCallback((msg: string, error = false) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    const cleanMsg = error ? cleanErrorMessage(msg) : msg;
    setToast({ msg: cleanMsg, error });
    toastTimeoutRef.current = setTimeout(() => setToast(null), error ? 6500 : 3400);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const resetToken = params.get("token") || params.get("reset_token");
    const modeParam = params.get("mode");
    if (resetToken) {
      window.location.href = `/reset-password?token=${encodeURIComponent(resetToken)}`;
      return;
    }
    if (modeParam === "reset") {
      window.location.href = "/reset-password";
      return;
    }
    if (modeParam === "signin" || modeParam === "signup" || modeParam === "forgot") {
      window.location.href = `/login?mode=${modeParam}`;
      return;
    }

    localStorage.removeItem("xvibebot_demo_mode");

    const savedToken = localStorage.getItem("xvibebot_auth_token");
    const savedTenant = localStorage.getItem("xvibebot_tenant_id");
    const savedEmail = localStorage.getItem("xvibebot_user_email");
    const savedName = localStorage.getItem("xvibebot_user_name");
    const savedSkip = sessionStorage.getItem("xvibebot_onboarding_skipped");

    if (savedSkip === "true") setOnboardingBypassed(true);
    if (savedToken) setAuthToken(savedToken);
    if (savedTenant) setTenantId(savedTenant);
    if (savedEmail) {
      setUserProfile({
        email: savedEmail,
        name: savedName || savedEmail.split("@")[0],
      });
    }

    if (savedToken) {
      fetch(buildApiUrl("/api/auth/me"), {
        headers: { Authorization: `Bearer ${savedToken}` },
      })
        .then((r) => {
          if (r.ok) return r.json();
          if (r.status === 401) {
            localStorage.removeItem("xvibebot_auth_token");
            localStorage.removeItem("xvibebot_tenant_id");
            localStorage.removeItem("xvibebot_user_email");
            localStorage.removeItem("xvibebot_user_name");
            setAuthToken("");
            setUserProfile(null);
          }
          return null;
        })
        .then((d) => {
          if (d && d.email) {
            setUserProfile({ email: d.email, name: d.name, uid: d.uid });
            if (d.tenant_id) setTenantId(d.tenant_id);
          }
        })
        .catch(() => {})
        .finally(() => setAuthInitialized(true));
    } else {
      setAuthInitialized(true);
    }

    const savedTheme = localStorage.getItem("xvibebot_theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initialTheme = savedTheme === "dark" || (!savedTheme && prefersDark) ? "dark" : "light";
    setTheme(initialTheme);
    document.documentElement.classList.toggle("dark", initialTheme === "dark");

    const { data: sub } = subscribeToAuth((event, session) => {
      if (session?.user && session.access_token) {
        if (
          event === "INITIAL_SESSION" &&
          localStorage.getItem("xvibebot_auth_provider") === "local" &&
          localStorage.getItem("xvibebot_auth_token")
        ) {
          return;
        }
        const u = session.user;
        const uname = u.user_metadata?.name || u.email?.split("@")[0] || "Creator";
        setPending([]);
        setDrafts({});
        setHistory([]);
        setAnalytics(null);
        setConfig(null);
        setStatus(null);
        syncEtagRef.current = null;
        setReady(false);
        setTenantId(u.id);
        setAuthToken(session.access_token);
        setUserProfile({ email: u.email, name: uname, uid: u.id });
        localStorage.setItem("xvibebot_auth_token", session.access_token);
        localStorage.setItem("xvibebot_tenant_id", u.id);
        localStorage.setItem("xvibebot_auth_provider", "supabase");
        if (u.email) localStorage.setItem("xvibebot_user_email", u.email);
        localStorage.setItem("xvibebot_user_name", uname);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("dark", next === "dark");
      }
      if (typeof window !== "undefined") {
        localStorage.setItem("xvibebot_theme", next);
      }
      return next;
    });
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      if (isSupabaseConfigured) await signOutUser();
      await fetch(buildApiUrl("/api/auth/signout"), { method: "POST" });
    } catch {}
    if (typeof window !== "undefined") {
      localStorage.removeItem("xvibebot_auth_token");
      localStorage.removeItem("xvibebot_tenant_id");
      localStorage.removeItem("xvibebot_user_email");
      localStorage.removeItem("xvibebot_user_name");
      localStorage.removeItem("xvibebot_auth_provider");
      localStorage.removeItem("xvibebot_demo_mode");
      sessionStorage.removeItem("xvibebot_onboarding_skipped");
    }
    setAuthToken("");
    setUserProfile(null);
    setTenantId("");
    setStatus(null);
    setConfig(null);
    syncEtagRef.current = null;
    setPending([]);
    setDrafts({});
    setHistory([]);
    setAnalytics(null);
    setReady(false);
    setOnboardingBypassed(false);
    setForceOnboarding(false);
    notify("Signed out of SwarmX Studio.");
  }, [notify]);

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const method = (options.method || "GET").toUpperCase();
      const isReadSync = method === "GET";
      if (isReadSync && Date.now() < rateLimitedUntilRef.current) {
        return new Response(
          JSON.stringify({ detail: "Client paused briefly due to server rate limit." }),
          { status: 429, headers: { "Content-Type": "application/json", "X-RateLimit-Type": "transport" } }
        );
      }
      const headers = new Headers(options.headers || {});
      if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
      const isLongOp =
        url.includes("/api/browser/connect-session") ||
        url.includes("/api/agent/scan") ||
        url.includes("/api/swarm/");
      const timeoutMs = isLongOp ? 45000 : 25000;
      const controller = !options.signal ? new AbortController() : null;
      const timer = controller
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
      let res: Response;
      try {
        res = await fetch(buildApiUrl(url), {
          ...options,
          headers,
          signal: options.signal ?? controller?.signal,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw new Error("Request timed out — server took too long to respond. Please try again.");
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (res.status === 429) {
        const rlType = (res.headers.get("X-RateLimit-Type") || "").toLowerCase();
        // Business plan/queue/action caps and single AI failover warnings must NOT lock out background sync
        if (rlType !== "quota" && rlType !== "ai_provider") {
          const retryRaw = Number(res.headers.get("Retry-After") || "30");
          const waitSecs = Number.isFinite(retryRaw) ? Math.min(60, Math.max(10, retryRaw)) : 30;
          rateLimitedUntilRef.current = Date.now() + waitSecs * 1000;
          if (Date.now() - last429NoticeRef.current > 60000) {
            last429NoticeRef.current = Date.now();
            notify(`Server busy (429). Automatic background sync paused for ${waitSecs}s.`, true);
          }
        }
      }
      return res;
    },
    [authToken, notify]
  );

  const applyConfigToForm = useCallback((c: Record<string, any>) => {
    setConfig(c as AgentConfig);
    setQuery((c.search_query as string) || "");
    setPersona((c.persona_prompt as string) || "");
    setCap(Number(c.daily_action_cap) || 15);
    setHourlyCap(Number(c.hourly_action_cap) || 6);
    setSmartQuery(Boolean(c.smart_query_enabled ?? true));
    setWarmupMode(Boolean(c.warmup_mode));
    setIntervalMin(Number(c.polling_interval_minutes) || 20);
    setMinDelay(Number(c.min_cooldown_minutes) || 10);
    setMaxDelay(Number(c.max_cooldown_minutes) || 45);
    setWake(c.active_hours_start ?? 8);
    setSleep(c.active_hours_end ?? 23);
    setAutopilot(Boolean(c.auto_pilot_mode));
  }, []);

  const applyPendingList = useCallback((list: TweetItem[]) => {
    setPending(list);
    setDrafts((prev) => {
      const next = { ...prev };
      list.forEach((i) => {
        if (next[i.tweet_id] === undefined) next[i.tweet_id] = i.generated_text || "";
      });
      return next;
    });
  }, []);

  const refresh = useCallback(
    async (includeAnalytics = false, forceSync = false) => {
      if (isRefreshingRef.current) return;
      if (Date.now() < rateLimitedUntilRef.current) return;
      isRefreshingRef.current = true;
      try {
        const syncHeaders: Record<string, string> = {};
        if (!forceSync && syncEtagRef.current) {
          syncHeaders["If-None-Match"] = syncEtagRef.current;
        }
        const calls: Promise<Response>[] = [
          apiFetch("/api/dashboard/sync", { headers: syncHeaders }),
        ];
        if (includeAnalytics) calls.push(apiFetch("/api/analytics"));
        const [syncRes, aRes] = await Promise.all(calls);
        lastSyncAtRef.current = Date.now();

        if (syncRes && syncRes.status === 304) {
          const etag304 = syncRes.headers.get("ETag");
          if (etag304) syncEtagRef.current = etag304;
        } else if (syncRes && syncRes.ok) {
          const nextEtag = syncRes.headers.get("ETag");
          if (nextEtag) syncEtagRef.current = nextEtag;
          const payload = await syncRes.json();
          if (payload.status) setStatus(payload.status);
          if (Array.isArray(payload.pending)) applyPendingList(payload.pending);
        }
        if (aRes && aRes.ok) setAnalytics(await aRes.json());
      } catch {
      } finally {
        isRefreshingRef.current = false;
        setReady(true);
      }
    },
    [apiFetch, applyPendingList]
  );

  const loadConfig = useCallback(async () => {
    try {
      const res = await apiFetch("/api/config");
      if (res.ok) applyConfigToForm(await res.json());
    } catch {}
  }, [apiFetch, applyConfigToForm]);

  const bootstrapDashboard = useCallback(async () => {
    if (Date.now() < rateLimitedUntilRef.current) {
      setReady(true);
      return;
    }
    try {
      const res = await apiFetch("/api/dashboard/bootstrap");
      if (res.ok) {
        const nextEtag = res.headers.get("ETag");
        if (nextEtag) syncEtagRef.current = nextEtag;
        lastSyncAtRef.current = Date.now();
        const data = await res.json();
        if (data.user && data.user.email) {
          setUserProfile({ email: data.user.email, name: data.user.name, uid: data.user.uid });
          if (data.user.tenant_id) setTenantId(data.user.tenant_id);
        }
        if (data.config) applyConfigToForm(data.config);
        if (data.status) setStatus(data.status);
        if (Array.isArray(data.pending)) applyPendingList(data.pending);
      }
    } catch {
    } finally {
      setReady(true);
    }
  }, [apiFetch, applyConfigToForm, applyPendingList]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch("/api/history?limit=60");
      if (res.ok) setHistory(await res.json());
    } catch {}
  }, [apiFetch]);

  const isUserAuthenticated = Boolean(userProfile?.email || authToken);
  const onboardingDone =
    typeof window !== "undefined" &&
    Boolean(tenantId) &&
    localStorage.getItem(`swarm_onboarding_done_${tenantId}`) === "true";
  const showOnboarding = Boolean(
    ready && (forceOnboarding || (!status?.is_logged_in && !onboardingDone && !onboardingBypassed))
  );
  const isXConnected = Boolean(status?.is_logged_in);

  useEffect(() => {
    if (!isUserAuthenticated) return;
    void bootstrapDashboard();
  }, [isUserAuthenticated, bootstrapDashboard]);

  useEffect(() => {
    if (!isUserAuthenticated || !ready || showOnboarding || !isXConnected) return;
    apiFetch("/api/analytics")
      .then(async (res) => {
        if (res.ok) setAnalytics(await res.json());
      })
      .catch(() => {});
    void loadHistory();

    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (Date.now() < rateLimitedUntilRef.current) return;
      void refresh(false);
    }, 30000);

    const tAnalytics = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (Date.now() < rateLimitedUntilRef.current) return;
      apiFetch("/api/analytics")
        .then(async (res) => {
          if (res.ok) setAnalytics(await res.json());
        })
        .catch(() => {});
    }, 180000);

    const handleVisibility = () => {
      if (!document.hidden && Date.now() - lastSyncAtRef.current >= 15000) {
        void refresh(false);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(t);
      clearInterval(tAnalytics);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isUserAuthenticated, ready, showOnboarding, isXConnected, refresh, loadHistory, apiFetch]);

  const toggleAgent = async () => {
    if (!status) return;
    const next = !status.is_active;
    setBusy((p) => ({ ...p, toggle: true }));
    try {
      const res = await apiFetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: next }),
      });
      if (res.ok) {
        notify(next ? "Studio active" : "Studio paused");
        await refresh(false, true);
      } else {
        notify(await extractApiError(res, "Could not toggle studio"), true);
      }
    } catch {
      notify("Connection error toggling studio", true);
    } finally {
      setBusy((p) => ({ ...p, toggle: false }));
    }
  };

  const saveSettings = async (silent = false) => {
    if (!silent) setBusy((p) => ({ ...p, save: true }));
    try {
      const payload: Record<string, unknown> = {
        auto_pilot_mode: autopilot,
        polling_interval_minutes: Number(interval) || 20,
        daily_action_cap: Number(cap) || 15,
        hourly_action_cap: Number(hourlyCap) || 6,
        smart_query_enabled: smartQuery,
        warmup_mode: warmupMode,
        min_cooldown_minutes: Number(minDelay) || 10,
        max_cooldown_minutes: Number(maxDelay) || 45,
        active_hours_start: Number(wake) || 0,
        active_hours_end: Number(sleep) || 23,
        search_query: query.trim(),
        persona_prompt: persona.trim(),
        selected_model: "auto",
      };
      if (apiKey.trim()) payload.api_key = apiKey.trim();
      const res = await apiFetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setConfig(await res.json());
        setApiKey("");
        if (!silent) notify("Studio settings saved");
        await refresh(false, true);
      } else if (!silent) {
        notify(await extractApiError(res, "Could not save settings"), true);
      }
    } catch {
      if (!silent) notify("Failed to save settings", true);
    } finally {
      if (!silent) setBusy((p) => ({ ...p, save: false }));
    }
  };

  const verifyKey = async () => {
    setBusy((p) => ({ ...p, key: true }));
    try {
      const res = await apiFetch("/api/ai/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: apiKey.trim() || null }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.success) {
          setApiKey("");
          notify("AI API key verified successfully");
          void loadConfig();
        } else {
          notify(d.hint || d.error || "Key not accepted", true);
        }
      } else {
        notify(await extractApiError(res, "API key verification failed"), true);
      }
    } catch {
      notify("Failed to verify API key", true);
    } finally {
      setBusy((p) => ({ ...p, key: false }));
    }
  };

  const scan = async () => {
    setScanning(true);
    const baselinePending = pending.length;
    try {
      const res = await apiFetch("/api/trigger-scrape", { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        if (d.status === "not_logged_in" || d.status === "missing_api_key") {
          notify(d.message || "Please connect your X account first", true);
          setScanning(false);
        } else {
          notify("Scanning your niche feed for conversations...");
          let attempts = 0;
          const pollInterval = setInterval(async () => {
            attempts++;
            let added = false;
            try {
              const pRes = await apiFetch("/api/pending");
              if (pRes.ok) {
                const list: TweetItem[] = await pRes.json();
                applyPendingList(list);
                if (list.length > baselinePending) added = true;
              }
            } catch {}
            if (added || attempts >= 3) {
              clearInterval(pollInterval);
              setScanning(false);
              void refresh(false, true);
            }
          }, 5000);
        }
      } else {
        notify(await extractApiError(res, "Feed scan failed"), true);
        setScanning(false);
      }
    } catch {
      notify("Failed to trigger feed scan", true);
      setScanning(false);
    }
  };

  const refreshBrief = async () => {
    setRefreshingBrief(true);
    try {
      const res = await apiFetch("/api/analytics?refresh_brief=true");
      if (res.ok) {
        setAnalytics(await res.json());
        notify("Strategy Brief refreshed");
      } else {
        notify(await extractApiError(res, "Could not refresh brief"), true);
      }
    } catch {
      notify("Could not refresh strategy brief", true);
    } finally {
      setRefreshingBrief(false);
    }
  };

  const createOriginal = async (mode: "auto" | "post" | "thread", topic?: string) => {
    setCreating(mode);
    try {
      const topicSeed = (topic || "").trim() || query.trim() || null;
      const res = await apiFetch("/api/generate-original", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, custom_topic: topicSeed }),
      });
      if (res.ok) {
        const c = await res.json();
        notify(`New ${c.action_type || mode} added to your Queue`);
        setTab("queue");
        await refresh(false, true);
      } else {
        notify(await extractApiError(res, `Could not create ${mode}`), true);
      }
    } catch {
      notify(`Could not create ${mode}`, true);
    } finally {
      setCreating(null);
    }
  };

  const draftFromTopic = async (topic: RadarTopic) => {
    try {
      const res = await apiFetch("/api/radar/draft-from-topic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: topic.title,
          source: topic.source || "Web Radar",
          url: topic.url,
          hook_summary: topic.hook_summary || topic.summary || "",
          suggested_query: topic.suggested_query || "",
          draft_type: "tweet",
        }),
      });
      if (res.ok) {
        notify("Drafted post from Topic Radar → Queue");
        setTab("queue");
        await refresh(false, true);
      } else {
        notify(await extractApiError(res, "Could not draft from topic"), true);
      }
    } catch {
      notify("Could not draft from topic", true);
    }
  };

  const regenerate = async (id: string) => {
    setBusy((p) => ({ ...p, [`r_${id}`]: true }));
    try {
      const res = await apiFetch(`/api/regenerate/${id}`, { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        setDrafts((p) => ({ ...p, [id]: d.generated_text || "" }));
        notify("Fresh draft generated");
        void refresh(false, true);
      } else {
        notify(await extractApiError(res, "Could not rewrite draft"), true);
      }
    } catch {
      notify("Failed to regenerate draft", true);
    } finally {
      setBusy((p) => ({ ...p, [`r_${id}`]: false }));
    }
  };

  const generateAngles = async (id: string) => {
    setBusy((p) => ({ ...p, [`v_${id}`]: true }));
    try {
      const res = await apiFetch(`/api/queue/${id}/variants`, { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        const newVariantsJson = d.variants_json || (d.variants ? JSON.stringify(d.variants) : null);
        if (newVariantsJson) {
          setPending((prev) =>
            prev.map((item) =>
              item.tweet_id === id ? { ...item, variants_json: newVariantsJson } : item
            )
          );
          const keys = Object.keys(d.variants || {});
          if (keys.length > 0) {
            setVariantSel((p) => ({ ...p, [id]: keys[0] }));
            setDrafts((p) => ({ ...p, [id]: d.variants[keys[0]] }));
          }
        }
        notify("Generated 3 alternative angles");
        void refresh(false, true);
      } else {
        notify(await extractApiError(res, "Could not generate 3 angles"), true);
      }
    } catch {
      notify("Failed to generate angles", true);
    } finally {
      setBusy((p) => ({ ...p, [`v_${id}`]: false }));
    }
  };

  const approve = async (id: string, random: boolean, defaultLike?: boolean) => {
    const key = `${random ? "s" : "p"}_${id}`;
    setBusy((p) => ({ ...p, [key]: true }));
    const shouldLikeVal =
      likeOverrides[id] !== undefined ? likeOverrides[id] : Boolean(defaultLike);
    try {
      const fallbackText = pending.find((p) => p.tweet_id === id)?.generated_text || "";
      const textToSend = (drafts[id] !== undefined ? drafts[id] : fallbackText).trim();
      const res = await apiFetch(`/api/approve/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          custom_text: textToSend,
          schedule_random: random,
          should_like: shouldLikeVal,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        notify(
          random
            ? `Scheduled in ~${d.minutes_from_now} min`
            : d.status === "dispatching"
            ? "Queued for immediate publishing to X"
            : "Posted to X"
        );
        await refresh(false, true);
        void loadHistory();
      } else {
        notify(await extractApiError(res, "Action failed"), true);
      }
    } catch {
      notify("Publish action failed", true);
    } finally {
      setBusy((p) => ({ ...p, [key]: false }));
    }
  };

  const skip = async (id: string) => {
    try {
      const res = await apiFetch(`/api/reject/${id}`, { method: "POST" });
      if (!res.ok) {
        notify(await extractApiError(res, "Could not reject draft"), true);
      } else {
        setPending((p) => p.filter((i) => i.tweet_id !== id));
        notify("Draft skipped · Voice Memory updated");
        void refresh(false, true);
        void loadHistory();
      }
    } catch {
      notify("Could not skip draft", true);
    }
  };

  const clearStaleDrafts = async () => {
    setBusy((p) => ({ ...p, clear_stale: true }));
    try {
      const res = await apiFetch("/api/queue/clear-stale", { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        notify(d.message || "Expired stale drafts");
        await refresh(false, true);
      } else {
        notify(await extractApiError(res, "Could not clear stale drafts"), true);
      }
    } catch {
      notify("Failed to clear stale drafts", true);
    } finally {
      setBusy((p) => ({ ...p, clear_stale: false }));
    }
  };

  const clearAllPending = async () => {
    if (!confirm("Dismiss all pending drafts in your approval queue?")) return;
    setBusy((p) => ({ ...p, clear_all: true }));
    try {
      const res = await apiFetch("/api/queue/clear-all", { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        notify(d.message || "Cleared pending queue");
        await refresh(false, true);
      } else {
        notify(await extractApiError(res, "Could not clear queue"), true);
      }
    } catch {
      notify("Failed to clear queue", true);
    } finally {
      setBusy((p) => ({ ...p, clear_all: false }));
    }
  };

  // Loading splash before auth check finishes
  if (!authInitialized && !isUserAuthenticated) {
    return (
      <div className="min-h-screen bg-light-background dark:bg-dark-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <div className="w-6 h-6 border-2 border-brand-violet border-t-transparent rounded-full animate-spin" />
          <span className="font-label text-label-md">Loading SwarmX...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated -> Swarm Landing
  if (!isUserAuthenticated) {
    return (
      <LandingView
        theme={theme}
        onToggleTheme={toggleTheme}
        onLaunchStudio={(initialMode = "signup") => {
          if (typeof window !== "undefined") {
            window.location.href = `/login?mode=${initialMode}`;
          }
        }}
      />
    );
  }

  // Wait for tenant status bootstrap
  if (!ready) {
    return (
      <div className="min-h-screen bg-light-background dark:bg-dark-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <div className="w-6 h-6 border-2 border-brand-violet border-t-transparent rounded-full animate-spin" />
          <span className="font-label text-label-md">Preparing your Studio...</span>
        </div>
      </div>
    );
  }

  // 8-Step Onboarding Wizard for new users (or if re-opened from Settings)
  if (showOnboarding) {
    return (
      <OnboardingConnectView
        userEmail={userProfile?.email}
        userName={userProfile?.name}
        tenantId={tenantId}
        planTier={status?.plan_tier}
        trialDaysRemaining={status?.trial_days_remaining}
        isLoggedIn={Boolean(status?.is_logged_in)}
        linkedUsername={status?.linked_username}
        supportsInteractiveBrowser={status?.supports_interactive_browser ?? true}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSignOut={handleSignOut}
        apiFetch={apiFetch}
        onSessionConnected={async () => {
          await refresh(false, true);
          await loadHistory();
        }}
        onContinueToStudio={() => {
          setForceOnboarding(false);
          setOnboardingBypassed(true);
          if (typeof window !== "undefined") {
            sessionStorage.setItem("xvibebot_onboarding_skipped", "true");
          }
          void bootstrapDashboard();
        }}
      />
    );
  }

  const recentLogs = status?.recent_logs || [];

  return (
    <div className="min-h-screen w-full flex flex-col bg-light-background dark:bg-dark-background text-light-on-surface dark:text-dark-on-surface font-body antialiased transition-colors duration-200">
      {/* TOP GRADIENT HEADER BAR */}
      <header className="h-16 flex items-stretch shrink-0 sticky top-0 z-40 bg-light-background/90 dark:bg-dark-background/90 backdrop-blur-md">
        {/* Left Logo Cutout */}
        <div className="w-36 sm:w-44 bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-gutter-lg sm:px-gutter-xl flex items-center gap-gutter-sm shrink-0 rounded-br-xl">
          <button
            type="button"
            onClick={() => setTab("dashboard")}
            className="font-headline text-headline-md font-bold tracking-tight swarm-logo-gradient"
          >
            SwarmX
          </button>
        </div>

        {/* Violet-Magenta Gradient Top Bar */}
        <div className="flex-1 bg-gradient-to-r from-brand-violet to-brand-magenta rounded-bl-xl rounded-br-xl mr-gutter-sm sm:mr-gutter-lg px-gutter-md sm:px-gutter-xl flex items-center justify-between gap-gutter-md">
          {/* Search */}
          <div className="flex items-center gap-gutter-sm px-gutter-lg py-1.5 rounded-full bg-light-surface-container-lowest/15 text-light-on-primary w-full max-w-sm border border-light-surface-container-lowest/15">
            <span className="material-symbols-outlined text-[18px]">search</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search drafts, @handles, repo..."
              className="bg-transparent border-0 p-0 text-body-sm text-light-on-primary placeholder:text-light-on-primary/80 focus:outline-none focus:ring-0 w-full"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="text-light-on-primary/80 hover:text-light-on-primary"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>

          {/* Right Icons */}
          <div className="flex items-center gap-gutter-sm sm:gap-gutter-md shrink-0 relative">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle Light and Dark theme"
              className="w-8 h-8 rounded-full hover:bg-light-surface-container-lowest/15 text-light-on-primary flex items-center justify-center transition-colors"
            >
              <span className="material-symbols-outlined text-[20px]">
                {theme === "dark" ? "light_mode" : "dark_mode"}
              </span>
            </button>

            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifMenu((v) => !v);
                  setShowAccountMenu(false);
                }}
                aria-label="Notifications"
                className="relative w-8 h-8 rounded-full hover:bg-light-surface-container-lowest/15 text-light-on-primary flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">notifications</span>
                {(recentLogs.length > 0 || pending.length > 0) && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-warning" />
                )}
              </button>

              {showNotifMenu && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md soft-card z-50 text-light-on-surface dark:text-dark-on-surface">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
                    <span className="font-headline text-title-md">Studio Activity</span>
                    <button
                      type="button"
                      onClick={() => setShowNotifMenu(false)}
                      className="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1.5">
                    {recentLogs.length === 0 ? (
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant py-2">
                        {pending.length} drafts waiting · {status?.is_logged_in ? "X live" : "X not connected"}
                      </p>
                    ) : (
                      recentLogs.slice(0, 6).map((l, i) => (
                        <div
                          key={i}
                          className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low px-2.5 py-1.5 font-body text-body-sm"
                        >
                          {l.message}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Account Circle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowAccountMenu((v) => !v);
                  setShowNotifMenu(false);
                }}
                aria-label="Account menu"
                className="w-8 h-8 rounded-full bg-light-surface-container-lowest/20 hover:bg-light-surface-container-lowest/30 text-light-on-primary flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">account_circle</span>
              </button>

              {showAccountMenu && (
                <div className="absolute right-0 mt-2 w-60 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md soft-card z-50 text-light-on-surface dark:text-dark-on-surface flex flex-col gap-1">
                  <div className="px-2 py-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant mb-1">
                    <p className="font-headline text-title-md truncate">
                      {userProfile?.name || "Creator"}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {status?.is_logged_in
                        ? status.linked_username || "X Connected"
                        : userProfile?.email || "X Disconnected"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAccountMenu(false);
                      setConnectModalOpen(true);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high font-label text-label-md"
                  >
                    X Account Connection
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAccountMenu(false);
                      setBillingModalOpen(true);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high font-label text-label-md"
                  >
                    Plan &amp; Quota
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAccountMenu(false);
                      setTab("settings");
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high font-label text-label-md"
                  >
                    Studio Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAccountMenu(false);
                      void handleSignOut();
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-light-error-container/50 text-light-error dark:text-dark-error font-label text-label-md"
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* BODY: LEFT FLOATING GRADIENT ICON RAIL + MAIN VIEWPORT + RIGHT TAB */}
      <div className="flex-1 flex pb-24 lg:pb-gutter-xl pt-gutter-lg relative">
        {/* LEFT FLOATING GRADIENT ICON RAIL (Desktop) */}
        <aside className="hidden lg:block w-0 shrink-0">
          <nav
            aria-label="Studio Navigation"
            className="fixed left-0 top-1/2 -translate-y-1/2 z-30 w-14 py-gutter-lg rounded-r-xl bg-gradient-to-b from-brand-violet to-brand-magenta flex flex-col items-center gap-gutter-lg text-light-on-primary soft-card"
          >
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-label={item.label}
                  title={item.label}
                  className={`w-10 h-10 rounded-md flex items-center justify-center relative transition-all active:scale-95 ${
                    active
                      ? "bg-light-surface-container-lowest/25"
                      : "hover:bg-light-surface-container-lowest/15"
                  }`}
                >
                  <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                  {item.id === "queue" && pending.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-light-surface-container-lowest text-light-primary font-mono text-[10px] flex items-center justify-center">
                      {pending.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setBillingModalOpen(true)}
            aria-label="Plan and Billing"
            title="Plan & Quota"
            className="fixed bottom-6 left-2 z-30 w-10 h-10 rounded-full bg-gradient-to-br from-brand-violet to-brand-magenta text-light-on-primary flex items-center justify-center soft-card hover:scale-105 transition-transform"
          >
            <span className="material-symbols-outlined text-[18px]">diamond</span>
          </button>
        </aside>

        {/* CENTER-RIGHT FLOATING QUICK ACTION TAB */}
        <button
          type="button"
          onClick={() => {
            if (tab === "queue") setCreateDraftOpen(true);
            else if (tab === "dashboard") setConnectModalOpen(true);
            else setTab("settings");
          }}
          aria-label="Quick Studio Controls"
          className="hidden sm:flex fixed right-0 top-1/2 -translate-y-1/2 z-30 w-10 h-11 rounded-l-md bg-gradient-to-b from-brand-violet to-brand-magenta text-light-on-primary items-center justify-center soft-card hover:w-11 transition-all"
        >
          <span className="material-symbols-outlined text-[20px]">settings</span>
        </button>

        {/* MAIN CONTENT AREA */}
        <main className="w-full lg:w-[80%] mx-auto px-gutter-lg lg:px-0 min-w-0">
          {tab === "dashboard" && (
            <StudioDashboardView
              status={status}
              analytics={analytics}
              pending={pending}
              scanning={scanning}
              refreshingBrief={refreshingBrief}
              togglingAgent={Boolean(busy.toggle)}
              onScan={scan}
              onToggleAgent={toggleAgent}
              onRefreshBrief={refreshBrief}
              onGoQueue={() => setTab("queue")}
              onGoSwarm={() => setTab("swarm")}
              onOpenConnect={() => setConnectModalOpen(true)}
              onDraftFromTopic={draftFromTopic}
              apiFetch={apiFetch}
              cachedSwarmAgents={swarmAgents}
              onSwarmAgentsLoaded={setSwarmAgents}
              cachedRadarTopics={radarTopics}
              onRadarTopicsLoaded={setRadarTopics}
            />
          )}

          {tab === "swarm" && (
            <SwarmBoardView
              apiFetch={apiFetch}
              notify={notify}
              pending={pending}
              history={history}
              isXConnected={Boolean(status?.is_logged_in)}
              searchQuery={searchQuery}
              onQuickApprove={(id) => approve(id, false)}
              onGoQueue={() => setTab("queue")}
              cachedAgents={swarmAgents}
              onAgentsUpdated={setSwarmAgents}
            />
          )}

          {tab === "queue" && (
            <QueueView
              pending={pending}
              drafts={drafts}
              setDrafts={setDrafts}
              variantSel={variantSel}
              setVariantSel={setVariantSel}
              likeOverrides={likeOverrides}
              setLikeOverrides={setLikeOverrides}
              queueSort={queueSort}
              setQueueSort={setQueueSort}
              busy={busy}
              creating={creating}
              status={status}
              userName={userProfile?.name}
              searchQuery={searchQuery}
              onApprove={approve}
              onSkip={skip}
              onRegenerate={regenerate}
              onGenerateAngles={generateAngles}
              onCreateOriginal={createOriginal}
              onClearStale={clearStaleDrafts}
              onClearAll={clearAllPending}
              createModalOpen={createDraftOpen}
              setCreateModalOpen={setCreateDraftOpen}
              createSeedTopic={createSeedTopic}
              setCreateSeedTopic={setCreateSeedTopic}
            />
          )}

          {tab === "history" && (
            <HistoryView
              history={history}
              analytics={analytics}
              status={status}
              userName={userProfile?.name}
              searchQuery={searchQuery}
              onReuseAngle={(seed) => {
                setCreateSeedTopic(seed);
                setTab("queue");
                setCreateDraftOpen(true);
              }}
            />
          )}

          {tab === "settings" && (
            <SettingsView
              status={status}
              config={config}
              query={query}
              setQuery={setQuery}
              persona={persona}
              setPersona={setPersona}
              cap={cap}
              setCap={setCap}
              hourlyCap={hourlyCap}
              setHourlyCap={setHourlyCap}
              smartQuery={smartQuery}
              setSmartQuery={setSmartQuery}
              warmupMode={warmupMode}
              setWarmupMode={setWarmupMode}
              interval={interval}
              setIntervalMin={setIntervalMin}
              minDelay={minDelay}
              setMinDelay={setMinDelay}
              maxDelay={maxDelay}
              setMaxDelay={setMaxDelay}
              wake={wake}
              setWake={setWake}
              sleep={sleep}
              setSleep={setSleep}
              autopilot={autopilot}
              setAutopilot={setAutopilot}
              apiKey={apiKey}
              setApiKey={setApiKey}
              busy={busy}
              onSaveSettings={() => saveSettings(false)}
              onVerifyKey={verifyKey}
              onOpenConnect={() => setConnectModalOpen(true)}
              onOpenBilling={() => setBillingModalOpen(true)}
              onRerunOnboarding={() => setForceOnboarding(true)}
              onSignOut={handleSignOut}
            />
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav
        aria-label="Mobile Studio Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-light-surface-container-lowest/95 dark:bg-dark-surface-container/95 backdrop-blur-md border-t border-light-outline-variant dark:border-dark-outline-variant px-2 py-1.5 flex items-center justify-around"
      >
        {NAV_ITEMS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg transition-colors ${
                active
                  ? "text-brand-violet dark:text-dark-primary"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
              <span className="font-label text-[10px]">{item.label}</span>
              {item.id === "queue" && pending.length > 0 && (
                <span className="absolute top-0.5 right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-brand-violet text-white font-mono text-[9px] flex items-center justify-center">
                  {pending.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* MODALS */}
      <ConnectAccountModal
        isOpen={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        isLoggedIn={Boolean(status?.is_logged_in)}
        linkedUsername={status?.linked_username}
        supportsInteractiveBrowser={status?.supports_interactive_browser ?? true}
        onSessionUpdated={() => void refresh(false, true)}
        apiFetch={apiFetch}
        notify={notify}
      />

      <BillingModal
        isOpen={billingModalOpen}
        onClose={() => setBillingModalOpen(false)}
        apiFetch={apiFetch}
        notify={notify}
      />

      {/* TOAST */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 right-6 z-50 flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface soft-card toast-anim max-w-md"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              toast.error ? "bg-light-error" : "bg-brand-violet"
            }`}
          />
          <span className="font-body text-body-sm">{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
