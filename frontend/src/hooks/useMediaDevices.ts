import { useCallback, useEffect, useRef, useState } from "react";

import {
  type MediaMode,
  acquireMediaWithFallback,
  stopMediaStream,
} from "@/lib/media-devices";

export interface UseMediaDevicesOptions {
  initialAudioEnabled?: boolean;
  initialVideoEnabled?: boolean;
}

export function useMediaDevices({
  initialAudioEnabled = true,
  initialVideoEnabled = true,
}: UseMediaDevicesOptions = {}) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(initialAudioEnabled);
  const [videoEnabled, setVideoEnabled] = useState(initialVideoEnabled);
  const [mode, setMode] = useState<MediaMode>("idle");
  const [isRequesting, setIsRequesting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const isMountedRef = useRef(true);

  const stopAllTracks = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (isMountedRef.current) {
      setStream(null);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  const requestPreview = useCallback(
    async (wantAudio = audioEnabled, wantVideo = videoEnabled) => {
      setIsRequesting(true);
      setError(null);
      setNotice(null);

      stopMediaStream(streamRef.current);
      streamRef.current = null;

      const result = await acquireMediaWithFallback({ wantAudio, wantVideo });

      if (!isMountedRef.current) {
        stopMediaStream(result.stream);
        return result;
      }

      streamRef.current = result.stream;
      setStream(result.stream);
      setAudioEnabled(result.audioEnabled);
      setVideoEnabled(result.videoEnabled);
      setMode(result.mode);
      setNotice(result.notice);
      setError(result.error);
      setIsRequesting(false);
      return result;
    },
    [audioEnabled, videoEnabled],
  );

  const toggleAudio = useCallback(async () => {
    const nextAudio = !audioEnabled;
    if (!streamRef.current) {
      if (nextAudio) {
        await requestPreview(true, videoEnabled);
      } else {
        setAudioEnabled(false);
      }
      return;
    }

    const audioTracks = streamRef.current.getAudioTracks();
    if (audioTracks.length > 0) {
      for (const track of audioTracks) {
        track.enabled = nextAudio;
      }
      setAudioEnabled(nextAudio);
      setMode(
        nextAudio && videoEnabled
          ? "audio-video"
          : nextAudio
            ? "audio-only"
            : videoEnabled
              ? "audio-video"
              : "listen-only",
      );
      return;
    }

    if (nextAudio) {
      await requestPreview(true, videoEnabled);
    } else {
      setAudioEnabled(false);
    }
  }, [audioEnabled, videoEnabled, requestPreview]);

  const toggleVideo = useCallback(async () => {
    const nextVideo = !videoEnabled;
    if (!streamRef.current) {
      if (nextVideo) {
        await requestPreview(audioEnabled, true);
      } else {
        setVideoEnabled(false);
      }
      return;
    }

    const videoTracks = streamRef.current.getVideoTracks();
    if (!nextVideo) {
      for (const track of videoTracks) {
        track.stop();
        streamRef.current.removeTrack(track);
      }
      setVideoEnabled(false);
      if (streamRef.current.getAudioTracks().length === 0) {
        streamRef.current = null;
        setStream(null);
      }
      setMode(audioEnabled ? "audio-only" : "listen-only");
      return;
    }

    await requestPreview(audioEnabled, true);
  }, [audioEnabled, videoEnabled, requestPreview]);

  return {
    stream,
    audioEnabled,
    videoEnabled,
    mode,
    isRequesting,
    notice,
    error,
    requestPreview,
    toggleAudio,
    toggleVideo,
    stopAllTracks,
  };
}
