import { Calendar, Clock, History, User } from "lucide-react";

import {
  formatDurationMinutes,
  formatMeetingDate,
} from "@/lib/format-meeting";
import type { MeetingSummary } from "@/types/meeting";
import { EmptyMeetingsState, MeetingListSkeleton } from "./MeetingPanelStates";

interface RecentMeetingsPanelProps {
  meetings: readonly MeetingSummary[];
  isLoading?: boolean;
}

export function RecentMeetingsPanel({
  meetings,
  isLoading = false,
}: RecentMeetingsPanelProps) {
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
            Completed sessions and host history
          </p>
        </div>
        <span className="rounded-full bg-muted-surface px-2.5 py-1 text-xs font-medium text-ink-secondary">
          {isLoading ? "Loading" : `${meetings.length} past`}
        </span>
      </div>

      {isLoading ? (
        <MeetingListSkeleton count={2} label="Loading recent meetings" />
      ) : meetings.length === 0 ? (
        <EmptyMeetingsState
          icon={History}
          title="No recent meetings"
          description="Your completed meetings and session durations will appear here."
        />
      ) : (
        <ul className="space-y-3">
          {meetings.map((meeting) => (
            <li
              key={meeting.id}
              className="rounded-xl border border-border-subtle bg-canvas p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full bg-muted-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary">
                      Ended
                    </span>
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
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
