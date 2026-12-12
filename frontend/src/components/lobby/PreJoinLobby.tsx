"use client";

import type { FormEvent } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Clock,
  Mic,
  MicOff,
  RefreshCw,
  ShieldCheck,
  User,
  Video,
  VideoOff,
} from "lucide-react";

import { useMediaDevices } from "@/hooks/useMediaDevices";
import { ApiError, getMeeting } from "@/lib/api";
import {
  formatDurationMinutes,
  formatMeetingDate,
  formatMeetingTime,
} from "@/lib/format-meeting";
import { getSessionHostToken } from "@/lib/host-token-storage";
import { submitPreJoinAction } from "@/lib/meeting-actions";
import {
  normalizeMeetingCode,
  validateDisplayName,
} from "@/lib/meeting-utils";
import { getPreJoinState, savePreJoinState } from "@/lib/prejoin-storage";
import { type MeetingSummary, mapMeetingRecordToSummary } from "@/types/meeting";

interface PreJoinLobbyProps {
  rawCode: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "GH";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PreJoinLobby({ rawCode }: PreJoinLobbyProps) {
  const router = useRouter();
  const normalizedCode = normalizeMeetingCode(rawCode);
  const displayNameInputId = useId();
  const displayNameErrorId = useId();

  const [initialPrefs] = useState(() => getPreJoinState(normalizedCode));
  const [isHostSession] = useState(() =>
    Boolean(getSessionHostToken(normalizedCode)),
  );

  const [meeting, setMeeting] = useState<MeetingSummary | null>(null);
  const [isLoadingMeeting, setIsLoadingMeeting] = useState(true);
  const [loadStatus, setLoadStatus] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(
    initialPrefs?.displayName ?? "",
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const joinLockRef = useRef(false);
  const isMountedRef = useRef(true);
  const videoRef = useRef<HTMLVideoElement>(null);

  const {
    stream,
    audioEnabled,
    videoEnabled,
    mode,
    isRequesting,
    notice: mediaNotice,
    error: mediaError,
    requestPreview,
    toggleAudio,
    toggleVideo,
    stopAllTracks,
  } = useMediaDevices({
    initialAudioEnabled: !(initialPrefs?.muteMic ?? false),
    initialVideoEnabled: !(initialPrefs?.turnOffCamera ?? false),
  });

  const loadMetadata = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const detail = await getMeeting(normalizedCode, signal);
        if (!isMountedRef.current || signal?.aborted) {
          return;
        }
        setMeeting(mapMeetingRecordToSummary(detail));
        setLoadError(null);
        setLoadStatus(200);
      } catch (error) {
        if (
          (error instanceof DOMException && error.name === "AbortError") ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        if (!isMountedRef.current) {
          return;
        }
        if (error instanceof ApiError) {
          setLoadStatus(error.status);
          setLoadError(error.message);
        } else {
          setLoadStatus(0);
          setLoadError("Unable to load meeting information.");
        }
      } finally {
        if (isMountedRef.current && !signal?.aborted) {
          setIsLoadingMeeting(false);
        }
      }
    },
    [normalizedCode],
  );

  useEffect(() => {
    isMountedRef.current = true;
    const controller = new AbortController();

    getMeeting(normalizedCode, controller.signal)
      .then((detail) => {
        if (!isMountedRef.current || controller.signal.aborted) {
          return;
        }
        setMeeting(mapMeetingRecordToSummary(detail));
        setLoadError(null);
        setLoadStatus(200);
      })
      .catch((error: unknown) => {
        if (
          (error instanceof DOMException && error.name === "AbortError") ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        if (!isMountedRef.current) {
          return;
        }
        if (error instanceof ApiError) {
          setLoadStatus(error.status);
          setLoadError(error.message);
        } else {
          setLoadStatus(0);
          setLoadError("Unable to load meeting information.");
        }
      })
      .finally(() => {
        if (isMountedRef.current && !controller.signal.aborted) {
          setIsLoadingMeeting(false);
        }
      });

    return () => {
      isMountedRef.current = false;
      controller.abort();
    };
  }, [normalizedCode]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream && videoEnabled ? stream : null;
    }
  }, [stream, videoEnabled]);

  const handleRetryMetadata = () => {
    setIsLoadingMeeting(true);
    setLoadError(null);
    void loadMetadata();
  };

  const handleJoinSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (joinLockRef.current || !meeting) {
      return;
    }

    const nameCheck = validateDisplayName(displayName);
    if (!nameCheck.ok) {
      setNameError(nameCheck.error);
      return;
    }

    joinLockRef.current = true;
    setNameError(null);
    setJoinError(null);
    setIsJoining(true);

    try {
      const result = await submitPreJoinAction(
        meeting.meetingCode,
        nameCheck.value,
      );
      if (!result.ok) {
        setJoinError(result.message);
        if (result.status === 400) {
          void loadMetadata();
        }
        return;
      }

      savePreJoinState(result.data.meeting_code, {
        displayName: result.data.display_name,
        muteMic: !audioEnabled,
        turnOffCamera: !videoEnabled,
        participantId: result.data.participant_id,
        role: result.data.role,
      });

      stopAllTracks();
      router.push(`/room/${result.data.meeting_code}`);
    } finally {
      joinLockRef.current = false;
      if (isMountedRef.current) {
        setIsJoining(false);
      }
    }
  };

  const modeBadgeLabel =
    mode === "audio-video"
      ? "Camera & Mic Active"
      : mode === "audio-only"
        ? "Audio-Only Mode"
        : mode === "listen-only"
          ? "Listen-Only Mode"
          : "Preview Not Started";

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-canvas text-ink">
      <header className="border-b border-border-subtle bg-surface px-4 py-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
          <Link
            href="/"
            onClick={() => stopAllTracks()}
            className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3 py-2 text-xs font-semibold text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-zoom-blue text-white">
              <Video className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold text-ink">
              Pre-Join Lobby
            </span>
            <span className="hidden rounded-full bg-zoom-blue-soft px-2.5 py-1 font-mono text-xs font-semibold text-zoom-blue sm:inline-block">
              {normalizedCode}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        {isLoadingMeeting ? (
          <div
            role="status"
            aria-busy="true"
            aria-label="Loading meeting lobby"
            className="grid grid-cols-1 gap-6 lg:grid-cols-12"
          >
            <div className="h-80 animate-pulse rounded-2xl border border-border-subtle bg-surface lg:col-span-7" />
            <div className="h-80 animate-pulse rounded-2xl border border-border-subtle bg-surface lg:col-span-5" />
          </div>
        ) : loadError || !meeting ? (
          <section
            role="alert"
            className="mx-auto max-w-lg rounded-2xl border border-border-subtle bg-surface p-8 text-center shadow-xs"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-status-danger">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 text-xl font-semibold text-ink">
              {loadStatus === 404
                ? "Meeting Not Found"
                : "Unable to Load Meeting"}
            </h1>
            <p className="mt-2 text-sm text-ink-secondary">
              {loadError ??
                `No meeting was found for code ${normalizedCode}. Verify the meeting ID and try again.`}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {loadStatus !== 404 && (
                <button
                  type="button"
                  onClick={handleRetryMetadata}
                  className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-ink-secondary hover:bg-muted-surface hover:text-ink"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
              <Link
                href="/"
                className="inline-flex items-center gap-2 rounded-xl bg-zoom-blue px-4 py-2.5 text-sm font-semibold text-white hover:bg-zoom-blue-hover"
              >
                <span>Return to Dashboard</span>
              </Link>
            </div>
          </section>
        ) : meeting.status === "ended" ? (
          <section
            role="status"
            className="mx-auto max-w-lg rounded-2xl border border-border-subtle bg-surface p-8 text-center shadow-xs"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-muted-surface text-ink-secondary">
              <Clock className="h-6 w-6" aria-hidden="true" />
            </div>
            <span className="mt-4 inline-flex rounded-full bg-muted-surface px-3 py-1 text-xs font-semibold text-ink-secondary">
              Ended · {meeting.meetingCode}
            </span>
            <h1 className="mt-3 text-xl font-semibold text-ink">
              {meeting.title}
            </h1>
            <p className="mt-2 text-sm text-ink-secondary">
              This meeting has already ended and can no longer be joined.
            </p>
            <div className="mt-6 flex justify-center">
              <Link
                href="/"
                className="inline-flex items-center gap-2 rounded-xl bg-zoom-blue px-5 py-2.5 text-sm font-semibold text-white hover:bg-zoom-blue-hover"
              >
                <span>Back to Dashboard</span>
              </Link>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Local Camera & Mic Preview */}
            <section
              aria-label="Camera and microphone preview"
              className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs sm:p-6 lg:col-span-7"
            >
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-ink">
                  Audio &amp; Video Preview
                </h2>
                <span className="rounded-full bg-muted-surface px-2.5 py-1 text-xs font-medium text-ink-secondary">
                  {modeBadgeLabel}
                </span>
              </div>

              <div className="relative flex min-h-[220px] sm:min-h-0 aspect-video w-full items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-room-border)] bg-[var(--color-room-bg)] text-white">
                {stream && videoEnabled ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-full w-full -scale-x-100 object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2.5 px-4 pb-10 text-center sm:gap-3 sm:pb-0">
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--color-room-surface)] text-xl font-semibold text-white ring-2 ring-[var(--color-room-border)] sm:h-20 sm:w-20 sm:text-2xl">
                      {getInitials(displayName)}
                    </div>
                    <p className="max-w-xs text-xs text-slate-300">
                      {mode === "idle"
                        ? "Camera and mic permissions are only requested when you enable preview."
                        : "Camera is off"}
                    </p>
                  </div>
                )}

                <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1 text-xs text-white backdrop-blur-xs">
                  {audioEnabled && stream ? (
                    <Mic className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                  )}
                  <span>
                    {displayName.trim() || "Preview"}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRequesting}
                    aria-pressed={audioEnabled}
                    onClick={() => void toggleAudio()}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue ${
                      audioEnabled
                        ? "border-border-subtle bg-surface text-ink hover:bg-muted-surface"
                        : "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"
                    }`}
                  >
                    {audioEnabled ? (
                      <Mic className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <MicOff className="h-4 w-4 text-rose-600" aria-hidden="true" />
                    )}
                    <span>{audioEnabled ? "Mic On" : "Mic Muted"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isRequesting}
                    aria-pressed={videoEnabled}
                    onClick={() => void toggleVideo()}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue ${
                      videoEnabled
                        ? "border-border-subtle bg-surface text-ink hover:bg-muted-surface"
                        : "border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100"
                    }`}
                  >
                    {videoEnabled ? (
                      <Video className="h-4 w-4 text-zoom-blue" aria-hidden="true" />
                    ) : (
                      <VideoOff className="h-4 w-4 text-rose-600" aria-hidden="true" />
                    )}
                    <span>{videoEnabled ? "Camera On" : "Camera Off"}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isRequesting}
                  onClick={() =>
                    void requestPreview(
                      audioEnabled || !videoEnabled ? audioEnabled : true,
                      videoEnabled,
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-zoom-blue-soft px-3.5 py-2 text-xs font-semibold text-zoom-blue transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isRequesting
                      ? "Checking Devices..."
                      : stream
                        ? "Refresh Preview"
                        : "Enable Camera & Mic Preview"}
                  </span>
                </button>
              </div>

              {(mediaNotice || mediaError) && (
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
                >
                  {mediaNotice ?? mediaError}
                </p>
              )}
            </section>

            {/* Meeting Metadata & Join Form */}
            <section
              aria-labelledby="prejoin-meeting-title"
              className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs sm:p-6 lg:col-span-5"
            >
              <div className="space-y-3 border-b border-border-subtle pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  {meeting.status === "active" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-status-success"
                      />
                      Live Now
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-zoom-blue-soft px-2.5 py-0.5 text-[11px] font-semibold text-zoom-blue">
                      Scheduled
                    </span>
                  )}

                  <span className="font-mono text-xs font-medium text-ink-muted">
                    ID: {meeting.meetingCode}
                  </span>
                </div>

                <h1
                  id="prejoin-meeting-title"
                  className="text-xl font-semibold tracking-tight text-ink"
                >
                  {meeting.title}
                </h1>

                {meeting.description && (
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    {meeting.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                    <span>Host: {meeting.hostName}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                    <time dateTime={meeting.scheduledAt} suppressHydrationWarning>
                      {formatMeetingDate(meeting.scheduledAt)} at{" "}
                      {formatMeetingTime(meeting.scheduledAt)}
                    </time>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                    <span>{formatDurationMinutes(meeting.durationMinutes)}</span>
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-lg bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink-secondary ring-1 ring-border-subtle">
                  <ShieldCheck
                    className={`h-3.5 w-3.5 ${isHostSession ? "text-zoom-blue" : "text-ink-muted"}`}
                    aria-hidden="true"
                  />
                  <span>
                    {isHostSession
                      ? "Joining as Host (session verified)"
                      : "Joining as Guest"}
                  </span>
                </div>
              </div>

              <form
                onSubmit={(e) => void handleJoinSubmit(e)}
                noValidate
                className="mt-5 space-y-4"
              >
                {joinError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
                  >
                    {joinError}
                  </p>
                )}

                <div>
                  <label
                    htmlFor={displayNameInputId}
                    className="block text-sm font-medium text-ink"
                  >
                    Your Display Name{" "}
                    <span className="text-status-danger">*</span>
                  </label>
                  <input
                    id={displayNameInputId}
                    name="displayName"
                    type="text"
                    maxLength={50}
                    value={displayName}
                    disabled={isJoining}
                    onChange={(event) => {
                      setDisplayName(event.target.value);
                      if (nameError) {
                        setNameError(null);
                      }
                      if (joinError) {
                        setJoinError(null);
                      }
                    }}
                    placeholder="Enter your name (2–50 characters)"
                    aria-required="true"
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? displayNameErrorId : undefined}
                    className={`mt-1.5 block w-full rounded-xl border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-0 disabled:opacity-60 ${
                      nameError
                        ? "border-status-danger focus-visible:outline-status-danger"
                        : "border-border-subtle focus-visible:outline-zoom-blue"
                    }`}
                  />
                  {nameError && (
                    <p
                      id={displayNameErrorId}
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-status-danger"
                    >
                      {nameError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isJoining}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zoom-blue px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-zoom-blue-hover disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  <span>{isJoining ? "Joining Room..." : "Join Meeting"}</span>
                </button>
              </form>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
