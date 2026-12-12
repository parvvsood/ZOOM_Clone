"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Radio,
  ShieldCheck,
  Video,
} from "lucide-react";

import { copyTextToClipboard } from "@/lib/clipboard";
import { buildJoinInviteUrl } from "@/lib/meeting-utils";
import {
  computeElapsedSeconds,
  formatElapsedDuration,
} from "@/lib/room-layout";
import type { RTCConnectionState } from "@/lib/webrtc-manager";

interface TopMeetingBarProps {
  meetingCode: string;
  title: string;
  isLoadingMetadata: boolean;
  startedAtIso?: string | null;
  connectionState: RTCConnectionState;
  isHost: boolean;
}

function getConnectionBadgeMeta(state: RTCConnectionState): {
  label: string;
  dotClassName: string;
  pillClassName: string;
} {
  switch (state) {
    case "connected":
      return {
        label: "Connected",
        dotClassName: "bg-emerald-400",
        pillClassName: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200",
      };
    case "reconnecting":
      return {
        label: "Reconnecting...",
        dotClassName: "bg-amber-400 animate-pulse",
        pillClassName: "border-amber-500/30 bg-amber-500/10 text-amber-200",
      };
    case "connecting":
    case "idle":
      return {
        label: "Connecting...",
        dotClassName: "bg-amber-400 animate-pulse",
        pillClassName: "border-amber-500/30 bg-amber-500/10 text-amber-200",
      };
    case "error":
      return {
        label: "Connection Error",
        dotClassName: "bg-rose-400",
        pillClassName: "border-rose-500/30 bg-rose-500/10 text-rose-200",
      };
    case "disconnected":
      return {
        label: "Disconnected",
        dotClassName: "bg-slate-400",
        pillClassName: "border-slate-500/30 bg-slate-500/10 text-slate-300",
      };
  }
}

export function TopMeetingBar({
  meetingCode,
  title,
  isLoadingMetadata,
  startedAtIso,
  connectionState,
  isHost,
}: TopMeetingBarProps) {
  const [fallbackAnchorMs] = useState(() => Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(() =>
    computeElapsedSeconds(startedAtIso, fallbackAnchorMs),
  );
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncElapsed = () => {
      setElapsedSeconds(computeElapsedSeconds(startedAtIso, fallbackAnchorMs));
    };

    const tickTimer = window.setInterval(syncElapsed, 1000);
    const immediateSync = window.setTimeout(syncElapsed, 0);

    return () => {
      window.clearInterval(tickTimer);
      window.clearTimeout(immediateSync);
    };
  }, [startedAtIso, fallbackAnchorMs]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyInvite = async () => {
    const inviteUrl = buildJoinInviteUrl(
      meetingCode,
      typeof window !== "undefined" ? window.location.origin : "",
    );
    const result = await copyTextToClipboard(inviteUrl);
    setCopyStatus(result.ok ? "copied" : "failed");

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyStatus("idle");
      copyTimerRef.current = null;
    }, 2500);
  };

  const statusMeta = getConnectionBadgeMeta(connectionState);

  return (
    <header className="shrink-0 border-b border-[var(--color-room-border)] bg-[var(--color-room-surface)] px-3 py-2.5 text-white sm:px-6 sm:py-3">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zoom-blue text-white shadow-xs">
            <Video className="h-4 w-4" aria-hidden="true" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {isLoadingMetadata ? (
                <span
                  aria-label="Loading meeting title"
                  className="inline-block h-4 w-32 animate-pulse rounded bg-[var(--color-room-elevated)]"
                />
              ) : (
                <h1 className="truncate text-sm font-semibold tracking-tight text-white sm:text-base">
                  {title}
                </h1>
              )}
              {isHost && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zoom-blue/20 px-2 py-0.5 text-[11px] font-medium text-blue-300 ring-1 ring-zoom-blue/40">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Host
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300">
              <span className="font-mono text-slate-300">ID: {meetingCode}</span>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-200">
                <Clock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                <span aria-label="Meeting duration">
                  {formatElapsedDuration(elapsedSeconds)}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${statusMeta.pillClassName}`}
          >
            <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClassName}`} />
            <span>{statusMeta.label}</span>
          </span>

          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-room-border)] bg-[var(--color-room-elevated)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue-accent"
            aria-label={
              copyStatus === "copied"
                ? "Invite link copied"
                : copyStatus === "failed"
                  ? "Failed to copy invite link"
                  : "Copy meeting invite link"
            }
          >
            {copyStatus === "copied" ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
            )}
            <span>
              {copyStatus === "copied"
                ? "Copied!"
                : copyStatus === "failed"
                  ? "Copy failed"
                  : "Copy Invite"}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
