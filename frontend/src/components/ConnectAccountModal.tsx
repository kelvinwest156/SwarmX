"use client";

import React, { useState, useEffect } from "react";
import Spinner from "@/components/Spinner";
import { buildApiUrl } from "@/lib/api";
import {
  connectViaSwarmXExtension,
  isSwarmXExtensionInstalled,
  subscribeSwarmXExtension,
} from "@/lib/extensionConnect";

interface ConnectAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLoggedIn: boolean;
  linkedUsername?: string | null;
  supportsInteractiveBrowser?: boolean;
  onSessionUpdated: () => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  notify: (msg: string, isError?: boolean) => void;
}

export default function ConnectAccountModal({
  isOpen,
  onClose,
  isLoggedIn,
  linkedUsername,
  supportsInteractiveBrowser = true,
  onSessionUpdated,
  apiFetch,
  notify,
}: ConnectAccountModalProps) {
  const [activeTab, setActiveTab] = useState<"browser" | "token">("browser");
  const [extInstalled, setExtInstalled] = useState<boolean>(() => isSwarmXExtensionInstalled());
  const [extConnecting, setExtConnecting] = useState(false);
  const [windowOpened, setWindowOpened] = useState(false);
  const [authToken, setAuthToken] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isConnectingToken, setIsConnectingToken] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [showGuide, setShowGuide] = useState(true);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    return subscribeSwarmXExtension(() => setExtInstalled(true));
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveTab("browser");
      setShowGuide(true);
      setFeedback(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !windowOpened || isLoggedIn) return;
    let isCancelled = false;
    let attempts = 0;
    const interval = setInterval(async () => {
      attempts++;
      if (attempts > 20) {
        clearInterval(interval);
        setWindowOpened(false);
        return;
      }
      try {
        const res = await apiFetch("/api/browser/check-session", { method: "POST" });
        if (res.status === 429) {
          clearInterval(interval);
          setWindowOpened(false);
          setFeedback({
            text: "Server rate limit active (429). Please wait a moment before trying again.",
            isError: true,
          });
          return;
        }
        const data = await res.json();
        if (!isCancelled && res.ok && data.is_logged_in) {
          clearInterval(interval);
          setWindowOpened(false);
          const handle = data.linked_username
            ? data.linked_username.startsWith("@")
              ? data.linked_username
              : `@${data.linked_username}`
            : "your account";
          notify(`Verified active session for ${handle}!`);
          setFeedback({
            text: `Connected ${handle}! Your session is verified and active.`,
            isError: false,
          });
          onSessionUpdated();
          setTimeout(() => {
            if (!isCancelled) onClose();
          }, 1200);
        }
      } catch {}
    }, 5000);

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [isOpen, windowOpened, isLoggedIn, apiFetch, notify, onSessionUpdated, onClose]);

  if (!isOpen) return null;

  const displayHandle = !linkedUsername
    ? "Connected account"
    : linkedUsername.startsWith("@")
    ? linkedUsername
    : `@${linkedUsername}`;

  const handleConnectExtension = async () => {
    if (extConnecting) return;
    setExtConnecting(true);
    setFeedback({
      text: "Opening X sign-in window... Sign into X and it will close automatically.",
      isError: false,
    });
    try {
      const extRes = await connectViaSwarmXExtension();
      if (!extRes.ok || !extRes.cookies?.length) {
        setFeedback({
          text: extRes.error || "Could not read X session from browser window.",
          isError: !extRes.cancelled,
        });
        return;
      }
      setFeedback({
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
        notify(data.message || `Connected as ${data.linked_username || "your account"}!`);
        onSessionUpdated();
        onClose();
      } else {
        setFeedback({
          text: data.message || data.detail || "X rejected or expired this session.",
          isError: true,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        text: err instanceof Error ? err.message : "Failed to connect X session.",
        isError: true,
      });
    } finally {
      setExtConnecting(false);
    }
  };

  const handleLaunchBrowser = async () => {
    setFeedback(null);
    setWindowOpened(true);
    try {
      const res = await apiFetch("/api/browser/launch-login", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setWindowOpened(false);
        if (res.status === 400) {
          setActiveTab("token");
          setShowGuide(true);
        }
        throw new Error(data.detail || "Failed to open browser.");
      }
      setFeedback({
        text: "Private sign-in window opened. Sign into X — SwarmX will verify and close it automatically.",
        isError: false,
      });
    } catch (err: unknown) {
      setWindowOpened(false);
      setFeedback({
        text: err instanceof Error ? err.message : "Could not launch browser.",
        isError: true,
      });
    }
  };

  const handleVerify = async () => {
    setIsVerifying(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/browser/check-session", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.is_logged_in) {
        notify(`Session verified live (${data.linked_username || "connected"}).`);
        onSessionUpdated();
        onClose();
      } else if (res.ok && data.login_in_progress) {
        setFeedback({
          text: "Your X sign-in window is still open. Finish signing in on X, then click Re-check.",
          isError: false,
        });
      } else {
        setFeedback({
          text: "No active X session detected yet.",
          isError: true,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        text: err instanceof Error ? err.message : "Verification check failed.",
        isError: true,
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleConnectToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isConnectingToken) return;
    const cleanToken = authToken.trim();
    if (!cleanToken) {
      setFeedback({ text: "Please enter your X auth_token cookie or session JSON.", isError: true });
      return;
    }
    setIsConnectingToken(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/browser/connect-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auth_token: cleanToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.is_logged_in) {
        notify(data.message || `Connected as ${data.linked_username || "your account"}!`);
        onSessionUpdated();
        setAuthToken("");
        onClose();
      } else {
        setFeedback({
          text: data.message || "X rejected or expired this session token. Please copy a fresh auth_token.",
          isError: true,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        text: err instanceof Error ? err.message : "Failed to connect token.",
        isError: true,
      });
    } finally {
      setIsConnectingToken(false);
    }
  };

  const handleDisconnect = async () => {
    setIsDisconnecting(true);
    setFeedback(null);
    try {
      const res = await apiFetch("/api/browser/disconnect", { method: "POST" });
      if (res.ok) {
        notify("X account disconnected.");
        onSessionUpdated();
        onClose();
      } else {
        setFeedback({ text: "Could not disconnect X session.", isError: true });
      }
    } catch (err: unknown) {
      setFeedback({
        text: err instanceof Error ? err.message : "Could not disconnect X session.",
        isError: true,
      });
    } finally {
      setIsDisconnecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-account-title"
        onClick={(e) => e.stopPropagation()}
        className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface p-0 w-full max-w-md soft-card modal-pop my-auto"
      >
        <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
          <h2 id="connect-account-title" className="font-headline text-title-lg">
            X Account Connection
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </header>

        <div className="p-gutter-xl flex flex-col gap-gutter-md">
          {isLoggedIn ? (
            <>
              <div className="flex items-center justify-between p-gutter-md rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container-low">
                <span className="font-label text-label-lg">{displayHandle}</span>
                <span className="px-2.5 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm">
                  Live
                </span>
              </div>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Your X password is never stored. Sessions run in an isolated, encrypted workspace.
              </p>

              {feedback && (
                <div
                  className={`rounded-lg p-gutter-sm text-body-sm ${
                    feedback.isError
                      ? "bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container"
                      : "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div className="flex items-center justify-between gap-gutter-sm pt-gutter-xs">
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={isDisconnecting}
                  className="inline-flex items-center justify-center gap-1.5 px-gutter-md py-2 rounded-full border border-light-error/30 text-light-error dark:text-dark-error font-label text-label-md disabled:opacity-70"
                >
                  {isDisconnecting && <Spinner className="w-3.5 h-3.5" />}
                  <span>{isDisconnecting ? "Disconnecting..." : "Disconnect"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleVerify}
                  disabled={isVerifying}
                  className="inline-flex items-center justify-center gap-1.5 px-gutter-lg py-2 rounded-full bg-brand-violet text-light-on-primary font-label text-label-md active:scale-95 transition-transform disabled:opacity-75"
                >
                  {isVerifying && <Spinner className="w-3.5 h-3.5" />}
                  <span>{isVerifying ? "Checking..." : "Re-check Session"}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 p-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                <button
                  type="button"
                  onClick={() => setActiveTab("browser")}
                  className={`py-1.5 rounded-full font-label text-label-sm transition-all ${
                    activeTab === "browser"
                      ? "bg-brand-violet text-light-on-primary"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  }`}
                >
                  1. Sign-in Window
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("token")}
                  className={`py-1.5 rounded-full font-label text-label-sm transition-all ${
                    activeTab === "token"
                      ? "bg-brand-violet text-light-on-primary"
                      : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  }`}
                >
                  2. Token (Failover)
                </button>
              </div>

              {activeTab === "browser" ? (
                supportsInteractiveBrowser ? (
                  <div className="flex flex-col gap-gutter-sm">
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Opens a clean private browser window to sign into X. SwarmX detects and encrypts your session automatically.
                    </p>
                    <button
                      type="button"
                      onClick={handleLaunchBrowser}
                      className="w-full py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md"
                    >
                      {windowOpened ? "Open Sign-in Window Again" : "Open X Sign-in Window"}
                    </button>
                    <button
                      type="button"
                      onClick={handleVerify}
                      disabled={isVerifying}
                      className="w-full py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md inline-flex items-center justify-center gap-1.5 disabled:opacity-70"
                    >
                      {isVerifying && <Spinner className="w-3.5 h-3.5" />}
                      <span>{isVerifying ? "Checking..." : "Verify X Connection"}</span>
                    </button>
                  </div>
                ) : extInstalled ? (
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex items-center gap-2 text-success font-label text-label-sm">
                      <span className="w-2 h-2 rounded-full bg-success" />
                      <span>SwarmX Connect Extension ready</span>
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Opens a private X sign-in window (or syncs your active X session) and closes it automatically once connected.
                    </p>
                    <button
                      type="button"
                      onClick={handleConnectExtension}
                      disabled={extConnecting}
                      className="w-full py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md inline-flex items-center justify-center gap-1.5 disabled:opacity-75"
                    >
                      {extConnecting && <Spinner className="w-3.5 h-3.5" />}
                      <span>{extConnecting ? "Waiting for X sign-in..." : "Open X Sign-in Window"}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-gutter-sm">
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Install the lightweight <strong>SwarmX Connect</strong> extension once for 1-click auto-closing X sign-in, or switch to <strong>2. Token (Failover)</strong>.
                    </p>
                    <a
                      href={buildApiUrl("/api/browser/extension.zip")}
                      download="swarmx-connect-extension.zip"
                      className="w-full py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md inline-flex items-center justify-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]">download</span>
                      <span>Download Extension (.zip)</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setActiveTab("token")}
                      className="w-full py-2 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-md"
                    >
                      Use Failover: Paste Token
                    </button>
                  </div>
                )
              ) : (
                <form onSubmit={handleConnectToken} className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between">
                    <label className="font-label text-label-md">
                      X <code className="font-mono">auth_token</code>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowGuide((v) => !v)}
                      className="font-label text-label-sm text-brand-violet dark:text-dark-primary hover:underline"
                    >
                      {showGuide ? "Hide guide" : "How do I find this?"}
                    </button>
                  </div>
                  <input
                    type="password"
                    value={authToken}
                    onChange={(e) => setAuthToken(e.target.value)}
                    placeholder="Paste auth_token or cookie JSON..."
                    className="w-full px-gutter-lg py-2 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm"
                  />
                  {showGuide && (
                    <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-gutter-md text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant space-y-1">
                      <p>1. Open x.com signed into your account.</p>
                      <p>2. Press F12 → Application → Cookies → https://x.com.</p>
                      <p>3. Copy the auth_token value and paste it above.</p>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={isConnectingToken}
                    className="w-full py-2.5 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-md inline-flex items-center justify-center gap-1.5 disabled:opacity-75"
                  >
                    {isConnectingToken && <Spinner className="w-3.5 h-3.5" />}
                    <span>{isConnectingToken ? "Connecting..." : "Connect Session"}</span>
                  </button>
                </form>
              )}

              {feedback && (
                <div
                  className={`rounded-lg p-gutter-sm text-body-sm ${
                    feedback.isError
                      ? "bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container"
                      : "bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Your X password is never stored. Sessions run inside an isolated workspace.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
