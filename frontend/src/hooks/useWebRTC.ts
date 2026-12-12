"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { normalizeMeetingCode } from "@/lib/meeting-utils";
import {
  type WebRTCStateSnapshot,
  WebRTCRoomEngine,
} from "@/lib/webrtc-manager";

const EMPTY_REMOTE_STREAMS = new Map<number, MediaStream>();

const INITIAL_WEBRTC_SNAPSHOT: WebRTCStateSnapshot = {
  localStream: null,
  remoteStreams: EMPTY_REMOTE_STREAMS,
  peers: [],
  selfPeer: null,
  connectionState: "idle",
  isAudioEnabled: false,
  isVideoEnabled: false,
  isScreenSharing: false,
  error: null,
  notice: null,
};

export interface UseWebRTCReturn extends WebRTCStateSnapshot {
  toggleAudio: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  leaveRoom: () => void;
  endMeetingForAll: () => Promise<{ ok: boolean; message?: string }>;
  reconnect: () => void;
}

export function useWebRTC(meetingCode: string): UseWebRTCReturn {
  const normalizedCode = normalizeMeetingCode(meetingCode);
  const [snapshot, setSnapshot] = useState<WebRTCStateSnapshot>(
    INITIAL_WEBRTC_SNAPSHOT,
  );
  const [reconnectSeq, setReconnectSeq] = useState(0);
  const engineRef = useRef<WebRTCRoomEngine | null>(null);

  useEffect(() => {
    if (!normalizedCode) {
      return;
    }

    let cancelled = false;
    const isReconnecting = reconnectSeq > 0;
    const engine = new WebRTCRoomEngine({
      meetingCode: normalizedCode,
      onStateChange: (nextSnapshot) => {
        queueMicrotask(() => {
          if (!cancelled && engineRef.current === engine) {
            setSnapshot(
              isReconnecting && nextSnapshot.connectionState === "connecting"
                ? { ...nextSnapshot, connectionState: "reconnecting" }
                : nextSnapshot,
            );
          }
        });
      },
    });
    engineRef.current = engine;

    const handlePageHide = () => {
      engine.dispose();
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);

    engine.start();

    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
      engine.dispose();
    };
  }, [normalizedCode, reconnectSeq]);

  const toggleAudio = useCallback(async () => {
    await engineRef.current?.toggleAudio();
  }, []);

  const toggleVideo = useCallback(async () => {
    await engineRef.current?.toggleVideo();
  }, []);

  const startScreenShare = useCallback(async () => {
    await engineRef.current?.startScreenShare();
  }, []);

  const stopScreenShare = useCallback(async () => {
    await engineRef.current?.stopScreenShare();
  }, []);

  const leaveRoom = useCallback(() => {
    engineRef.current?.leaveRoom();
  }, []);

  const endMeetingForAll = useCallback(async () => {
    if (!engineRef.current) {
      return { ok: false, message: "No active meeting engine." };
    }
    return engineRef.current.endMeetingForAll();
  }, []);

  const reconnect = useCallback(() => {
    setReconnectSeq((prev) => prev + 1);
  }, []);

  return {
    ...snapshot,
    toggleAudio,
    toggleVideo,
    startScreenShare,
    stopScreenShare,
    leaveRoom,
    endMeetingForAll,
    reconnect,
  };
}
