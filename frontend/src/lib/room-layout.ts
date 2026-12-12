import type { RemotePeerState } from "./webrtc-manager.ts";
import type { PeerPublicInfo } from "./signaling-protocol.ts";

export type GridLayoutMode =
  | "single"
  | "pair"
  | "quad"
  | "multi"
  | "screen-share";

export interface VideoGridLayoutConfig {
  mode: GridLayoutMode;
  gridClassName: string;
  tileWrapperClassName: string;
}

export interface RoomParticipantTile {
  key: string;
  participantId: number;
  displayName: string;
  isLocal: boolean;
  isHost: boolean;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  connectionState: RTCPeerConnectionState | "connected" | "connecting";
  stream: MediaStream | null;
}

export function getParticipantInitials(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) {
    return "?";
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0] ?? ""}${words[words.length - 1][0] ?? ""}`.toUpperCase();
}

export function formatElapsedDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return "00:00";
  }
  const safeSeconds = Math.floor(totalSeconds);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function computeElapsedSeconds(
  startedAtIso: string | null | undefined,
  fallbackStartMs: number,
  nowMs = Date.now(),
): number {
  let anchorMs = fallbackStartMs;
  if (startedAtIso) {
    const parsed = Date.parse(startedAtIso);
    if (Number.isFinite(parsed)) {
      anchorMs = parsed;
    }
  }
  return Math.max(0, Math.floor((nowMs - anchorMs) / 1000));
}

export function getVideoGridConfig(
  participantCount: number,
  hasScreenShare: boolean,
): VideoGridLayoutConfig {
  if (hasScreenShare) {
    return {
      mode: "screen-share",
      gridClassName:
        "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1",
      tileWrapperClassName: "w-full",
    };
  }

  if (participantCount <= 1) {
    return {
      mode: "single",
      gridClassName: "mx-auto grid w-full max-w-4xl grid-cols-1 gap-4",
      tileWrapperClassName: "w-full",
    };
  }

  if (participantCount === 2) {
    return {
      mode: "pair",
      gridClassName:
        "mx-auto grid w-full max-w-6xl grid-cols-1 gap-4 md:grid-cols-2",
      tileWrapperClassName: "w-full",
    };
  }

  if (participantCount <= 4) {
    return {
      mode: "quad",
      gridClassName:
        "mx-auto grid w-full max-w-5xl grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4",
      tileWrapperClassName: "w-full",
    };
  }

  return {
    mode: "multi",
    gridClassName:
      "mx-auto grid w-full max-w-7xl grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
    tileWrapperClassName: "w-full",
  };
}

export function buildRoomTiles(options: {
  selfPeer: PeerPublicInfo | null;
  fallbackDisplayName: string;
  fallbackIsHost: boolean;
  localStream: MediaStream | null;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  peers: RemotePeerState[];
  remoteStreams: Map<number, MediaStream>;
}): {
  tiles: RoomParticipantTile[];
  screenShareTile: RoomParticipantTile | null;
} {
  const localParticipantId = options.selfPeer?.participant_id ?? 0;
  const localTile: RoomParticipantTile = {
    key: `local-${localParticipantId}`,
    participantId: localParticipantId,
    displayName: options.selfPeer?.display_name ?? options.fallbackDisplayName,
    isLocal: true,
    isHost: options.selfPeer?.is_host ?? options.fallbackIsHost,
    isAudioEnabled: options.isAudioEnabled,
    isVideoEnabled: options.isVideoEnabled,
    isScreenSharing: options.isScreenSharing,
    connectionState: "connected",
    stream: options.localStream,
  };

  const remoteTiles: RoomParticipantTile[] = options.peers.map((peer) => ({
    key: `peer-${peer.participant_id}`,
    participantId: peer.participant_id,
    displayName: peer.display_name,
    isLocal: false,
    isHost: peer.is_host,
    isAudioEnabled: peer.audio_enabled,
    isVideoEnabled: peer.video_enabled,
    isScreenSharing: peer.screen_sharing,
    connectionState: peer.iceConnectionState,
    stream: options.remoteStreams.get(peer.participant_id) ?? null,
  }));

  const allTiles = [localTile, ...remoteTiles];
  const screenShareTile =
    allTiles.find((tile) => tile.isScreenSharing && tile.stream !== null) ??
    allTiles.find((tile) => tile.isScreenSharing) ??
    null;

  return { tiles: allTiles, screenShareTile };
}
