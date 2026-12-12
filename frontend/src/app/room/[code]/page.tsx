"use client";

import { Suspense, useSyncExternalStore } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ShieldCheck, Video } from "lucide-react";

import { normalizeMeetingCode } from "@/lib/meeting-utils";
import { getPreJoinState } from "@/lib/prejoin-storage";

const noopSubscribe = () => () => {};

function RoomPlaceholderBody() {
  const params = useParams<{ code: string }>();
  const meetingCode = normalizeMeetingCode(
    decodeURIComponent(params?.code ?? ""),
  );

  const sessionSummary = useSyncExternalStore(
    noopSubscribe,
    () => {
      const state = getPreJoinState(meetingCode);
      if (!state) {
        return null;
      }
      return `${state.displayName}|${state.role ?? "participant"}|${state.participantId ?? ""}`;
    },
    () => null,
  );

  const [displayName, role] = sessionSummary
    ? sessionSummary.split("|")
    : ["", "participant"];

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-[var(--color-room-bg)] px-4 py-12 text-white">
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-room-border)] bg-[var(--color-room-surface)] p-6 text-center shadow-xl sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zoom-blue text-white">
          <Video className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="mt-4 font-mono text-xs font-semibold text-blue-300">
          ROOM {meetingCode}
        </p>
        <h1 className="mt-2 text-xl font-semibold tracking-tight">
          Entered Meeting Room
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          {displayName
            ? `Joined as ${displayName} (${role}). Real-time WebRTC video, audio, and host controls will be added in Milestone 5.`
            : "Real-time WebRTC video, audio, and host controls will be added in Milestone 5."}
        </p>

        {displayName && (
          <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--color-room-elevated)] px-3 py-1 text-xs font-medium text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Role: {role}</span>
          </div>
        )}

        <div className="mt-6">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl bg-zoom-blue px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zoom-blue-hover"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Return to Dashboard</span>
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function RoomPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--color-room-bg)] text-sm text-slate-300">
          Entering meeting room...
        </div>
      }
    >
      <RoomPlaceholderBody />
    </Suspense>
  );
}
