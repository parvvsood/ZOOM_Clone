"use client";

import { useSyncExternalStore } from "react";
import { CalendarDays, Clock } from "lucide-react";

function subscribeToSeconds(onStoreChange: () => void): () => void {
  const intervalId = window.setInterval(onStoreChange, 1000);
  return () => {
    window.clearInterval(intervalId);
  };
}

function getCurrentSecondSnapshot(): number {
  return Math.floor(Date.now() / 1000);
}

function getServerSecondSnapshot(): number | null {
  return null;
}

export function LiveClockCard() {
  const epochSeconds = useSyncExternalStore(
    subscribeToSeconds,
    getCurrentSecondSnapshot,
    getServerSecondSnapshot,
  );

  const currentDate = epochSeconds !== null ? new Date(epochSeconds * 1000) : null;

  const formattedTime = currentDate
    ? new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      }).format(currentDate)
    : "--:--";

  const formattedDate = currentDate
    ? new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }).format(currentDate)
    : "Local Workspace Time";

  return (
    <section
      aria-label="Current local date and time"
      className="relative overflow-hidden rounded-2xl border border-border-subtle bg-linear-to-br from-zoom-blue to-zoom-blue-hover p-6 text-white shadow-xs"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-full bg-white/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-12 right-12 h-24 w-24 rounded-full bg-white/10"
      />

      <div className="relative flex flex-col gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-blue-100">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Local Time</span>
        </div>

        <p
          className="font-mono text-3xl font-semibold tracking-tight sm:text-4xl"
          suppressHydrationWarning
        >
          {formattedTime}
        </p>

        <div className="flex items-center gap-2 text-sm text-blue-100">
          <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{formattedDate}</span>
        </div>
      </div>
    </section>
  );
}
