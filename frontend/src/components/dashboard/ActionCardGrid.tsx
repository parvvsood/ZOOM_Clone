"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Calendar, Check, PlusSquare, Share2, Video } from "lucide-react";

import { JoinMeetingModal } from "@/components/modals/JoinMeetingModal";
import { ScheduleMeetingModal } from "@/components/modals/ScheduleMeetingModal";
import { copyTextToClipboard } from "@/lib/clipboard";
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
}

export function ActionCardGrid({
  quickInviteCode = null,
  onJoinValidated,
  onScheduleValidated,
}: ActionCardGridProps = {}) {
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  const resetTimerRef = useRef<number | null>(null);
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

  const handlePlaceholderClick = (label: string) => {
    setFeedback({
      message: `${label} workflow will be enabled in upcoming modal and integration issues.`,
      tone: "info",
    });
    scheduleReset(() => setFeedback(null));
  };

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
          onClick={() => handlePlaceholderClick("New Meeting")}
          className="group flex min-h-[124px] flex-col items-start justify-between rounded-2xl bg-zoom-orange p-4 text-left text-white shadow-xs transition-all hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-orange"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/20">
            <Video className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="mt-3 block">
            <span className="block text-sm font-semibold">New Meeting</span>
            <span className="mt-0.5 block text-xs text-orange-50/90">
              Instant room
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
          onClick={handleShareInvite}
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

      {feedback && (
        <p
          role="status"
          aria-live="polite"
          className={`mt-4 break-all rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : feedback.tone === "error"
                ? "border-amber-200 bg-amber-50 text-amber-900"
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
      />
    </section>
  );
}
