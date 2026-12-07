"use client";

import React from "react";

interface LandingViewProps {
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onLaunchStudio: (initialMode?: "signin" | "signup") => void;
}

const PLANS = [
  {
    id: "trial",
    name: "Free 7-Day Trial",
    price: "$0",
    period: "/ 7 days",
    limits: "10 actions/day · 2 posts/day · 6 queue max",
    cta: "Start Trial",
    popular: false,
  },
  {
    id: "starter",
    name: "Starter",
    price: "$9",
    period: "/ mo",
    limits: "15 actions/day · 3 posts/day · 8 queue max",
    cta: "Choose Starter",
    popular: false,
  },
  {
    id: "pro",
    name: "Creator Pro",
    price: "$24",
    period: "/ mo",
    limits: "35 actions/day · 6 posts/day · 12 queue max",
    cta: "Choose Pro",
    popular: true,
  },
  {
    id: "growth",
    name: "Growth",
    price: "$59",
    period: "/ mo",
    limits: "50 actions/day · 6 posts/day · 20 queue max",
    cta: "Choose Growth",
    popular: false,
  },
];

const FAQS = [
  {
    q: "Are my X passwords safe?",
    a: "We never ask for your password. Sessions sync through encrypted cookies in isolated workspaces.",
  },
  {
    q: "Will it post without my approval?",
    a: "Never by default. Everything lands in your Queue first unless you explicitly turn on Autopilot.",
  },
  {
    q: "How does it avoid sounding like an AI bot?",
    a: "Swarm blocks overused AI clichés and learns directly from every edit and skip you make in your Queue.",
  },
  {
    q: "Can I pause or switch agents anytime?",
    a: "Yes. Toggle any of the 5 specialist agents—Reply Guy, Commentator, Curator, Scout, and Postman—or adjust their schedule and daily token budgets in one click.",
  },
];

export default function LandingView({
  theme,
  onToggleTheme,
  onLaunchStudio,
}: LandingViewProps) {
  return (
    <div className="min-h-screen flex flex-col bg-light-background dark:bg-dark-background text-light-on-surface dark:text-dark-on-surface font-body antialiased transition-colors duration-200">
      {/* TOP NAV */}
      <header className="w-full max-w-6xl mx-auto px-gutter-xl py-gutter-lg flex items-center justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <span className="font-headline text-headline-md font-bold tracking-tight swarm-logo-gradient">
            Swarm
          </span>
        </div>

        <div className="flex items-center gap-gutter-xl">
          <nav className="hidden md:flex items-center gap-gutter-xl">
            <a
              href="#how-it-works"
              className="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
            >
              How it works
            </a>
            <a
              href="#pricing"
              className="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="font-label text-label-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors"
            >
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-gutter-sm">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-on-surface dark:text-dark-on-surface hover:-translate-y-0.5 active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">
                {theme === "dark" ? "light_mode" : "dark_mode"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onLaunchStudio("signin")}
              className="px-gutter-lg py-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg text-light-on-surface dark:text-dark-on-surface hover:-translate-y-0.5 active:scale-95 transition-all"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onLaunchStudio("signup")}
              className="px-gutter-lg py-2 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg hover:opacity-95 hover:-translate-y-0.5 active:scale-95 transition-all"
            >
              Start free
            </button>
          </div>
        </div>
      </header>

      {/* HERO */}
      <main className="flex-1">
        <section className="max-w-5xl mx-auto px-gutter-xl py-section text-center flex flex-col items-center gap-gutter-lg">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary font-label text-label-md">
            <span className="w-2 h-2 rounded-full bg-success" />
            7-day free trial · No X password required
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-light-on-surface dark:text-dark-on-surface max-w-2xl text-balance">
            Grow on X without sounding like a bot.
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl text-pretty">
            Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-gutter-md pt-gutter-sm">
            <button
              type="button"
              onClick={() => onLaunchStudio("signup")}
              className="px-gutter-xl py-3 rounded-full bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary font-label text-label-lg hover:opacity-95 hover:-translate-y-0.5 active:scale-95 transition-all soft-card"
            >
              Start 7-day free trial
            </button>
            <a
              href="#how-it-works"
              className="px-gutter-xl py-3 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-lg text-light-on-surface dark:text-dark-on-surface hover:-translate-y-0.5 active:scale-95 transition-all"
            >
              See how it works
            </a>
          </div>
        </section>

        {/* 3-STEP HOW IT WORKS */}
        <section id="how-it-works" className="max-w-6xl mx-auto px-gutter-xl py-section">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-lg">
            <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-sm soft-card hover:-translate-y-0.5 transition-all duration-200">
              <span className="w-10 h-10 rounded-md bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">link</span>
              </span>
              <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                1. Connect your session
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Encrypted cookie sync in an isolated workspace. We never ask for your X password.
              </p>
            </article>

            <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-sm soft-card hover:-translate-y-0.5 transition-all duration-200">
              <span className="w-10 h-10 rounded-md bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">radar</span>
              </span>
              <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                2. Listen on Topic Radar
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Scout and Commentator surface live niche conversations and save research notes.
              </p>
            </article>

            <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-sm soft-card hover:-translate-y-0.5 transition-all duration-200">
              <span className="w-10 h-10 rounded-md bg-light-primary-container dark:bg-dark-surface-container-high text-light-on-primary-container dark:text-dark-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">check_circle</span>
              </span>
              <h2 className="font-headline text-title-lg text-light-on-surface dark:text-dark-on-surface">
                3. Approve or Autopilot
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Review drafts in one calm inbox. Every edit teaches Voice Memory your exact style.
              </p>
            </article>
          </div>
        </section>

        {/* PRICING */}
        <section id="pricing" className="max-w-6xl mx-auto px-gutter-xl py-section flex flex-col gap-gutter-xl">
          <div className="text-center flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Simple plans for every pace
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              All plans include Autopilot, Topic Radar, and the 5-agent Swarm.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-lg">
            {PLANS.map((plan) => (
              <article
                key={plan.id}
                className={`rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container p-gutter-xl flex flex-col justify-between gap-gutter-lg soft-card hover:-translate-y-0.5 transition-all ${
                  plan.popular
                    ? "border-2 border-brand-violet"
                    : "border border-light-outline-variant dark:border-dark-outline-variant"
                }`}
              >
                <div className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-headline text-title-lg">{plan.name}</span>
                    {plan.popular && (
                      <span className="px-2 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm">
                        Popular
                      </span>
                    )}
                  </div>
                  <span className="font-headline text-headline-lg tabular-nums">
                    {plan.price}{" "}
                    <span className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant font-body">
                      {plan.period}
                    </span>
                  </span>
                  <p className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {plan.limits}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onLaunchStudio("signup")}
                  className={`w-full py-2 rounded-full font-label text-label-lg active:scale-95 transition-transform ${
                    plan.popular
                      ? "bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary"
                      : "bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface hover:opacity-90"
                  }`}
                >
                  {plan.cta}
                </button>
              </article>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="max-w-3xl mx-auto px-gutter-xl py-section flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-lg text-center mb-gutter-sm">
            Questions
          </h2>
          {FAQS.map((item) => (
            <details
              key={item.q}
              className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-xl soft-card"
            >
              <summary className="font-headline text-title-md cursor-pointer">
                {item.q}
              </summary>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant pt-gutter-sm">
                {item.a}
              </p>
            </details>
          ))}
        </section>
      </main>

      {/* FOOTER */}
      <footer className="w-full max-w-6xl mx-auto px-gutter-xl py-gutter-xl text-center border-t border-light-outline-variant/60 dark:border-dark-outline-variant/60">
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Swarm · Calm X growth in your own voice
        </p>
      </footer>
    </div>
  );
}
