"use client";

import { useSyncExternalStore } from "react";
import { Sparkles } from "lucide-react";

const noopSubscribe = () => () => {};

function getGreetingForHour(hour: number | null): string {
  if (hour === null) {
    return "Welcome back";
  }
  if (hour < 12) {
    return "Good morning";
  }
  if (hour < 17) {
    return "Good afternoon";
  }
  return "Good evening";
}

export function DashboardWelcome() {
  const currentHour = useSyncExternalStore(
    noopSubscribe,
    () => new Date().getHours(),
    () => null,
  );

  const greeting = getGreetingForHour(currentHour);

  return (
    <section
      aria-labelledby="dashboard-welcome-heading"
      className="flex flex-col justify-between gap-4 rounded-2xl border border-border-subtle bg-surface p-6 shadow-xs sm:flex-row sm:items-center"
    >
      <div className="min-w-0 space-y-1.5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-zoom-blue-soft px-3 py-1 text-xs font-semibold text-zoom-blue">
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Personal Meeting Workspace</span>
        </div>
        <h2
          id="dashboard-welcome-heading"
          className="text-xl font-semibold tracking-tight text-ink sm:text-2xl"
        >
          {greeting}, Guest Host
        </h2>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary">
          Launch a meeting room, copy an invite link, or review your upcoming
          and recent sessions from one place.
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-3 rounded-xl border border-border-subtle bg-canvas px-4 py-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Personal Room ID
          </p>
          <p className="font-mono text-sm font-semibold text-ink">
            842-910-3574
          </p>
        </div>
      </div>
    </section>
  );
}
