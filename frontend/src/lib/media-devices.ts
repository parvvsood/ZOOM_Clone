export type MediaMode =
  | "idle"
  | "audio-video"
  | "audio-only"
  | "listen-only";

export interface MediaAcquireResult {
  stream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  mode: MediaMode;
  notice: string | null;
  error: string | null;
}

export interface MediaDevicesLike {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped tracks
    }
  }
}

export function classifyMediaError(error: unknown): string {
  if (error instanceof DOMException || error instanceof Error) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return "Camera or microphone permission was denied.";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "No compatible camera or microphone device was found.";
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError") {
      return "Your camera or microphone is currently in use by another application.";
    }
  }
  return "Unable to access your camera or microphone.";
}

export async function acquireMediaWithFallback(
  options: { wantAudio: boolean; wantVideo: boolean },
  mediaDevices?: MediaDevicesLike | null,
): Promise<MediaAcquireResult> {
  const { wantAudio, wantVideo } = options;

  if (!wantAudio && !wantVideo) {
    return {
      stream: null,
      audioEnabled: false,
      videoEnabled: false,
      mode: "listen-only",
      notice: "Listen-only mode: microphone and camera are turned off.",
      error: null,
    };
  }

  const provider =
    mediaDevices !== undefined
      ? mediaDevices
      : typeof navigator !== "undefined" && navigator.mediaDevices
        ? navigator.mediaDevices
        : null;

  if (!provider || typeof provider.getUserMedia !== "function") {
    return {
      stream: null,
      audioEnabled: false,
      videoEnabled: false,
      mode: "listen-only",
      notice:
        "Media preview is unavailable in this browser context. Continuing in listen-only mode.",
      error: "Browser media device APIs are unavailable.",
    };
  }

  try {
    const stream = await provider.getUserMedia({
      audio: wantAudio,
      video: wantVideo,
    });
    const hasAudio = wantAudio && stream.getAudioTracks().length > 0;
    const hasVideo = wantVideo && stream.getVideoTracks().length > 0;

    return {
      stream,
      audioEnabled: hasAudio,
      videoEnabled: hasVideo,
      mode: hasAudio && hasVideo ? "audio-video" : hasAudio ? "audio-only" : "listen-only",
      notice: null,
      error: null,
    };
  } catch (primaryError) {
    const primaryReason = classifyMediaError(primaryError);

    if (wantAudio && wantVideo) {
      try {
        const audioStream = await provider.getUserMedia({
          audio: true,
          video: false,
        });
        const hasAudio = audioStream.getAudioTracks().length > 0;
        return {
          stream: audioStream,
          audioEnabled: hasAudio,
          videoEnabled: false,
          mode: hasAudio ? "audio-only" : "listen-only",
          notice: `${primaryReason} Switched to audio-only fallback.`,
          error: primaryReason,
        };
      } catch (audioError) {
        const audioReason = classifyMediaError(audioError);
        return {
          stream: null,
          audioEnabled: false,
          videoEnabled: false,
          mode: "listen-only",
          notice: `${audioReason} You can still join in listen-only mode.`,
          error: audioReason,
        };
      }
    }

    return {
      stream: null,
      audioEnabled: false,
      videoEnabled: false,
      mode: "listen-only",
      notice: `${primaryReason} You can still join in listen-only mode.`,
      error: primaryReason,
    };
  }
}
