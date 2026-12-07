"use client";

import React, { useEffect, useState } from "react";
import AuthView from "@/components/AuthView";

export default function LoginPage() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [initialMode, setInitialMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedTheme = localStorage.getItem("xvibebot_theme");
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const effectiveTheme = savedTheme === "dark" || (!savedTheme && prefersDark) ? "dark" : "light";
      setTheme(effectiveTheme);
      document.documentElement.classList.toggle("dark", effectiveTheme === "dark");

      const params = new URLSearchParams(window.location.search);
      const modeParam = params.get("mode");
      if (modeParam === "signup") {
        setInitialMode("signup");
      } else if (modeParam === "forgot") {
        setInitialMode("forgot");
      } else {
        setInitialMode("signin");
      }

      const token = params.get("token") || params.get("reset_token");
      if (token) {
        window.location.href = `/reset-password?token=${encodeURIComponent(token)}`;
        return;
      }

      setMounted(true);
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("xvibebot_theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
    }
  };

  const handleAuthenticated = (
    user: { uid: string; email?: string | null; displayName?: string | null; tenant_id?: string },
    token: string
  ) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("xvibebot_auth_token", token);
      localStorage.setItem("xvibebot_tenant_id", user.tenant_id || user.uid);
      if (user.email) localStorage.setItem("xvibebot_user_email", user.email);
      if (user.displayName) localStorage.setItem("xvibebot_user_name", user.displayName);
      window.location.href = "/";
    }
  };

  if (!mounted) {
    return (
      <div className="min-h-screen bg-light-background dark:bg-dark-background flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-brand-violet border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <AuthView
      theme={theme}
      onToggleTheme={toggleTheme}
      initialMode={initialMode}
      onBack={() => {
        window.location.href = "/";
      }}
      onAuthenticated={handleAuthenticated}
    />
  );
}
