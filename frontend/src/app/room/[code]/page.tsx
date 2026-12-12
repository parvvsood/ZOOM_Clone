"use client";

import { Suspense, useEffect, useRef } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  LogOut,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Radio,
  Shield,
  Video,
  VideoOff,
} from "lucide-react";

import { useWebRTC } from "@/hooks/useWebRTC";
import { normalizeMeetingCode } from "@/lib/meeting-utils";
import type { RemotePeerState } from "@/lib/webrtc-manager";

interface MediaVideoTileProps {
  label: string;
  subLabel?: string;
  stream: MediaStream | null;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  isHost?: boolean;
  muted?: boolean;
  mirror?: boolean;
}

function MediaVideoTile({
  label,
  subLabel,
  stream,
  isAudioEnabled,
  isVideoEnabled,
  isScreenSharing,
  isHost = false,
  muted = false,
  mirror = false,
}: MediaVideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  const hasLiveVideoTrack = Boolean(
    stream &&
      stream.getVideoTracks().some((t) => t.readyState !== "ended") &&
      (isVideoEnabled || isScreenSharing),
  );

  return (
    <div className="relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-room-border)] bg-[var(--color-room-surface)] text-white">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={muted}
        className={`h-full w-full object-cover ${mirror && !isScreenSharing ? "-scale-x-100" : ""} ${hasLiveVideoTrack ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />

      {!hasLiveVideoTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--color-room-surface)] px-4 pb-10 text-center sm:pb-0">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--color-room-elevated)] text-lg font-semibold text-white ring-1 ring-[var(--color-room-border)]">
            {label.slice(0, 2).toUpperCase()}
          </div>
          <p className="text-xs text-slate-300">Camera off</p>
        </div>
      )}

      <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
        {isHost && (
          <span className="inline-flex items-center gap-1 rounded-full bg-zoom-blue px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Shield className="h-3 w-3" aria-hidden="true" />
            Host
          </span>
        )}
        {isScreenSharing && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Monitor className="h-3 w-3" aria-hidden="true" />
            Sharing
          </span>
        )}
      </div>

      <div className="absolute bottom-3 left-3 flex max-w-[85%] items-center gap-2 rounded-full bg-black/65 px-3 py-1 text-xs text-white backdrop-blur-xs">
        {isAudioEnabled ? (
          <Mic className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
        ) : (
          <MicOff className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
        )}
        <span className="truncate font-medium">{label}</span>
        {subLabel && (
          <span className="hidden text-[11px] text-slate-300 sm:inline">
            · {subLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function RoomVerificationView() {
  const router = useRouter();
  const params = useParams<{ code: string }>();
  const rawCode = decodeURIComponent(params?.code ?? "");
  const meetingCode = normalizeMeetingCode(rawCode);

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
    toggleAudio,
    toggleVideo,
    startScreenShare,
    stopScreenShare,
    leaveRoom,
  } = useWebRTC(meetingCode);

  const handleLeave = () => {
    leaveRoom();
    router.push("/");
  };

  const statusLabel =
    connectionState === "connected"
      ? "Connected"
      : connectionState === "connecting"
        ? "Connecting..."
        : connectionState === "error"
          ? "Connection Error"
          : connectionState === "disconnected"
            ? "Disconnected"
            : "Initializing";

  return (
    <main className="flex min-h-screen w-full flex-col bg-[var(--color-room-bg)] text-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-room-border)] bg-[var(--color-room-surface)] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zoom-blue text-white">
            <Video className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold">Room {meetingCode}</p>
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <Radio
                className={`h-3 w-3 ${
                  connectionState === "connected"
                    ? "text-emerald-400"
                    : connectionState === "error"
                      ? "text-rose-400"
                      : "text-amber-400"
                }`}
                aria-hidden="true"
              />
              <span>{statusLabel}</span>
              <span>·</span>
              <span>
                {peers.length + (selfPeer ? 1 : 0)}{" "}
                {peers.length + (selfPeer ? 1 : 0) === 1
                  ? "participant"
                  : "participants"}
              </span>
            </div>
          </div>
        </div>

        <Link
          href={`/join/${encodeURIComponent(meetingCode)}`}
          className="rounded-lg border border-[var(--color-room-border)] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[var(--color-room-elevated)]"
        >
          Pre-Join Lobby
        </Link>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-100"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <Link
              href={`/join/${encodeURIComponent(meetingCode)}`}
              className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
            >
              Return to Pre-Join
            </Link>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-amber-400/30 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100"
          >
            {notice}
          </div>
        )}

        <section
          aria-label="Meeting media streams"
          className="grid flex-1 grid-cols-1 content-start gap-4 md:grid-cols-2"
        >
          <MediaVideoTile
            label={
              selfPeer
                ? `${selfPeer.display_name} (You)`
                : "Local Preview (You)"
            }
            subLabel={selfPeer ? `ID ${selfPeer.participant_id}` : undefined}
            stream={localStream}
            isAudioEnabled={isAudioEnabled}
            isVideoEnabled={isVideoEnabled}
            isScreenSharing={isScreenSharing}
            isHost={selfPeer?.is_host ?? false}
            muted
            mirror
          />

          {peers.map((peer: RemotePeerState) => (
            <MediaVideoTile
              key={peer.participant_id}
              label={peer.display_name}
              subLabel={`ID ${peer.participant_id} · ${peer.iceConnectionState}`}
              stream={remoteStreams.get(peer.participant_id) ?? null}
              isAudioEnabled={peer.audio_enabled}
              isVideoEnabled={peer.video_enabled}
              isScreenSharing={peer.screen_sharing}
              isHost={peer.is_host}
            />
          ))}
        </section>
      </div>

      <footer className="border-t border-[var(--color-room-border)] bg-[var(--color-room-surface)] px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={() => void toggleAudio()}
            disabled={connectionState === "error"}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
              isAudioEnabled
                ? "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
                : "bg-rose-600/90 text-white hover:bg-rose-600"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isAudioEnabled ? (
              <Mic className="h-4 w-4" aria-hidden="true" />
            ) : (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isAudioEnabled ? "Mute" : "Unmute"}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleVideo()}
            disabled={connectionState === "error"}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
              isVideoEnabled
                ? "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
                : "bg-rose-600/90 text-white hover:bg-rose-600"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isVideoEnabled ? (
              <Video className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VideoOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isVideoEnabled ? "Stop Video" : "Start Video"}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void (isScreenSharing ? stopScreenShare() : startScreenShare())
            }
            disabled={connectionState === "error"}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
              isScreenSharing
                ? "bg-emerald-600 text-white hover:bg-emerald-500"
                : "bg-[var(--color-room-elevated)] text-white hover:bg-slate-700"
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {isScreenSharing ? (
              <MonitorOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Monitor className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isScreenSharing ? "Stop Share" : "Share Screen"}</span>
          </button>

          <button
            type="button"
            onClick={handleLeave}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-rose-500 sm:text-sm"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Leave Meeting</span>
          </button>
        </div>
      </footer>
    </main>
  );
}

export default function RoomPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--color-room-bg)] text-sm text-slate-300">
          Connecting to meeting room...
        </div>
      }
    >
      <RoomVerificationView />
    </Suspense>
  );
}
