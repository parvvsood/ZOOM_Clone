"use client";

import { useEffect, useRef } from "react";
import { Mic, MicOff, Monitor, Shield } from "lucide-react";

import {
  type RoomParticipantTile,
  getParticipantInitials,
} from "@/lib/room-layout";

interface VideoTileProps {
  tile: RoomParticipantTile;
  variant?: "grid" | "presentation" | "strip";
}

export function VideoTile({ tile, variant = "grid" }: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = tile.stream;
    }
  }, [tile.stream]);

  const isPresentation = variant === "presentation";
  const hasLiveVideo = Boolean(
    tile.stream &&
      tile.stream.getVideoTracks().some((track) => track.readyState !== "ended") &&
      (isPresentation ? tile.isScreenSharing : tile.isVideoEnabled || tile.isScreenSharing),
  );

  const initials = getParticipantInitials(tile.displayName);
  const displayLabel = isPresentation
    ? `${tile.displayName}'s Screen`
    : tile.isLocal
      ? `${tile.displayName} (You)`
      : tile.displayName;

  const sizeClassName =
    variant === "strip"
      ? "aspect-video min-h-[120px] sm:min-h-[140px]"
      : isPresentation
        ? "aspect-video h-full max-h-[60vh] lg:max-h-full"
        : "aspect-video";

  return (
    <article
      aria-label={displayLabel}
      className={`relative flex w-full items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-room-border)] bg-[var(--color-room-surface)] text-white shadow-sm ${sizeClassName}`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={tile.isLocal || isPresentation}
        className={`h-full w-full ${
          isPresentation ? "bg-black object-contain" : "object-cover"
        } ${
          tile.isLocal && !tile.isScreenSharing && !isPresentation
            ? "-scale-x-100"
            : ""
        } ${hasLiveVideo ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />

      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--color-room-surface)] px-4 pb-8 text-center sm:pb-0">
          <div
            className={`flex items-center justify-center rounded-full bg-[var(--color-room-elevated)] font-semibold text-white ring-2 ring-[var(--color-room-border)] ${
              variant === "strip"
                ? "h-12 w-12 text-sm"
                : "h-16 w-16 text-lg sm:h-20 sm:w-20 sm:text-xl"
            }`}
          >
            {initials}
          </div>
          <p className="text-xs text-slate-300">
            {isPresentation ? "Screen stream connecting..." : "Camera off"}
          </p>
        </div>
      )}

      <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
        {tile.isHost && !isPresentation && (
          <span className="inline-flex items-center gap-1 rounded-full bg-zoom-blue px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-xs">
            <Shield className="h-3 w-3" aria-hidden="true" />
            Host
          </span>
        )}
        {(tile.isScreenSharing || isPresentation) && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-xs">
            <Monitor className="h-3 w-3" aria-hidden="true" />
            {isPresentation ? "Presenting" : "Sharing"}
          </span>
        )}
      </div>

      <div className="absolute bottom-2.5 left-2.5 flex max-w-[85%] items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-xs text-white backdrop-blur-xs">
        {!isPresentation &&
          (tile.isAudioEnabled ? (
            <Mic
              className="h-3.5 w-3.5 shrink-0 text-emerald-400"
              aria-label="Microphone on"
            />
          ) : (
            <MicOff
              className="h-3.5 w-3.5 shrink-0 text-rose-400"
              aria-label="Microphone muted"
            />
          ))}
        <span className="truncate font-medium">{displayLabel}</span>
      </div>
    </article>
  );
}
