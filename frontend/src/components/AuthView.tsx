"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  isSupabaseConfigured,
  signInWithEmail,
  signUpWithEmail,
  signOutUser,
  resetPasswordForEmail,
  updateUserPassword,
} from "@/lib/supabase";
import { buildApiUrl } from "@/lib/api";
import Spinner from "@/components/Spinner";

interface AuthViewProps {
  onAuthenticated?: (
    user: { uid: string; email?: string | null; displayName?: string | null; tenant_id?: string },
    token: string,
    isNewSignup?: boolean
  ) => void;
  theme?: "light" | "dark";
  onToggleTheme?: () => void;
  initialMode?: "signin" | "signup" | "forgot" | "reset";
  onBack?: () => void;
}

function getPasswordStrength(pw: string): { tier: 0 | 1 | 2 | 3; label: string } {
  if (!pw) return { tier: 0, label: "Min 6 chars" };
  if (pw.length < 6) return { tier: 1, label: "Weak" };
  if (pw.length < 10 || !/[0-9!@#$%^&*(),.?":{}|<>]/.test(pw)) return { tier: 2, label: "Fair" };
  return { tier: 3, label: "Strong" };
}

export default function AuthView({
  onAuthenticated,
  theme = "light",
  onToggleTheme,
  initialMode = "signup",
  onBack,
}: AuthViewProps) {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot" | "reset">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [banner, setBanner] = useState<{ kind: "error" | "success" | "info"; text: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const hash = window.location.hash || "";
      const tokenParam = params.get("token") || params.get("reset_token");
      const modeParam = params.get("mode");
      const expiredParam = params.get("expired");

      if (tokenParam) {
        setResetToken(tokenParam);
        setMode("reset");
      } else if (expiredParam === "true") {
        setMode("forgot");
        setBanner({ kind: "error", text: "This link has expired. Request a new one." });
      } else if (modeParam === "reset" || hash.includes("type=recovery")) {
        setMode("reset");
      } else if (modeParam === "signin" || modeParam === "signup" || modeParam === "forgot") {
        setMode(modeParam);
      }
    }
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2800);
  };

  const switchMode = (next: "signin" | "signup" | "forgot" | "reset") => {
    setMode(next);
    setBanner(null);
    setEmailTouched(false);
    setPasswordTouched(false);
    setConfirmTouched(false);
  };

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const passwordValid = password.length >= 6;
  const confirmValid = password === confirmPassword;

  const handleForgotPassword = async () => {
    setEmailTouched(true);
    if (!emailValid) return;

    setIsSubmitting(true);
    setBanner(null);
    const cleanEmail = email.trim().toLowerCase();

    try {
      const clientOrigin = typeof window !== "undefined" ? window.location.origin : undefined;
      const res = await fetch(buildApiUrl("/api/auth/forgot-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, app_url: clientOrigin }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (isSupabaseConfigured) {
          const { error } = await resetPasswordForEmail(cleanEmail);
          if (!error) {
            setBanner({
              kind: "success",
              text: "Check your inbox — if that email is registered, a reset link is on its way.",
            });
            return;
          }
        }
        throw new Error(data.detail || data.message || "Could not send reset link.");
      }

      if (data.reset_token) {
        setResetToken(data.reset_token);
        setMode("reset");
        setBanner({ kind: "info", text: "Reset token ready. Choose your new password below." });
      } else {
        setBanner({
          kind: "success",
          text: data.message || "Check your inbox — if that email is registered, a reset link is on its way.",
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to request password reset.";
      setBanner({ kind: "error", text: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    setPasswordTouched(true);
    setConfirmTouched(true);
    if (!passwordValid || !confirmValid) return;

    setIsSubmitting(true);
    setBanner(null);

    try {
      if (resetToken.trim()) {
        const res = await fetch(buildApiUrl("/api/auth/reset-password"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: resetToken.trim(), new_password: password }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.detail || data.message || "This link has expired. Request a new one.");
        }

        if (typeof window !== "undefined") {
          try {
            if (isSupabaseConfigured) await signOutUser();
          } catch {}
          localStorage.setItem("xvibebot_auth_token", data.token);
          localStorage.setItem("xvibebot_tenant_id", data.tenant_id);
          localStorage.setItem("xvibebot_user_email", data.user.email);
          localStorage.setItem("xvibebot_auth_provider", "local");
          if (data.user.name) localStorage.setItem("xvibebot_user_name", data.user.name);
        }

        showToast("Password updated. Welcome back to SwarmX.");
        onAuthenticated?.(
          {
            uid: data.user.uid,
            email: data.user.email,
            displayName: data.user.name || data.user.email.split("@")[0],
            tenant_id: data.tenant_id,
          },
          data.token,
          false
        );
        return;
      }

      if (isSupabaseConfigured) {
        const { error } = await updateUserPassword(password);
        if (error) throw error;
        showToast("Password updated. Sign in with your new password.");
        setPassword("");
        setConfirmPassword("");
        switchMode("signin");
        return;
      }

      throw new Error("Missing reset token. Please request a new reset link.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to reset password.";
      setBanner({ kind: "error", text: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailAuth = async () => {
    setEmailTouched(true);
    setPasswordTouched(true);
    if (mode === "signup") setConfirmTouched(true);

    if (!emailValid) return;
    if (mode === "signup" && (!passwordValid || !confirmValid)) return;
    if (mode === "signin" && !passwordValid) {
      setBanner({ kind: "error", text: "Email or password is incorrect." });
      return;
    }

    setIsSubmitting(true);
    setBanner(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim() || cleanEmail.split("@")[0];

    try {
      const endpoint = mode === "signin" ? "/api/auth/signin" : "/api/auth/signup";
      const res = await fetch(buildApiUrl(endpoint), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          password,
          name: mode === "signup" ? cleanName : undefined,
        }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        if (typeof window !== "undefined") {
          try {
            if (isSupabaseConfigured) await signOutUser();
          } catch {}
          localStorage.setItem("xvibebot_auth_token", data.token);
          localStorage.setItem("xvibebot_tenant_id", data.tenant_id);
          localStorage.setItem("xvibebot_user_email", data.user.email);
          localStorage.setItem("xvibebot_auth_provider", "local");
          if (data.user.name) {
            localStorage.setItem("xvibebot_user_name", data.user.name);
          }
        }

        onAuthenticated?.(
          {
            uid: data.user.uid,
            email: data.user.email,
            displayName: data.user.name || cleanName,
            tenant_id: data.tenant_id,
          },
          data.token,
          mode === "signup"
        );
        return;
      }

      if (isSupabaseConfigured) {
        if (mode === "signin") {
          const { user, session, error } = await signInWithEmail(cleanEmail, password);
          if (!error && user && session) {
            if (typeof window !== "undefined") {
              localStorage.setItem("xvibebot_auth_provider", "supabase");
            }
            onAuthenticated?.(
              {
                uid: user.id,
                email: user.email,
                displayName: user.user_metadata?.name || cleanEmail.split("@")[0],
                tenant_id: user.id,
              },
              session.access_token,
              false
            );
            return;
          }
        } else {
          const { user, session, error } = await signUpWithEmail(cleanEmail, password, cleanName);
          if (!error && user) {
            if (session) {
              if (typeof window !== "undefined") {
                localStorage.setItem("xvibebot_auth_provider", "supabase");
              }
              onAuthenticated?.(
                {
                  uid: user.id,
                  email: user.email,
                  displayName: user.user_metadata?.name || cleanName,
                  tenant_id: user.id,
                },
                session.access_token,
                true
              );
            } else {
              setBanner({
                kind: "success",
                text: "Check your inbox for the verification link to activate your studio.",
              });
            }
            return;
          }
        }
      }

      throw new Error(data.detail || data.message || "Email or password is incorrect.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Authentication failed. Check your connection and try again.";
      setBanner({ kind: "error", text: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (mode === "forgot") return handleForgotPassword();
    if (mode === "reset") return handleResetPassword();
    return handleEmailAuth();
  };

  const titleText =
    mode === "signup"
      ? "Create your studio"
      : mode === "signin"
      ? "Welcome back"
      : mode === "forgot"
      ? "Reset your password"
      : "Choose a new password";

  const subtitleText =
    mode === "signup"
      ? "Start your 7-day free trial. Setup takes 2 minutes."
      : mode === "signin"
      ? "Sign in to open your SwarmX Studio."
      : mode === "forgot"
      ? "Enter your email and we'll send you a single-use reset link."
      : "Other signed-in sessions will be signed out after reset.";

  const submitLabel = isSubmitting
    ? "Working..."
    : mode === "signup"
    ? "Start 7-day free trial"
    : mode === "signin"
    ? "Sign in"
    : mode === "forgot"
    ? "Send reset link"
    : "Update password";

  return (
    <div className="min-h-screen w-full flex flex-col justify-between p-gutter-xl relative bg-light-background dark:bg-dark-background text-light-on-surface dark:text-dark-on-surface font-body antialiased transition-colors duration-200">
      {/* CALM TOP BAR */}
      <header className="w-full max-w-6xl mx-auto flex items-center justify-between gap-gutter-md">
        <button
          type="button"
          onClick={() => {
            if (onBack) onBack();
            else if (typeof window !== "undefined") window.location.href = "/";
          }}
          className="inline-flex items-center gap-gutter-sm group"
        >
          <span className="font-headline text-headline-md font-bold tracking-tight swarm-logo-gradient">
            SwarmX
          </span>
          <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant group-hover:text-light-on-surface dark:group-hover:text-dark-on-surface transition-colors">
            ← Back to home
          </span>
        </button>

        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle Light and Dark theme"
            className="w-9 h-9 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface dark:text-dark-on-surface hover:-translate-y-0.5 active:scale-95 transition-all"
          >
            <span className="material-symbols-outlined text-[18px]">
              {theme === "dark" ? "light_mode" : "dark_mode"}
            </span>
          </button>
        )}
      </header>

      {/* CENTERED AUTH CARD */}
      <main className="flex-1 flex items-center justify-center py-gutter-xl">
        <section
          aria-label="Authentication"
          className="w-full max-w-md rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl sm:p-section soft-card modal-pop flex flex-col gap-gutter-lg"
        >
          {/* Mode Switcher */}
          {(mode === "signup" || mode === "signin") && (
            <div className="grid grid-cols-2 p-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
              <button
                type="button"
                onClick={() => switchMode("signup")}
                className={`py-2 rounded-full font-label text-label-lg transition-all ${
                  mode === "signup"
                    ? "bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary"
                    : "text-light-on-surface dark:text-dark-on-surface hover:opacity-80"
                }`}
              >
                Sign up
              </button>
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className={`py-2 rounded-full font-label text-label-lg transition-all ${
                  mode === "signin"
                    ? "bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary"
                    : "text-light-on-surface dark:text-dark-on-surface hover:opacity-80"
                }`}
              >
                Sign in
              </button>
            </div>
          )}

          {/* Header */}
          <header className="flex flex-col gap-gutter-xs">
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              {titleText}
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {subtitleText}
            </p>
          </header>

          {/* Notice Banner */}
          {banner && (
            <div
              className={`rounded-lg p-gutter-md border flex items-start gap-gutter-sm ${
                banner.kind === "error"
                  ? "bg-light-error-container dark:bg-dark-error-container border-light-error/30 text-light-on-error-container dark:text-dark-on-error-container"
                  : banner.kind === "success"
                  ? "bg-light-secondary-container dark:bg-dark-secondary-container border-success/30 text-light-on-secondary-container dark:text-dark-on-secondary-container"
                  : "bg-light-primary-container dark:bg-dark-surface-container-high border-brand-violet/25 text-light-on-primary-container dark:text-dark-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                {banner.kind === "error"
                  ? "error_outline"
                  : banner.kind === "success"
                  ? "mark_email_read"
                  : "info"}
              </span>
              <p className="font-body text-body-sm flex-1">{banner.text}</p>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-gutter-md">
            {mode === "signup" && (
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="input-name"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface flex items-center justify-between"
                >
                  <span>Name</span>
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant font-body text-body-sm">
                    Optional
                  </span>
                </label>
                <input
                  id="input-name"
                  type="text"
                  maxLength={128}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full px-gutter-lg py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-brand-violet focus:ring-1 focus:ring-brand-violet transition-colors"
                />
              </div>
            )}

            {mode !== "reset" && (
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="input-email"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Email
                </label>
                <input
                  id="input-email"
                  type="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setEmailTouched(true)}
                  placeholder="alex@studio.dev"
                  className="w-full px-gutter-lg py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-brand-violet focus:ring-1 focus:ring-brand-violet transition-colors"
                />
                {emailTouched && !emailValid && (
                  <span className="font-body text-body-sm text-light-error dark:text-dark-error pl-2">
                    Enter a valid email address.
                  </span>
                )}
              </div>
            )}

            {mode !== "forgot" && (
              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="input-password"
                    className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    {mode === "reset" ? "New password" : "Password"}
                  </label>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={() => switchMode("forgot")}
                      className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative flex items-center">
                  <input
                    id="input-password"
                    type={showPassword ? "text" : "password"}
                    minLength={6}
                    maxLength={256}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full pl-gutter-lg pr-11 py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-brand-violet focus:ring-1 focus:ring-brand-violet transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {showPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>

                {(mode === "signup" || mode === "reset") && (
                  <div className="flex items-center gap-gutter-sm pt-1 px-1">
                    <div className="flex-1 grid grid-cols-3 gap-1 h-1.5">
                      {[1, 2, 3].map((seg) => {
                        const active = strength.tier >= seg;
                        const color =
                          strength.tier === 1
                            ? "bg-light-error"
                            : strength.tier === 2
                            ? "bg-warning"
                            : "bg-success";
                        return (
                          <span
                            key={seg}
                            className={`rounded-full transition-colors ${
                              active
                                ? color
                                : "bg-light-surface-container-high dark:bg-dark-surface-container-high"
                            }`}
                          />
                        );
                      })}
                    </div>
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {strength.label}
                    </span>
                  </div>
                )}

                {passwordTouched && !passwordValid && (mode === "signup" || mode === "reset") && (
                  <span className="font-body text-body-sm text-light-error dark:text-dark-error pl-2">
                    Use at least 6 characters.
                  </span>
                )}
              </div>
            )}

            {(mode === "signup" || mode === "reset") && (
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="input-confirm"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Confirm password
                </label>
                <div className="relative flex items-center">
                  <input
                    id="input-confirm"
                    type={showConfirmPassword ? "text" : "password"}
                    maxLength={256}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setConfirmTouched(true);
                    }}
                    placeholder="Re-enter your password"
                    className="w-full pl-gutter-lg pr-11 py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-brand-violet focus:ring-1 focus:ring-brand-violet transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                    className="absolute right-3 w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {showConfirmPassword ? "visibility_off" : "visibility"}
                    </span>
                  </button>
                </div>
                {confirmTouched && confirmPassword && !confirmValid && (
                  <span className="font-body text-body-sm text-light-error dark:text-dark-error pl-2">
                    Passwords don&apos;t match.
                  </span>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className={`mt-gutter-xs w-full py-3 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-gutter-sm ${
                isSubmitting ? "opacity-80 cursor-wait" : ""
              }`}
            >
              {isSubmitting && <Spinner className="w-4 h-4" />}
              <span>{submitLabel}</span>
              {!isSubmitting && <span className="material-symbols-outlined text-[18px]">arrow_forward</span>}
            </button>

            {(mode === "forgot" || mode === "reset") && (
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className="text-center font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
              >
                ← Back to Sign in
              </button>
            )}
          </form>

          {/* Trust Reassurance */}
          <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-gutter-lg py-gutter-md flex items-start gap-gutter-md">
            <span className="material-symbols-outlined text-[18px] text-success shrink-0 mt-0.5">
              verified_user
            </span>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty leading-relaxed">
              We never ask for your X password. Sessions are encrypted and run in an isolated workspace.
            </p>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="w-full max-w-6xl mx-auto text-center">
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          SwarmX · Grow on X on autopilot.
        </p>
      </footer>

      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface soft-card toast-anim">
          <span className="w-2 h-2 rounded-full bg-brand-violet" />
          <span className="font-body text-body-sm">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
