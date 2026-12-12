"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

import { ApiError, endMeeting, getMeetings, joinMeeting } from "@/lib/api";
import {
  clearSessionHostToken,
  getSessionHostToken,
} from "@/lib/host-token-storage";
import {
  type MeetingSummary,
  mapMeetingRecordToSummary,
} from "@/types/meeting";
import { ActionCardGrid } from "./ActionCardGrid";
import { LiveClockCard } from "./LiveClockCard";
import { RecentMeetingsPanel } from "./RecentMeetingsPanel";
import { UpcomingMeetingsPanel } from "./UpcomingMeetingsPanel";

interface ActionBannerState {
  message: string;
  tone: "success" | "error";
}

export function DashboardMeetings() {
  const [upcomingMeetings, setUpcomingMeetings] = useState<MeetingSummary[]>([]);
  const [recentMeetings, setRecentMeetings] = useState<MeetingSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<ActionBannerState | null>(null);

  const isMountedRef = useRef(true);
  const activeFetchControllerRef = useRef<AbortController | null>(null);

  const loadMeetings = useCallback(async () => {
    activeFetchControllerRef.current?.abort();
    const controller = new AbortController();
    activeFetchControllerRef.current = controller;

    setIsRefreshing(true);
    setLoadError(null);

    try {
      const response = await getMeetings(undefined, controller.signal);
      if (!isMountedRef.current || controller.signal.aborted) {
        return;
      }

      setUpcomingMeetings(response.upcoming.map(mapMeetingRecordToSummary));
      setRecentMeetings(response.recent.map(mapMeetingRecordToSummary));
      setHasLoadedOnce(true);
      setLoadError(null);
    } catch (error) {
      if (
        (error instanceof DOMException && error.name === "AbortError") ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        return;
      }
      if (!isMountedRef.current) {
        return;
      }
      const message =
        error instanceof ApiError
          ? error.message
          : "Unable to load meetings from the backend service.";
      setLoadError(message);
    } finally {
      if (isMountedRef.current && !controller.signal.aborted) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const controller = new AbortController();
    activeFetchControllerRef.current = controller;

    getMeetings(undefined, controller.signal)
      .then((response) => {
        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }
        setUpcomingMeetings(response.upcoming.map(mapMeetingRecordToSummary));
        setRecentMeetings(response.recent.map(mapMeetingRecordToSummary));
        setHasLoadedOnce(true);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (
          (error instanceof DOMException && error.name === "AbortError") ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        if (!isMountedRef.current) {
          return;
        }
        const message =
          error instanceof ApiError
            ? error.message
            : "Unable to load meetings from the backend service.";
        setLoadError(message);
      })
      .finally(() => {
        if (isMountedRef.current && !controller.signal.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => {
      isMountedRef.current = false;
      controller.abort();
    };
  }, []);

  const handleStartMeeting = async (meeting: MeetingSummary) => {
    const hostToken = getSessionHostToken(meeting.meetingCode);
    if (!hostToken) {
      setActionBanner({
        message: `Host token for meeting ${meeting.meetingCode} is not present in this browser session. Host authorization is required to start a scheduled meeting.`,
        tone: "error",
      });
      return;
    }

    setPendingCode(meeting.meetingCode);
    setActionBanner(null);

    try {
      await joinMeeting(
        meeting.meetingCode,
        { display_name: meeting.hostName },
        hostToken,
      );
      if (!isMountedRef.current) {
        return;
      }
      await loadMeetings();
      if (!isMountedRef.current) {
        return;
      }
      setActionBanner({
        message: `Meeting "${meeting.title}" (${meeting.meetingCode}) is now active.`,
        tone: "success",
      });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const message =
        error instanceof ApiError
          ? error.message
          : "Failed to start meeting. Please try again.";
      setActionBanner({ message, tone: "error" });
    } finally {
      if (isMountedRef.current) {
        setPendingCode(null);
      }
    }
  };

  const handleEndMeeting = async (meeting: MeetingSummary) => {
    const hostToken = getSessionHostToken(meeting.meetingCode) ?? "";
    setPendingCode(meeting.meetingCode);
    setActionBanner(null);

    try {
      await endMeeting(meeting.meetingCode, hostToken);
      clearSessionHostToken(meeting.meetingCode);
      if (!isMountedRef.current) {
        return;
      }
      await loadMeetings();
      if (!isMountedRef.current) {
        return;
      }
      setActionBanner({
        message: `Meeting "${meeting.title}" (${meeting.meetingCode}) has ended.`,
        tone: "success",
      });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const message =
        error instanceof ApiError
          ? error.message
          : "Failed to end meeting. Please try again.";
      setActionBanner({ message, tone: "error" });
    } finally {
      if (isMountedRef.current) {
        setPendingCode(null);
      }
    }
  };

  const activeMeeting = recentMeetings.find((m) => m.status === "active");
  const quickInviteCode =
    activeMeeting?.meetingCode ?? upcomingMeetings[0]?.meetingCode ?? null;

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="min-w-0 space-y-6 lg:col-span-5">
        <LiveClockCard />
        <ActionCardGrid quickInviteCode={quickInviteCode} />
      </div>

      <div className="min-w-0 space-y-6 lg:col-span-7">
        {loadError && (
          <div
            role="alert"
            className="flex flex-col justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-900 shadow-xs sm:flex-row sm:items-center"
          >
            <div className="flex min-w-0 items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-status-danger"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  Could not load live meetings
                </p>
                <p className="mt-0.5 text-xs text-rose-800">{loadError}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void loadMeetings()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-surface px-3.5 py-2 text-xs font-semibold text-rose-800 ring-1 ring-rose-300 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-status-danger"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? "Retrying..." : "Retry"}</span>
            </button>
          </div>
        )}

        {actionBanner && (
          <p
            role={actionBanner.tone === "error" ? "alert" : "status"}
            aria-live="polite"
            className={`rounded-xl border px-4 py-3 text-xs font-medium ${
              actionBanner.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            {actionBanner.message}
          </p>
        )}

        {(!loadError || hasLoadedOnce) && (
          <>
            <UpcomingMeetingsPanel
              meetings={upcomingMeetings}
              isLoading={isLoading}
              pendingCode={pendingCode}
              onStartMeeting={(meeting) => void handleStartMeeting(meeting)}
              onEndMeeting={(meeting) => void handleEndMeeting(meeting)}
            />
            <RecentMeetingsPanel
              meetings={recentMeetings}
              isLoading={isLoading}
              pendingCode={pendingCode}
              onEndMeeting={(meeting) => void handleEndMeeting(meeting)}
            />
          </>
        )}
      </div>
    </div>
  );
}
