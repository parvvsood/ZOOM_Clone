"use client";

import { type RefObject, useRef, useState } from "react";
import {
  LogOut,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Users,
  Video,
  VideoOff,
} from "lucide-react";

import { Modal } from "@/components/modals/Modal";

interface MeetingToolbarProps {
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  participantCount: number;
  isParticipantsOpen: boolean;
  isHost: boolean;
  controlsDisabled: boolean;
  participantsButtonRef?: RefObject<HTMLButtonElement | null>;
  isEndConfirmOpen?: boolean;
  onEndConfirmOpenChange?: (open: boolean) => void;
  onToggleAudio: () => Promise<void> | void;
  onToggleVideo: () => Promise<void> | void;
  onToggleScreenShare: () => Promise<void> | void;
  onToggleParticipants: () => void;
  onLeaveMeeting: () => void;
  onEndMeetingForAll: () => Promise<{ ok: boolean; message?: string }>;
}

export function MeetingToolbar({
  isAudioEnabled,
  isVideoEnabled,
  isScreenSharing,
  participantCount,
  isParticipantsOpen,
  isHost,
  controlsDisabled,
  participantsButtonRef,
  isEndConfirmOpen,
  onEndConfirmOpenChange,
  onToggleAudio,
  onToggleVideo,
  onToggleScreenShare,
  onToggleParticipants,
  onLeaveMeeting,
  onEndMeetingForAll,
}: MeetingToolbarProps) {
  const [internalConfirmOpen, setInternalConfirmOpen] = useState(false);
  const confirmOpen =
    isEndConfirmOpen !== undefined ? isEndConfirmOpen : internalConfirmOpen;
  const setConfirmOpen = (open: boolean) => {
    if (onEndConfirmOpenChange) {
      onEndConfirmOpenChange(open);
    } else {
      setInternalConfirmOpen(open);
    }
  };
  const [isEnding, setIsEnding] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);
  const leaveTriggerRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const endLockRef = useRef(false);

  const handleLeaveOrOpenConfirm = () => {
    if (endLockRef.current) {
      return;
    }
    if (!isHost) {
      endLockRef.current = true;
      onLeaveMeeting();
      return;
    }
    setEndError(null);
    setConfirmOpen(true);
  };

  const handleHostLeaveOnly = () => {
    if (endLockRef.current) {
      return;
    }
    endLockRef.current = true;
    setConfirmOpen(false);
    onLeaveMeeting();
  };

  const handleHostEndForAll = async () => {
    if (endLockRef.current) {
      return;
    }
    endLockRef.current = true;
    setIsEnding(true);
    setEndError(null);

    try {
      const result = await onEndMeetingForAll();
      if (!result.ok) {
        endLockRef.current = false;
        setEndError(
          result.message ?? "Unable to end meeting for all participants.",
        );
        return;
      }
      setConfirmOpen(false);
    } finally {
      setIsEnding(false);
    }
  };

  return (
    <>
      <footer className="shrink-0 border-t border-[var(--color-room-border)] bg-[var(--color-room-surface)] px-2.5 py-2.5 text-white sm:px-6 sm:py-3">
        <div
          role="toolbar"
          aria-label="Meeting controls"
          className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-1.5 sm:gap-2.5"
        >
          <button
            type="button"
            onClick={() => void onToggleAudio()}
            disabled={controlsDisabled}
            aria-pressed={isAudioEnabled}
            aria-label={isAudioEnabled ? "Mute microphone" : "Unmute microphone"}
            className={`inline-flex min-w-[60px] flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue-accent sm:min-w-[84px] sm:flex-row sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs sm:font-semibold ${
              isAudioEnabled
                ? "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
                : "bg-rose-600/90 text-white hover:bg-rose-600"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isAudioEnabled ? (
              <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{isAudioEnabled ? "Mute" : "Unmute"}</span>
          </button>

          <button
            type="button"
            onClick={() => void onToggleVideo()}
            disabled={controlsDisabled}
            aria-pressed={isVideoEnabled}
            aria-label={isVideoEnabled ? "Stop camera" : "Start camera"}
            className={`inline-flex min-w-[60px] flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue-accent sm:min-w-[96px] sm:flex-row sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs sm:font-semibold ${
              isVideoEnabled
                ? "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
                : "bg-rose-600/90 text-white hover:bg-rose-600"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isVideoEnabled ? (
              <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <VideoOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{isVideoEnabled ? "Stop Video" : "Start Video"}</span>
          </button>

          <button
            type="button"
            onClick={() => void onToggleScreenShare()}
            disabled={controlsDisabled}
            aria-pressed={isScreenSharing}
            aria-label={isScreenSharing ? "Stop sharing screen" : "Share screen"}
            className={`inline-flex min-w-[60px] flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue-accent sm:min-w-[106px] sm:flex-row sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs sm:font-semibold ${
              isScreenSharing
                ? "bg-emerald-600 text-white hover:bg-emerald-500"
                : "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isScreenSharing ? (
              <MonitorOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{isScreenSharing ? "Stop Share" : "Share"}</span>
          </button>

          <button
            ref={participantsButtonRef}
            type="button"
            onClick={onToggleParticipants}
            aria-pressed={isParticipantsOpen}
            aria-label={`Participants (${participantCount})`}
            className={`relative inline-flex min-w-[64px] flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue-accent sm:min-w-[116px] sm:flex-row sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs sm:font-semibold ${
              isParticipantsOpen
                ? "bg-zoom-blue text-white hover:bg-zoom-blue-hover"
                : "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
            }`}
          >
            <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              People
              <span className="ml-1 inline-flex items-center justify-center rounded-full bg-black/30 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                {participantCount}
              </span>
            </span>
          </button>

          <button
            ref={leaveTriggerRef}
            type="button"
            onClick={handleLeaveOrOpenConfirm}
            aria-label={isHost ? "End or leave meeting" : "Leave meeting"}
            className="inline-flex min-w-[60px] flex-col items-center justify-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-rose-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:min-w-[96px] sm:flex-row sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isHost ? "End" : "Leave"}</span>
          </button>
        </div>
      </footer>

      <Modal
        isOpen={confirmOpen}
        onClose={() => {
          if (!isEnding) {
            setConfirmOpen(false);
          }
        }}
        title="End or Leave Meeting?"
        subtitle="Ending for all disconnects every participant and closes this meeting."
        returnFocusTo={leaveTriggerRef}
        initialFocusRef={cancelButtonRef}
      >
        <div className="space-y-4">
          {endError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
            >
              {endError}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={isEnding}
              onClick={() => void handleHostEndForAll()}
              className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isEnding ? "Ending Meeting..." : "End Meeting for All"}
            </button>

            <button
              type="button"
              disabled={isEnding}
              onClick={handleHostLeaveOnly}
              className="w-full rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-muted-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              Leave Meeting Only
            </button>

            <button
              ref={cancelButtonRef}
              type="button"
              disabled={isEnding}
              onClick={() => setConfirmOpen(false)}
              className="w-full rounded-xl px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
