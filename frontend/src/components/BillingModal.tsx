"use client";

import React, { useEffect, useState } from "react";
import Spinner from "@/components/Spinner";

interface PlanItem {
  id: string;
  name: string;
  price_usd: number;
  daily_action_cap: number;
  daily_original_post_cap: number;
  max_pending_queue: number;
  description?: string;
}

interface BillingStatus {
  plan?: PlanItem;
  subscription_status?: string;
  trial_days_remaining?: number | null;
  daily_tokens_used?: number;
  daily_token_cap?: number;
}

interface BillingModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  notify: (msg: string, isError?: boolean) => void;
}

export default function BillingModal({
  isOpen,
  onClose,
  apiFetch,
  notify,
}: BillingModalProps) {
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    Promise.all([apiFetch("/api/billing/plans"), apiFetch("/api/billing/status")])
      .then(async ([pRes, sRes]) => {
        if (!active) return;
        if (pRes.ok) {
          const pData = await pRes.json();
          setPlans(Array.isArray(pData.plans) ? pData.plans : []);
        }
        if (sRes.ok) {
          setBillingStatus(await sRes.json());
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, apiFetch]);

  if (!isOpen) return null;

  const currentPlanId = (billingStatus?.plan?.id || "trial").toLowerCase();

  const handleUpgrade = async (planId: string) => {
    setBusyPlan(planId);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const res = await apiFetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_id: planId,
          success_url: `${origin}/?billing=success`,
          cancel_url: `${origin}/?billing=cancel`,
        }),
      });
      const data = await res.json();
      if (res.ok && data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        notify(data.detail || "Checkout is not configured yet in this environment.", true);
      }
    } catch {
      notify("Failed to start checkout", true);
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-dark-background/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface w-full max-w-3xl soft-card modal-pop my-auto overflow-hidden"
      >
        <header className="flex items-center justify-between px-gutter-xl py-gutter-lg border-b border-light-outline-variant dark:border-dark-outline-variant">
          <div>
            <h2 className="font-headline text-title-lg">SwarmX Plans &amp; Quota</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {billingStatus?.trial_days_remaining != null && currentPlanId === "trial"
                ? `Free 7-day trial · ${billingStatus.trial_days_remaining} days left`
                : `Current plan: ${billingStatus?.plan?.name || "Trial"}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </header>

        <div className="p-gutter-xl">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Spinner className="w-5 h-5 text-brand-violet" />
              <p className="font-body text-body-sm">Loading plans...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
              {plans.map((plan) => {
                const isCurrent = plan.id === currentPlanId;
                const isPro = plan.id === "pro";
                return (
                  <article
                    key={plan.id}
                    className={`rounded-xl p-gutter-lg flex flex-col justify-between gap-gutter-md ${
                      isPro
                        ? "border-2 border-brand-violet bg-light-surface-container-low dark:bg-dark-surface-container-low"
                        : "border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low"
                    }`}
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-headline text-title-md">{plan.name}</span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-[10px]">
                            Current
                          </span>
                        )}
                      </div>
                      <span className="font-headline text-headline-lg tabular-nums">
                        ${plan.price_usd}
                        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          /mo
                        </span>
                      </span>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {plan.daily_action_cap} actions/day · {plan.daily_original_post_cap} posts/day ·{" "}
                        {plan.max_pending_queue} queue
                      </p>
                    </div>

                    {plan.id === "trial" ? (
                      <span className="text-center font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant py-1.5">
                        {isCurrent ? "Active trial" : "Included"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isCurrent || busyPlan !== null}
                        onClick={() => handleUpgrade(plan.id)}
                        className={`w-full py-2 rounded-full font-label text-label-md transition-all inline-flex items-center justify-center gap-1.5 ${
                          isCurrent
                            ? "bg-light-surface-container dark:bg-dark-surface-container-high opacity-60 cursor-default"
                            : "bg-gradient-to-r from-brand-violet to-brand-magenta text-light-on-primary hover:opacity-95 disabled:opacity-75"
                        }`}
                      >
                        {busyPlan === plan.id && <Spinner className="w-3.5 h-3.5" />}
                        <span>
                          {isCurrent
                            ? "Current Plan"
                            : busyPlan === plan.id
                            ? "Opening..."
                            : `Choose ${plan.name}`}
                        </span>
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
