"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, Check, Clock, Copy, Play, Square, Video } from "lucide-react";

import { copyTextToClipboard } from "@/lib/clipboard";
import {
  formatDurationMinutes,
  formatMeetingDate,
  formatMeetingTime,
} from "@/lib/format-meeting";
import { buildJoinInviteUrl } from "@/lib/meeting-utils";
import type { MeetingSummary } from "@/types/meeting";
import { EmptyMeetingsState, MeetingListSkeleton } from "./MeetingPanelStates";

interface UpcomingMeetingsPanelProps {
  meetings: readonly MeetingSummary[];
  isLoading?: boolean;
  pendingCode?: string | null;
  onStartMeeting?: (meeting: MeetingSummary) => void;
  onEndMeeting?: (meeting: MeetingSummary) => void;
}

type CopyBannerState = {
  message: string;
  tone: "success" | "error";
} | null;

export function UpcomingMeetingsPanel({
  meetings,
  isLoading = false,
  pendingCode = null,
  onStartMeeting,
  onEndMeeting,
}: UpcomingMeetingsPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyBanner, setCopyBanner] = useState<CopyBannerState>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const scheduleBannerClear = (delayMs = 2500) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      setCopyBanner(null);
    }, delayMs);
  };

  const handleCopyLink = async (meeting: MeetingSummary) => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const url = buildJoinInviteUrl(meeting.meetingCode, origin);

    const { ok } = await copyTextToClipboard(url);
    if (ok) {
      setCopiedId(meeting.id);
      setCopyBanner({
        message: `Invite link copied for "${meeting.title}": ${url}`,
        tone: "success",
      });
      scheduleBannerClear(2500);
      return;
    }

    setCopiedId(null);
    setCopyBanner({
      message: `Unable to access clipboard. Copy invite manually: ${url}`,
      tone: "error",
    });
    scheduleBannerClear(5000);
  };

  return (
    <section
      aria-labelledby="upcoming-meetings-heading"
      className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h3
            id="upcoming-meetings-heading"
            className="text-base font-semibold text-ink"
          >
            Upcoming Meetings
          </h3>
          <p className="text-xs text-ink-muted">
            Active and scheduled sessions ready to start
          </p>
        </div>
        <span className="rounded-full bg-zoom-blue-soft px-2.5 py-1 text-xs font-semibold text-zoom-blue">
          {isLoading ? "Loading" : `${meetings.length} total`}
        </span>
      </div>

      {copyBanner && (
        <p
          role="status"
          aria-live="polite"
          className={`mb-4 break-all rounded-xl border px-3.5 py-2 text-xs font-medium ${
            copyBanner.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          {copyBanner.message}
        </p>
      )}

      {isLoading ? (
        <MeetingListSkeleton count={2} label="Loading upcoming meetings" />
      ) : meetings.length === 0 ? (
        <EmptyMeetingsState
          icon={Calendar}
          title="No upcoming meetings"
          description="Scheduled and active meetings will appear here once created."
        />
      ) : (
        <ul className="space-y-3">
          {meetings.map((meeting) => {
            const isLive = meeting.status === "active";
            const isCopied = copiedId === meeting.id;
            const isPending = pendingCode === meeting.meetingCode;

            return (
              <li
                key={meeting.id}
                className="rounded-xl border border-border-subtle bg-canvas p-4 transition-colors hover:border-border-strong"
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
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-zoom-blue-soft px-2.5 py-0.5 text-[11px] font-semibold text-zoom-blue">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rounded-full bg-zoom-blue"
                          />
                          Scheduled
                        </span>
                      )}

                      <span className="font-mono text-xs font-medium text-ink-muted">
                        ID: {meeting.meetingCode}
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
                        <time dateTime={meeting.scheduledAt} suppressHydrationWarning>
                          {formatMeetingTime(meeting.scheduledAt)}
                        </time>
                        <span>({formatDurationMinutes(meeting.durationMinutes)})</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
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

                    {!isLive && onStartMeeting && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => onStartMeeting(meeting)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-zoom-blue px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-zoom-blue-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isPending ? "Starting..." : "Start"}</span>
                      </button>
                    )}

                    {isLive && (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-zoom-blue/15 px-3 py-1.5 text-xs font-semibold text-zoom-blue">
                        <Video className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Active</span>
                      </span>
                    )}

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
