"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  PlusSquare,
  Share2,
  Video,
  X,
} from "lucide-react";

import { JoinMeetingModal } from "@/components/modals/JoinMeetingModal";
import {
  ScheduleMeetingModal,
  type ScheduledMeetingCreated,
} from "@/components/modals/ScheduleMeetingModal";
import { copyTextToClipboard } from "@/lib/clipboard";
import { createInstantMeetingAction } from "@/lib/meeting-actions";
import {
  type ValidatedJoinMeeting,
  type ValidatedScheduleMeeting,
  buildJoinInviteUrl,
} from "@/lib/meeting-utils";

type FeedbackState = {
  message: string;
  tone: "info" | "success" | "error";
} | null;

type ActiveModal = "join" | "schedule" | null;

interface ActionCardGridProps {
  quickInviteCode?: string | null;
  onJoinValidated?: (data: ValidatedJoinMeeting) => void;
  onScheduleValidated?: (data: ValidatedScheduleMeeting) => void;
  onMeetingScheduled?: (
    created: ScheduledMeetingCreated,
  ) => Promise<void> | void;
}

export function ActionCardGrid({
  quickInviteCode = null,
  onJoinValidated,
  onScheduleValidated,
  onMeetingScheduled,
}: ActionCardGridProps = {}) {
  const router = useRouter();
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [isCreatingInstant, setIsCreatingInstant] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState>(null);
  const [scheduledSummary, setScheduledSummary] =
    useState<ScheduledMeetingCreated | null>(null);
  const [copiedSummaryLink, setCopiedSummaryLink] = useState(false);

  const resetTimerRef = useRef<number | null>(null);
  const creatingInstantRef = useRef(false);
  const joinButtonRef = useRef<HTMLButtonElement>(null);
  const scheduleButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const scheduleReset = (callback: () => void, delayMs = 2500) => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(callback, delayMs);
  };

  const handleCloseModal = useCallback(() => {
    setActiveModal(null);
  }, []);

  const handleNewMeeting = async () => {
    if (creatingInstantRef.current) {
      return;
    }

    creatingInstantRef.current = true;
    setIsCreatingInstant(true);
    setFeedback(null);

    try {
      const result = await createInstantMeetingAction();
      if (!result.ok) {
        setFeedback({ message: result.message, tone: "error" });
        scheduleReset(() => setFeedback(null), 5000);
        return;
      }

      router.push(`/join/${result.meetingCode}`);
    } finally {
      creatingInstantRef.current = false;
      setIsCreatingInstant(false);
    }
  };

  const handleMeetingScheduled = async (created: ScheduledMeetingCreated) => {
    setScheduledSummary(created);
    setCopiedSummaryLink(false);
    await onMeetingScheduled?.(created);
  };

  const handleCopyScheduledInvite = async () => {
    if (!scheduledSummary) {
      return;
    }
    const origin =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const inviteUrl = buildJoinInviteUrl(scheduledSummary.meetingCode, origin);

    const { ok } = await copyTextToClipboard(inviteUrl);
    if (ok) {
      setCopiedSummaryLink(true);
      scheduleReset(() => setCopiedSummaryLink(false), 2500);
      return;
    }

    setFeedback({
      message: `Unable to access clipboard. Copy invite manually: ${inviteUrl}`,
      tone: "error",
    });
  };

  const handleShareInvite = async () => {
    if (!quickInviteCode) {
      setCopiedInvite(false);
      setFeedback({
        message:
          "No active or upcoming meeting is available to share yet. Create or schedule a meeting first.",
        tone: "info",
      });
      scheduleReset(() => setFeedback(null), 4000);
      return;
    }

    const origin =
      typeof window !== "undefined" ? window.location.origin : undefined;
    const inviteUrl = buildJoinInviteUrl(quickInviteCode, origin);

    const { ok } = await copyTextToClipboard(inviteUrl);
    if (ok) {
      setCopiedInvite(true);
      setFeedback({
        message: `Invite link copied: ${inviteUrl}`,
        tone: "success",
      });
      scheduleReset(() => {
        setCopiedInvite(false);
        setFeedback(null);
      });
      return;
    }

    setCopiedInvite(false);
    setFeedback({
      message: `Unable to access clipboard. Copy invite manually: ${inviteUrl}`,
      tone: "error",
    });
    scheduleReset(() => setFeedback(null), 5000);
  };

  const scheduledShareUrl = scheduledSummary
    ? buildJoinInviteUrl(
        scheduledSummary.meetingCode,
        typeof window !== "undefined" ? window.location.origin : undefined,
      )
    : null;

  return (
    <section
      aria-labelledby="quick-actions-heading"
      className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3
          id="quick-actions-heading"
          className="text-sm font-semibold text-ink"
        >
          Quick Actions
        </h3>
        <span className="text-xs text-ink-muted">Instant controls</span>
      </div>

      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 lg:grid-cols-2">
        {/* New Meeting — Zoom Orange (#FF742E) */}
        <button
          type="button"
          disabled={isCreatingInstant}
          onClick={() => void handleNewMeeting()}
          className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl bg-zoom-orange p-4 text-left text-white shadow-xs transition-all hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-orange"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20">
            <Video className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="mt-3 block">
            <span className="block text-sm font-semibold">
              {isCreatingInstant ? "Creating..." : "New Meeting"}
            </span>
            <span className="mt-0.5 block text-xs text-orange-50/90">
              {isCreatingInstant ? "Opening lobby" : "Instant room"}
            </span>
          </span>
        </button>

        {/* Join Meeting — Zoom Blue (#0E71EB) */}
        <button
          ref={joinButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={activeModal === "join"}
          onClick={() => {
            setFeedback(null);
            setActiveModal("join");
          }}
          className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl bg-zoom-blue p-4 text-left text-white shadow-xs transition-colors hover:bg-zoom-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
            <PlusSquare className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="mt-3 block">
            <span className="block text-sm font-semibold">Join Meeting</span>
            <span className="mt-0.5 block text-xs text-blue-100">
              Via ID or link
            </span>
          </span>
        </button>

        {/* Schedule — Zoom Blue (#0E71EB) */}
        <button
          ref={scheduleButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={activeModal === "schedule"}
          onClick={() => {
            setFeedback(null);
            setActiveModal("schedule");
          }}
          className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl bg-zoom-blue p-4 text-left text-white shadow-xs transition-colors hover:bg-zoom-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
            <Calendar className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="mt-3 block">
            <span className="block text-sm font-semibold">Schedule</span>
            <span className="mt-0.5 block text-xs text-blue-100">
              Plan ahead
            </span>
          </span>
        </button>

        {/* Share Invite — Zoom Blue (#0E71EB) with clipboard copy */}
        <button
          type="button"
          onClick={() => void handleShareInvite()}
          className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl bg-zoom-blue p-4 text-left text-white shadow-xs transition-colors hover:bg-zoom-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15">
            {copiedInvite ? (
              <Check className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Share2 className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <span className="mt-3 block">
            <span className="block text-sm font-semibold">
              {copiedInvite ? "Invite Copied" : "Share Invite"}
            </span>
            <span className="mt-0.5 block text-xs text-blue-100">
              {copiedInvite ? "Ready to paste" : "Copy room URL"}
            </span>
          </span>
        </button>
      </div>

      {scheduledSummary && scheduledShareUrl && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">
                  Scheduled: {scheduledSummary.title}
                </p>
                <p className="mt-0.5 text-[11px] text-emerald-800">
                  ID:{" "}
                  <span className="font-mono font-semibold">
                    {scheduledSummary.meetingCode}
                  </span>{" "}
                  · {scheduledSummary.date} at {scheduledSummary.startTime} (
                  {scheduledSummary.durationMinutes} min)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setScheduledSummary(null)}
              aria-label="Dismiss scheduled meeting summary"
              className="rounded-md p-1 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <p className="break-all rounded-lg bg-white/80 px-2.5 py-1.5 font-mono text-[11px] text-emerald-900 ring-1 ring-emerald-200">
            {scheduledShareUrl}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyScheduledInvite()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-900 ring-1 ring-emerald-300 hover:bg-emerald-100"
            >
              {copiedSummaryLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Copied Invite</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy Invite</span>
                </>
              )}
            </button>
            <Link
              href={`/join/${scheduledSummary.meetingCode}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zoom-blue px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-zoom-blue-hover"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Lobby</span>
            </Link>
          </div>
        </div>
      )}

      {feedback && (
        <p
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          className={`mt-4 break-all rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : feedback.tone === "error"
                ? "border-rose-200 bg-rose-50 text-rose-900"
                : "border-border-subtle bg-canvas text-ink-secondary"
          }`}
        >
          {feedback.message}
        </p>
      )}

      <JoinMeetingModal
        isOpen={activeModal === "join"}
        onClose={handleCloseModal}
        returnFocusTo={joinButtonRef}
        onValidatedSubmit={onJoinValidated}
      />

      <ScheduleMeetingModal
        isOpen={activeModal === "schedule"}
        onClose={handleCloseModal}
        returnFocusTo={scheduleButtonRef}
        onValidatedSubmit={onScheduleValidated}
        onMeetingScheduled={handleMeetingScheduled}
      />
    </section>
  );
}
