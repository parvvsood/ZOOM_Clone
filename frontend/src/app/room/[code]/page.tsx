"use client";

import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertCircle, RefreshCw } from "lucide-react";

import { MeetingToolbar } from "@/components/room/MeetingToolbar";
import { ParticipantsPanel } from "@/components/room/ParticipantsPanel";
import { TopMeetingBar } from "@/components/room/TopMeetingBar";
import { VideoGrid } from "@/components/room/VideoGrid";
import { useWebRTC } from "@/hooks/useWebRTC";
import { ApiError, getMeeting } from "@/lib/api";
import { normalizeMeetingCode } from "@/lib/meeting-utils";
import { getPreJoinState } from "@/lib/prejoin-storage";
import { setRoomExitNotice } from "@/lib/room-exit-notice";
import { buildRoomTiles } from "@/lib/room-layout";
import { type MeetingSummary, mapMeetingRecordToSummary } from "@/types/meeting";

const noopSubscribe = () => () => {};

function MeetingRoomContent() {
  const router = useRouter();
  const params = useParams<{ code: string }>();
  const rawCode = decodeURIComponent(params?.code ?? "");
  const meetingCode = normalizeMeetingCode(rawCode);

  const [meeting, setMeeting] = useState<MeetingSummary | null>(null);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(true);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);
  const [isEndConfirmOpen, setIsEndConfirmOpen] = useState(false);

  const isMountedRef = useRef(true);
  const participantsButtonRef = useRef<HTMLButtonElement>(null);

  const fallbackMeta = useSyncExternalStore(
    noopSubscribe,
    () => {
      const preJoin = getPreJoinState(meetingCode);
      if (!preJoin) {
        return "Guest|participant";
      }
      return `${preJoin.displayName || "Guest"}|${preJoin.role ?? "participant"}`;
    },
    () => "Guest|participant",
  );
  const [fallbackDisplayName, fallbackRole] = fallbackMeta.split("|");

  const {
    localStream,
    remoteStreams,
    peers,
    selfPeer,
    connectionState,
    isAudioEnabled,
    isVideoEnabled,
    isScreenSharing,
    error,
    notice,
    terminatedReason,
    terminatedMessage,
    toggleAudio,
    toggleVideo,
    startScreenShare,
    stopScreenShare,
    mutePeer,
    muteAll,
    kickPeer,
    leaveRoom,
    endMeetingForAll,
    reconnect,
  } = useWebRTC(meetingCode);

  useEffect(() => {
    isMountedRef.current = true;
    const controller = new AbortController();

    getMeeting(meetingCode, controller.signal)
      .then((detail) => {
        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }
        setMeeting(mapMeetingRecordToSummary(detail));
      })
      .catch((err: unknown) => {
        if (
          (err instanceof DOMException && err.name === "AbortError") ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        if (!isMountedRef.current) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setMeeting(null);
        }
      })
      .finally(() => {
        if (isMountedRef.current && !controller.signal.aborted) {
          setIsLoadingMetadata(false);
        }
      });

    return () => {
      isMountedRef.current = false;
      controller.abort();
    };
  }, [meetingCode]);

  useEffect(() => {
    if (!terminatedReason) {
      return;
    }

    setRoomExitNotice({
      meetingCode,
      reason: terminatedReason,
      message:
        terminatedMessage ??
        (terminatedReason === "kicked"
          ? `You were removed from meeting ${meetingCode} by the host.`
          : `Meeting ${meetingCode} has been ended by the host.`),
      tone: terminatedReason === "kicked" ? "error" : "success",
    });

    router.replace("/");
  }, [terminatedReason, terminatedMessage, meetingCode, router]);

  const isHost = Boolean(selfPeer?.is_host ?? fallbackRole === "host");
  const { tiles, screenShareTile } = buildRoomTiles({
    selfPeer,
    fallbackDisplayName,
    fallbackIsHost: isHost,
    localStream,
    isAudioEnabled,
    isVideoEnabled,
    isScreenSharing,
    peers,
    remoteStreams,
  });

  const handleLeave = () => {
    leaveRoom();
    router.push("/");
  };

  const handleEndForAll = async () => {
    const result = await endMeetingForAll();
    if (result.ok) {
      setRoomExitNotice({
        meetingCode,
        reason: "meeting_ended",
        message: `Ended meeting ${meetingCode} for all participants.`,
        tone: "success",
      });
      router.push("/");
    }
    return result;
  };

  const handleToggleScreenShare = async () => {
    if (isScreenSharing) {
      await stopScreenShare();
    } else {
      await startScreenShare();
    }
  };

  const controlsDisabled =
    connectionState === "error" ||
    connectionState === "disconnected" ||
    terminatedReason !== null;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[var(--color-room-bg)] text-white">
      <TopMeetingBar
        meetingCode={meetingCode}
        title={meeting?.title ?? `Meeting ${meetingCode}`}
        isLoadingMetadata={isLoadingMetadata}
        startedAtIso={meeting?.startedAt ?? null}
        connectionState={connectionState}
        isHost={isHost}
      />

      <main className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col gap-3 px-3 py-3 sm:px-6 sm:py-4">
        {error && (
          <div
            role="alert"
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-100 sm:text-sm"
          >
            <div className="flex items-center gap-2">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-rose-300"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>

            <div className="flex items-center gap-2">
              {connectionState === "disconnected" && !terminatedReason && (
                <button
                  type="button"
                  onClick={reconnect}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/30 bg-rose-900/60 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reconnect</span>
                </button>
              )}
              <Link
                href={`/join/${encodeURIComponent(meetingCode)}`}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Return to Pre-Join
              </Link>
            </div>
          </div>
        )}

        {notice && !error && (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 rounded-xl border border-amber-400/30 bg-amber-950/40 px-4 py-2 text-xs text-amber-100"
          >
            {notice}
          </div>
        )}

        {(connectionState === "idle" ||
          connectionState === "connecting" ||
          connectionState === "reconnecting") &&
        !error ? (
          <div
            role="status"
            className="shrink-0 rounded-xl border border-[var(--color-room-border)] bg-[var(--color-room-surface)] px-4 py-2 text-xs text-slate-300"
          >
            {connectionState === "reconnecting"
              ? "Reconnecting to real-time meeting room..."
              : "Connecting to real-time meeting room..."}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 gap-3 lg:gap-4">
          <VideoGrid tiles={tiles} screenShareTile={screenShareTile} />

          <ParticipantsPanel
            isOpen={isParticipantsOpen}
            onClose={() => setIsParticipantsOpen(false)}
            tiles={tiles}
            isCurrentUserHost={isHost}
            controlsDisabled={controlsDisabled}
            returnFocusTo={participantsButtonRef}
            onMutePeer={mutePeer}
            onMuteAll={muteAll}
            onKickPeer={kickPeer}
            onRequestEndMeeting={() => setIsEndConfirmOpen(true)}
          />
        </div>
      </main>

      <MeetingToolbar
        isAudioEnabled={isAudioEnabled}
        isVideoEnabled={isVideoEnabled}
        isScreenSharing={isScreenSharing}
        participantCount={tiles.length}
        isParticipantsOpen={isParticipantsOpen}
        isHost={isHost}
        controlsDisabled={controlsDisabled}
        participantsButtonRef={participantsButtonRef}
        isEndConfirmOpen={isEndConfirmOpen}
        onEndConfirmOpenChange={setIsEndConfirmOpen}
        onToggleAudio={toggleAudio}
        onToggleVideo={toggleVideo}
        onToggleScreenShare={handleToggleScreenShare}
        onToggleParticipants={() => setIsParticipantsOpen((prev) => !prev)}
        onLeaveMeeting={handleLeave}
        onEndMeetingForAll={handleEndForAll}
      />
    </div>
  );
}

export default function RoomPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh items-center justify-center bg-[var(--color-room-bg)] text-sm text-slate-300">
          Loading meeting room...
        </div>
      }
    >
      <MeetingRoomContent />
    </Suspense>
  );
}
