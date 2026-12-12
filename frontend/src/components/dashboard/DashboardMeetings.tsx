"use client";

import { useMemo, useSyncExternalStore } from "react";

import {
  createMockRecentMeetings,
  createMockUpcomingMeetings,
} from "@/data/mock-meetings";
import { RecentMeetingsPanel } from "./RecentMeetingsPanel";
import { UpcomingMeetingsPanel } from "./UpcomingMeetingsPanel";

function subscribeToMinute(onStoreChange: () => void): () => void {
  const intervalId = window.setInterval(onStoreChange, 60_000);
  return () => {
    window.clearInterval(intervalId);
  };
}

function getClientAnchorKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}`;
}

function getServerAnchorKey(): string | null {
  return null;
}

export function DashboardMeetings() {
  const anchorKey = useSyncExternalStore(
    subscribeToMinute,
    getClientAnchorKey,
    getServerAnchorKey,
  );

  const { upcomingMeetings, recentMeetings } = useMemo(() => {
    if (anchorKey === null) {
      return { upcomingMeetings: [], recentMeetings: [] };
    }
    const now = new Date();
    return {
      upcomingMeetings: createMockUpcomingMeetings(now),
      recentMeetings: createMockRecentMeetings(now),
    };
  }, [anchorKey]);

  const isHydrating = anchorKey === null;

  return (
    <div className="min-w-0 space-y-6 lg:col-span-7">
      <UpcomingMeetingsPanel
        meetings={upcomingMeetings}
        isLoading={isHydrating}
      />
      <RecentMeetingsPanel
        meetings={recentMeetings}
        isLoading={isHydrating}
      />
    </div>
  );
}
