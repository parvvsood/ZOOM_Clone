"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, Check, Clock, Copy, History, Square, User } from "lucide-react";

import { copyTextToClipboard } from "@/lib/clipboard";
import {
  formatDurationMinutes,
  formatMeetingDate,
} from "@/lib/format-meeting";
import { buildJoinInviteUrl } from "@/lib/meeting-utils";
import type { MeetingSummary } from "@/types/meeting";
import { EmptyMeetingsState, MeetingListSkeleton } from "./MeetingPanelStates";

interface RecentMeetingsPanelProps {
  meetings: readonly MeetingSummary[];
  isLoading?: boolean;
  pendingCode?: string | null;
  onEndMeeting?: (meeting: MeetingSummary) => void;
}

export function RecentMeetingsPanel({
  meetings,
  isLoading = false,
  pendingCode = null,
  onEndMeeting,
}: RecentMeetingsPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{
    message: string;
    tone: "success" | "error";
  } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopyLink = async (meeting: MeetingSummary) => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const url = buildJoinInviteUrl(meeting.meetingCode, origin);

    const { ok } = await copyTextToClipboard(url);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }

    if (ok) {
      setCopiedId(meeting.id);
      setCopyFeedback({
        message: `Invite link copied for "${meeting.title}": ${url}`,
        tone: "success",
      });
      timerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        setCopyFeedback(null);
      }, 2500);
      return;
    }

    setCopiedId(null);
    setCopyFeedback({
      message: `Unable to access clipboard. Copy invite manually: ${url}`,
      tone: "error",
    });
    timerRef.current = window.setTimeout(() => {
      setCopyFeedback(null);
    }, 5000);
  };

  return (
    <section
      aria-labelledby="recent-meetings-heading"
      className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h3
            id="recent-meetings-heading"
            className="text-base font-semibold text-ink"
          >
            Recent Meetings
          </h3>
          <p className="text-xs text-ink-muted">
            Active rooms, completed sessions, and host history
          </p>
        </div>
        <span className="rounded-full bg-muted-surface px-2.5 py-1 text-xs font-medium text-ink-secondary">
          {isLoading ? "Loading" : `${meetings.length} total`}
        </span>
      </div>

      {copyFeedback && (
        <p
          role="status"
          aria-live="polite"
          className={`mb-4 break-all rounded-xl border px-3.5 py-2 text-xs font-medium ${
            copyFeedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          {copyFeedback.message}
        </p>
      )}

      {isLoading ? (
        <MeetingListSkeleton count={2} label="Loading recent meetings" />
      ) : meetings.length === 0 ? (
        <EmptyMeetingsState
          icon={History}
          title="No recent meetings"
          description="Your active and completed meetings will appear here."
        />
      ) : (
        <ul className="space-y-3">
          {meetings.map((meeting) => {
            const isLive = meeting.status === "active";
            const isPastDue = meeting.status === "scheduled";
            const isCopied = copiedId === meeting.id;
            const isPending = pendingCode === meeting.meetingCode;

            return (
              <li
                key={meeting.id}
                className="rounded-xl border border-border-subtle bg-canvas p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {isLive ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-status-success"
                          />
                          Live
                        </span>
                      ) : isPastDue ? (
                        <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                          Past Due
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-muted-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                          Ended
                        </span>
                      )}

                      <span className="font-mono text-xs text-ink-muted">
                        {meeting.meetingCode}
                      </span>
                    </div>

                    <h4 className="truncate text-sm font-semibold text-ink">
                      {meeting.title}
                    </h4>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                        <time dateTime={meeting.scheduledAt} suppressHydrationWarning>
                          {formatMeetingDate(meeting.scheduledAt)}
                        </time>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                        <span>{formatDurationMinutes(meeting.durationMinutes)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                        <span>Host: {meeting.hostName}</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {isLive ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(meeting)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy Link</span>
                            </>
                          )}
                        </button>
                        {onEndMeeting && (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => onEndMeeting(meeting)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-status-danger"
                          >
                            <Square className="h-3 w-3" aria-hidden="true" />
                            <span>{isPending ? "Ending..." : "End"}</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled
                          title="Meeting details view will be added in upcoming integration issues"
                          className="inline-flex cursor-not-allowed items-center rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted opacity-75"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          disabled
                          title="Meeting restart workflow will be added in upcoming integration issues"
                          className="inline-flex cursor-not-allowed items-center rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted opacity-75"
                        >
                          Restart
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
