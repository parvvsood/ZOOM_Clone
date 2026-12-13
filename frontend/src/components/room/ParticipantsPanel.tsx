"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Monitor,
  Power,
  Search,
  Shield,
  UserMinus,
  Video,
  VideoOff,
  VolumeX,
  X,
} from "lucide-react";

import { Modal } from "@/components/modals/Modal";
import {
  filterAndSortParticipants,
  getParticipantHostPermissions,
} from "@/lib/participants-panel";
import {
  type RoomParticipantTile,
  getParticipantInitials,
} from "@/lib/room-layout";
import type { HostControlResult } from "@/lib/webrtc-manager";

interface ParticipantsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  tiles: readonly RoomParticipantTile[];
  isCurrentUserHost: boolean;
  controlsDisabled: boolean;
  returnFocusTo?: RefObject<HTMLElement | null>;
  onMutePeer: (participantId: number) => Promise<HostControlResult>;
  onMuteAll: () => Promise<HostControlResult>;
  onKickPeer: (
    participantId: number,
    reason?: string,
  ) => Promise<HostControlResult>;
  onRequestEndMeeting: () => void;
}

interface PanelFeedbackState {
  tone: "success" | "error";
  message: string;
}

export function ParticipantsPanel({
  isOpen,
  onClose,
  tiles,
  isCurrentUserHost,
  controlsDisabled,
  returnFocusTo,
  onMutePeer,
  onMuteAll,
  onKickPeer,
  onRequestEndMeeting,
}: ParticipantsPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [isMuteAllPending, setIsMuteAllPending] = useState(false);
  const [pendingPeerActions, setPendingPeerActions] = useState<
    Record<number, "mute" | "kick">
  >({});
  const [kickCandidate, setKickCandidate] =
    useState<RoomParticipantTile | null>(null);
  const [feedback, setFeedback] = useState<PanelFeedbackState | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const kickTriggerRef = useRef<HTMLButtonElement | null>(null);
  const kickCancelRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);

  const showFeedback = (tone: "success" | "error", message: string) => {
    setFeedback({ tone, message });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        returnFocusTo?.current?.focus();
      }
      return;
    }

    wasOpenRef.current = true;
    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && kickCandidate === null) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, returnFocusTo, kickCandidate]);

  if (!isOpen) {
    return null;
  }

  const visibleParticipants = filterAndSortParticipants(tiles, searchQuery);
  const unmutedGuestCount = tiles.filter(
    (tile) => !tile.isLocal && !tile.isHost && tile.isAudioEnabled,
  ).length;
  const anyGuestCount = tiles.filter(
    (tile) => !tile.isLocal && !tile.isHost,
  ).length;

  const handleMuteSingle = async (tile: RoomParticipantTile) => {
    if (pendingPeerActions[tile.participantId] || controlsDisabled) {
      return;
    }
    setPendingPeerActions((prev) => ({
      ...prev,
      [tile.participantId]: "mute",
    }));

    try {
      const result = await onMutePeer(tile.participantId);
      if (result.ok) {
        showFeedback("success", `Muted ${tile.displayName}.`);
      } else {
        showFeedback(
          "error",
          result.message ?? `Unable to mute ${tile.displayName}.`,
        );
      }
    } finally {
      setPendingPeerActions((prev) => {
        const next = { ...prev };
        delete next[tile.participantId];
        return next;
      });
    }
  };

  const handleMuteAllGuests = async () => {
    if (isMuteAllPending || controlsDisabled) {
      return;
    }
    setIsMuteAllPending(true);
    try {
      const result = await onMuteAll();
      if (result.ok) {
        const count = result.affectedPeerIds?.length ?? 0;
        showFeedback(
          "success",
          count > 0
            ? `Sent mute request to ${count} ${count === 1 ? "participant" : "participants"}.`
            : "All participants are already muted.",
        );
      } else {
        showFeedback(
          "error",
          result.message ?? "Unable to mute all participants.",
        );
      }
    } finally {
      setIsMuteAllPending(false);
    }
  };

  const handleConfirmKick = async () => {
    if (!kickCandidate) {
      return;
    }
    const target = kickCandidate;
    if (pendingPeerActions[target.participantId] || controlsDisabled) {
      return;
    }

    setPendingPeerActions((prev) => ({
      ...prev,
      [target.participantId]: "kick",
    }));

    try {
      const result = await onKickPeer(
        target.participantId,
        "Removed by meeting host.",
      );
      if (result.ok) {
        setKickCandidate(null);
        showFeedback("success", `Removed ${target.displayName}.`);
      } else {
        setKickCandidate(null);
        showFeedback(
          "error",
          result.message ?? `Unable to remove ${target.displayName}.`,
        );
      }
    } finally {
      setPendingPeerActions((prev) => {
        const next = { ...prev };
        delete next[target.participantId];
        return next;
      });
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-black/55 backdrop-blur-xs lg:static lg:inset-auto lg:z-auto lg:w-80 lg:shrink-0 lg:bg-transparent lg:backdrop-blur-none xl:w-96"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
      >
        <aside
          role="dialog"
          aria-label={`Participants (${tiles.length})`}
          className="flex h-full w-full max-w-xs flex-col overflow-hidden border-l border-[var(--color-room-border)] bg-[var(--color-room-surface)] text-white shadow-2xl sm:max-w-sm lg:w-full lg:max-w-none lg:rounded-2xl lg:border lg:shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--color-room-border)] px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-white">Participants</h2>
              <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-[var(--color-room-elevated)] px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-200">
                {tiles.length}
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close participants panel"
              className="rounded-lg p-1.5 text-slate-300 transition-colors hover:bg-[var(--color-room-elevated)] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue-accent"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="border-b border-[var(--color-room-border)] px-4 py-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search participants..."
                aria-label="Search participants"
                className="w-full rounded-xl border border-[var(--color-room-border)] bg-[var(--color-room-bg)] py-2 pr-8 pl-9 text-xs text-white placeholder:text-slate-400 focus:border-zoom-blue-accent focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear participant search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div
              role={feedback.tone === "error" ? "alert" : "status"}
              aria-live="polite"
              className={`mx-4 mt-3 rounded-xl border px-3 py-2 text-xs ${
                feedback.tone === "error"
                  ? "border-rose-500/40 bg-rose-950/60 text-rose-100"
                  : "border-emerald-500/40 bg-emerald-950/50 text-emerald-100"
              }`}
            >
              {feedback.message}
            </div>
          )}

          <ul
            aria-label="Active room participants"
            className="flex-1 divide-y divide-[var(--color-room-border)]/60 overflow-y-auto px-4 py-2"
          >
            {visibleParticipants.length === 0 ? (
              <li className="py-8 text-center text-xs text-slate-400">
                No participants match &ldquo;{searchQuery.trim()}&rdquo;.
              </li>
            ) : (
              visibleParticipants.map((tile) => {
                const { canMute, canKick } = getParticipantHostPermissions(
                  tile,
                  isCurrentUserHost,
                );
                const pendingAction = pendingPeerActions[tile.participantId];

                return (
                  <li
                    key={tile.key}
                    className="flex items-center justify-between gap-2.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-room-elevated)] text-xs font-semibold text-white ring-1 ring-[var(--color-room-border)]">
                        {getParticipantInitials(tile.displayName)}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-white">
                            {tile.displayName}
                          </span>
                          {tile.isLocal && (
                            <span className="text-[11px] font-normal text-slate-400">
                              (You)
                            </span>
                          )}
                          {tile.isHost && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-zoom-blue/25 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300 ring-1 ring-zoom-blue/40">
                              <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                              Host
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex items-center gap-2 text-slate-400">
                          {tile.isAudioEnabled ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] text-emerald-400"
                              aria-label={`${tile.displayName} microphone on`}
                            >
                              <Mic className="h-3 w-3" aria-hidden="true" />
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] text-rose-400"
                              aria-label={`${tile.displayName} microphone muted`}
                            >
                              <MicOff className="h-3 w-3" aria-hidden="true" />
                            </span>
                          )}

                          {tile.isVideoEnabled ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] text-slate-300"
                              aria-label={`${tile.displayName} camera on`}
                            >
                              <Video className="h-3 w-3" aria-hidden="true" />
                            </span>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] text-slate-500"
                              aria-label={`${tile.displayName} camera off`}
                            >
                              <VideoOff className="h-3 w-3" aria-hidden="true" />
                            </span>
                          )}

                          {tile.isScreenSharing && (
                            <span
                              className="inline-flex items-center gap-1 rounded bg-emerald-600/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
                              aria-label={`${tile.displayName} sharing screen`}
                            >
                              <Monitor className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Sharing</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {(canMute || canKick) && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {canMute && (
                          <button
                            type="button"
                            disabled={
                              controlsDisabled ||
                              !tile.isAudioEnabled ||
                              pendingAction !== undefined
                            }
                            onClick={() => void handleMuteSingle(tile)}
                            aria-label={`Mute ${tile.displayName}`}
                            className="rounded-lg border border-[var(--color-room-border)] bg-[var(--color-room-elevated)] px-2 py-1 text-[11px] font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {pendingAction === "mute"
                              ? "Muting..."
                              : tile.isAudioEnabled
                                ? "Mute"
                                : "Muted"}
                          </button>
                        )}

                        {canKick && (
                          <button
                            type="button"
                            disabled={
                              controlsDisabled || pendingAction !== undefined
                            }
                            onClick={(event) => {
                              kickTriggerRef.current = event.currentTarget;
                              setKickCandidate(tile);
                            }}
                            aria-label={`Remove ${tile.displayName}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/50 px-2 py-1 text-[11px] font-medium text-rose-200 transition-colors hover:bg-rose-900/70 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <UserMinus className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {pendingAction === "kick"
                                ? "Removing..."
                                : "Remove"}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })
            )}
          </ul>

          {isCurrentUserHost && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-room-border)] bg-[var(--color-room-bg)]/60 px-4 py-3">
              <button
                type="button"
                disabled={
                  controlsDisabled ||
                  isMuteAllPending ||
                  anyGuestCount === 0
                }
                onClick={() => void handleMuteAllGuests()}
                aria-label="Mute All Guests"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--color-room-border)] bg-[var(--color-room-elevated)] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isMuteAllPending
                    ? "Muting All..."
                    : unmutedGuestCount > 0
                      ? `Mute All (${unmutedGuestCount})`
                      : "Mute All"}
                </span>
              </button>

              <button
                type="button"
                disabled={controlsDisabled}
                onClick={onRequestEndMeeting}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                <span>End Meeting</span>
              </button>
            </div>
          )}
        </aside>
      </div>

      <Modal
        isOpen={kickCandidate !== null}
        onClose={() => {
          if (
            kickCandidate &&
            pendingPeerActions[kickCandidate.participantId] === "kick"
          ) {
            return;
          }
          setKickCandidate(null);
        }}
        title={
          kickCandidate
            ? `Remove ${kickCandidate.displayName}?`
            : "Remove Participant?"
        }
        subtitle="They will be disconnected immediately and cannot rejoin with their current token."
        returnFocusTo={kickTriggerRef}
        initialFocusRef={kickCancelRef}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row-reverse">
          <button
            type="button"
            disabled={
              !kickCandidate ||
              pendingPeerActions[kickCandidate.participantId] === "kick"
            }
            onClick={() => void handleConfirmKick()}
            className="inline-flex flex-1 items-center justify-center rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {kickCandidate &&
            pendingPeerActions[kickCandidate.participantId] === "kick"
              ? "Removing..."
              : "Remove Participant"}
          </button>

          <button
            ref={kickCancelRef}
            type="button"
            disabled={
              Boolean(kickCandidate) &&
              pendingPeerActions[kickCandidate!.participantId] === "kick"
            }
            onClick={() => setKickCandidate(null)}
            className="inline-flex flex-1 items-center justify-center rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-muted-surface"
          >
            Cancel
          </button>
        </div>
      </Modal>
    </>
  );
}
