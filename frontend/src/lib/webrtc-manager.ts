import { ApiError, endMeeting } from "./api.ts";
import {
  clearSessionHostToken,
  getSessionHostToken,
} from "./host-token-storage.ts";
import {
  type MediaDevicesLike,
  acquireMediaWithFallback,
  stopMediaStream,
} from "./media-devices.ts";
import { normalizeMeetingCode } from "./meeting-utils.ts";
import {
  clearSessionParticipantToken,
  getSessionParticipantToken,
} from "./participant-token-storage.ts";
import { getPreJoinState } from "./prejoin-storage.ts";
import {
  type AuthenticateOutboundMessage,
  type InboundServerMessage,
  type OutboundClientMessage,
  type PeerPublicInfo,
  parseInboundServerMessage,
  shouldInitiateOffer,
} from "./signaling-protocol.ts";
import { buildRoomWebSocketUrl, parseIceServers } from "./webrtc-config.ts";

export type RTCConnectionState =
  | "idle"
  | "connecting"
  | "reconnecting"
  | "connected"
  | "disconnected"
  | "error";

export interface RemotePeerState extends PeerPublicInfo {
  iceConnectionState: RTCPeerConnectionState;
}

export interface HostControlResult {
  ok: boolean;
  message?: string;
  affectedPeerIds?: number[];
}

export interface WebRTCStateSnapshot {
  localStream: MediaStream | null;
  remoteStreams: Map<number, MediaStream>;
  peers: RemotePeerState[];
  selfPeer: PeerPublicInfo | null;
  connectionState: RTCConnectionState;
  isAudioEnabled: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  error: string | null;
  notice: string | null;
  terminatedReason: "kicked" | "meeting_ended" | null;
  terminatedMessage: string | null;
}

interface PendingHostCommand {
  action: "mute_peer" | "mute_all" | "kick_peer";
  targetPeerId?: number;
  resolve: (result: HostControlResult) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface RoomJoinCredentials {
  participantId: number;
  displayName: string;
  role: "host" | "participant";
  participantToken: string | null;
  hostToken: string | null;
  muteMic: boolean;
  turnOffCamera: boolean;
}

export interface FullMediaDevicesLike extends MediaDevicesLike {
  getDisplayMedia?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStream>;
}

export interface WebSocketLike {
  readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;
export type PeerConnectionFactory = (
  config: RTCConfiguration,
) => RTCPeerConnection;
export type MediaStreamFactory = (tracks?: MediaStreamTrack[]) => MediaStream;

export interface WebRTCEngineDeps {
  createWebSocket?: WebSocketFactory;
  createPeerConnection?: PeerConnectionFactory;
  createMediaStream?: MediaStreamFactory;
  mediaDevices?: FullMediaDevicesLike | null;
  wsBaseUrl?: string;
  apiBaseUrl?: string;
}

const WS_READY_OPEN = 1;

function defaultCreateMediaStream(tracks: MediaStreamTrack[] = []): MediaStream {
  return new MediaStream(tracks);
}

function defaultCreatePeerConnection(
  config: RTCConfiguration,
): RTCPeerConnection {
  return new RTCPeerConnection(config);
}

function defaultCreateWebSocket(url: string): WebSocketLike {
  return new WebSocket(url) as unknown as WebSocketLike;
}

export function loadCredentialsFromSession(
  meetingCode: string,
): RoomJoinCredentials | null {
  const normalizedCode = normalizeMeetingCode(meetingCode);
  const preJoin = getPreJoinState(normalizedCode);
  if (!preJoin || typeof preJoin.participantId !== "number" || preJoin.participantId <= 0) {
    return null;
  }

  return {
    participantId: preJoin.participantId,
    displayName: preJoin.displayName || "Guest",
    role: preJoin.role === "host" ? "host" : "participant",
    participantToken: getSessionParticipantToken(normalizedCode),
    hostToken: getSessionHostToken(normalizedCode),
    muteMic: preJoin.muteMic,
    turnOffCamera: preJoin.turnOffCamera,
  };
}

export class WebRTCRoomEngine {
  readonly meetingCode: string;
  private readonly iceServers: RTCIceServer[];
  private readonly onStateChange: (snapshot: WebRTCStateSnapshot) => void;
  private readonly deps: WebRTCEngineDeps;
  private readonly explicitCredentials?: RoomJoinCredentials | null;

  private ws: WebSocketLike | null = null;
  private peerConnections = new Map<number, RTCPeerConnection>();
  private videoSenders = new Map<number, RTCRtpSender>();
  private remoteStreams = new Map<number, MediaStream>();
  private peersInfo = new Map<number, RemotePeerState>();
  private pendingIceCandidates = new Map<number, RTCIceCandidateInit[]>();

  private audioTrack: MediaStreamTrack | null = null;
  private cameraVideoTrack: MediaStreamTrack | null = null;
  private displayStream: MediaStream | null = null;
  private localStream: MediaStream | null = null;
  private screenEndedCleanup: (() => void) | null = null;

  private selfPeer: PeerPublicInfo | null = null;
  private authenticated = false;
  private connectionState: RTCConnectionState = "idle";
  private isAudioEnabled = false;
  private isVideoEnabled = false;
  private isScreenSharing = false;
  private error: string | null = null;
  private notice: string | null = null;
  private terminatedReason: "kicked" | "meeting_ended" | null = null;
  private terminatedMessage: string | null = null;

  private disposed = false;
  private intentionalClose = false;
  private started = false;
  private screenSharePending = false;
  private mediaActionPending = false;
  private pendingHostCommands: PendingHostCommand[] = [];

  constructor(options: {
    meetingCode: string;
    credentials?: RoomJoinCredentials | null;
    iceServers?: RTCIceServer[];
    onStateChange: (snapshot: WebRTCStateSnapshot) => void;
    deps?: WebRTCEngineDeps;
  }) {
    this.meetingCode = normalizeMeetingCode(options.meetingCode);
    this.explicitCredentials = options.credentials;
    this.iceServers = options.iceServers ?? parseIceServers();
    this.onStateChange = options.onStateChange;
    this.deps = options.deps ?? {};
  }

  getSnapshot(): WebRTCStateSnapshot {
    return {
      localStream: this.localStream,
      remoteStreams: new Map(this.remoteStreams),
      peers: Array.from(this.peersInfo.values()),
      selfPeer: this.selfPeer ? { ...this.selfPeer } : null,
      connectionState: this.connectionState,
      isAudioEnabled: this.isAudioEnabled,
      isVideoEnabled: this.isVideoEnabled,
      isScreenSharing: this.isScreenSharing,
      error: this.error,
      notice: this.notice,
      terminatedReason: this.terminatedReason,
      terminatedMessage: this.terminatedMessage,
    };
  }

  private emit(): void {
    if (this.disposed) {
      return;
    }
    this.onStateChange(this.getSnapshot());
  }

  private createStream(tracks: MediaStreamTrack[] = []): MediaStream | null {
    const factory = this.deps.createMediaStream ?? defaultCreateMediaStream;
    if (typeof factory === "function") {
      try {
        return factory(tracks);
      } catch {
        return null;
      }
    }
    return null;
  }

  private rebuildLocalPreviewStream(): void {
    const tracks: MediaStreamTrack[] = [];
    if (this.audioTrack) {
      tracks.push(this.audioTrack);
    }
    const activeVideoTrack = this.getActiveOutgoingVideoTrack();
    if (activeVideoTrack) {
      tracks.push(activeVideoTrack);
    }

    this.localStream = tracks.length > 0 ? this.createStream(tracks) : null;
  }

  private getActiveOutgoingVideoTrack(): MediaStreamTrack | null {
    if (this.isScreenSharing && this.displayStream) {
      const screenTrack = this.displayStream.getVideoTracks()[0];
      if (screenTrack) {
        return screenTrack;
      }
    }
    return this.cameraVideoTrack;
  }

  private resolveCredentials(): RoomJoinCredentials | null {
    if (this.explicitCredentials !== undefined) {
      return this.explicitCredentials;
    }
    return loadCredentialsFromSession(this.meetingCode);
  }

  private getMediaDevicesProvider(): FullMediaDevicesLike | null {
    if (this.deps.mediaDevices !== undefined) {
      return this.deps.mediaDevices;
    }
    if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      return navigator.mediaDevices as FullMediaDevicesLike;
    }
    return null;
  }

  start(): void {
    if (this.started || this.disposed) {
      return;
    }
    this.started = true;
    this.intentionalClose = false;

    const creds = this.resolveCredentials();
    if (!creds) {
      this.connectionState = "error";
      this.error =
        "Missing participant session credentials. Please join via the pre-join lobby first.";
      this.emit();
      return;
    }

    if (creds.role === "host" && !creds.hostToken) {
      this.connectionState = "error";
      this.error =
        "Host authorization token is missing in this browser session.";
      this.emit();
      return;
    }

    if (creds.role === "participant" && !creds.participantToken) {
      this.connectionState = "error";
      this.error =
        "Missing participant connection token. Please re-join via the pre-join lobby.";
      this.emit();
      return;
    }

    this.connectionState = "connecting";
    this.error = null;
    this.notice = null;
    this.emit();

    // Defer async setup by a microtask so React Strict Mode synchronous
    // mount -> unmount -> remount cancels cleanly before acquiring devices or WS.
    void Promise.resolve().then(() => this.initializeSession(creds));
  }

  private async initializeSession(creds: RoomJoinCredentials): Promise<void> {
    if (this.disposed) {
      return;
    }

    const wantAudio = !creds.muteMic;
    const wantVideo = !creds.turnOffCamera;

    if (wantAudio || wantVideo) {
      const mediaRes = await acquireMediaWithFallback(
        { wantAudio, wantVideo },
        this.getMediaDevicesProvider(),
      );

      if (this.disposed) {
        stopMediaStream(mediaRes.stream);
        return;
      }

      if (mediaRes.stream) {
        this.audioTrack = mediaRes.stream.getAudioTracks()[0] ?? null;
        this.cameraVideoTrack = mediaRes.stream.getVideoTracks()[0] ?? null;
        if (this.audioTrack) {
          this.audioTrack.enabled = mediaRes.audioEnabled;
        }
        if (this.cameraVideoTrack) {
          this.cameraVideoTrack.enabled = mediaRes.videoEnabled;
        }
      }

      this.isAudioEnabled = mediaRes.audioEnabled;
      this.isVideoEnabled = mediaRes.videoEnabled;
      this.notice = mediaRes.notice;
      this.rebuildLocalPreviewStream();
      this.emit();
    }

    if (this.disposed) {
      this.stopAllLocalMedia();
      return;
    }

    this.openWebSocket(creds);
  }

  private openWebSocket(creds: RoomJoinCredentials): void {
    let wsUrl: string;
    try {
      wsUrl = buildRoomWebSocketUrl(this.meetingCode, {
        wsBaseUrl: this.deps.wsBaseUrl,
        apiBaseUrl: this.deps.apiBaseUrl,
      });
    } catch (err) {
      this.connectionState = "error";
      this.error =
        err instanceof Error ? err.message : "Invalid signaling server URL.";
      this.emit();
      return;
    }

    const factory = this.deps.createWebSocket ?? defaultCreateWebSocket;
    const socket = factory(wsUrl);
    this.ws = socket;

    socket.onopen = () => {
      if (this.disposed || this.ws !== socket) {
        return;
      }

      const authFrame: AuthenticateOutboundMessage = {
        type: "authenticate",
        participant_id: creds.participantId,
        audio_enabled: this.isAudioEnabled,
        video_enabled: this.isVideoEnabled,
        screen_sharing: this.isScreenSharing,
      };
      if (creds.participantToken) {
        authFrame.participant_token = creds.participantToken;
      }
      if (creds.role === "host" && creds.hostToken) {
        authFrame.host_token = creds.hostToken;
      }

      this.sendJson(authFrame);
    };

    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (this.disposed || this.ws !== socket) {
        return;
      }
      if (typeof event.data !== "string") {
        return;
      }
      const msg = parseInboundServerMessage(event.data);
      if (!msg) {
        return;
      }
      void this.handleServerMessage(msg);
    };

    socket.onerror = () => {
      if (this.disposed || this.ws !== socket || this.intentionalClose) {
        return;
      }
      if (!this.error) {
        this.error = "Signaling WebSocket connection encountered an error.";
      }
      this.emit();
    };

    socket.onclose = (event: CloseEvent) => {
      if (this.ws === socket) {
        this.detachSocketListeners(socket);
        this.ws = null;
      }
      if (this.disposed) {
        return;
      }

      this.authenticated = false;
      this.cleanupAllPeerConnections();

      if (this.intentionalClose) {
        this.connectionState = "disconnected";
        this.emit();
        return;
      }

      if (event.code === 4000) {
        this.stopAllLocalMedia();
        this.connectionState = "disconnected";
        if (!this.notice) {
          this.notice = "This meeting has been ended by the host.";
        }
      } else if (event.code === 4403 || event.code === 4401 || event.code === 4404 || event.code === 4409) {
        this.stopAllLocalMedia();
        this.connectionState = "error";
        if (!this.error) {
          this.error = event.reason || "Unable to authorize meeting connection.";
        }
      } else {
        this.connectionState = "disconnected";
        if (!this.error) {
          this.error = "Disconnected from meeting signaling server.";
        }
      }

      this.emit();
    };
  }

  private detachSocketListeners(socket: WebSocketLike | null): void {
    if (!socket) {
      return;
    }
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
  }

  private sendJson(payload: OutboundClientMessage): boolean {
    if (this.disposed || !this.ws || this.ws.readyState !== WS_READY_OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private async handleServerMessage(msg: InboundServerMessage): Promise<void> {
    if (this.disposed) {
      return;
    }

    switch (msg.type) {
      case "error": {
        if (this.pendingHostCommands.length > 0 && this.authenticated) {
          const pending = this.pendingHostCommands.shift();
          if (pending) {
            if (pending.timer !== null) {
              clearTimeout(pending.timer);
            }
            pending.resolve({ ok: false, message: msg.message });
          }
          this.notice = msg.message;
          this.emit();
          return;
        }
        this.error = msg.message;
        if (!this.authenticated) {
          this.connectionState = "error";
        }
        this.emit();
        return;
      }

      case "room_state": {
        this.selfPeer = msg.self_peer;
        this.authenticated = true;
        this.connectionState = "connected";
        this.error = null;
        this.peersInfo.clear();

        for (const peer of msg.peers) {
          if (peer.participant_id === msg.self_peer.participant_id) {
            continue;
          }
          this.peersInfo.set(peer.participant_id, {
            ...peer,
            iceConnectionState: "new",
          });
        }
        this.emit();

        for (const peer of msg.peers) {
          if (peer.participant_id === msg.self_peer.participant_id) {
            continue;
          }
          const pc = this.getOrCreatePeerConnection(peer.participant_id);
          if (shouldInitiateOffer(msg.self_peer.participant_id, peer.participant_id)) {
            await this.createAndSendOffer(peer.participant_id, pc);
          }
        }
        return;
      }

      case "peer_joined": {
        if (!this.authenticated || !this.selfPeer) {
          return;
        }
        const remoteId = msg.peer.participant_id;
        if (remoteId === this.selfPeer.participant_id) {
          return;
        }

        this.peersInfo.set(remoteId, {
          ...msg.peer,
          iceConnectionState:
            this.peerConnections.get(remoteId)?.connectionState ?? "new",
        });
        this.emit();

        const pc = this.getOrCreatePeerConnection(remoteId);
        if (shouldInitiateOffer(this.selfPeer.participant_id, remoteId)) {
          await this.createAndSendOffer(remoteId, pc);
        }
        return;
      }

      case "peer_left": {
        this.closePeerConnection(msg.participant_id);
        this.emit();
        return;
      }

      case "peer_media_updated": {
        const existing = this.peersInfo.get(msg.participant_id);
        if (!existing) {
          return;
        }
        this.peersInfo.set(msg.participant_id, {
          ...existing,
          audio_enabled: msg.audio_enabled,
          video_enabled: msg.video_enabled,
          screen_sharing: msg.screen_sharing,
        });
        this.emit();
        return;
      }

      case "webrtc_offer": {
        if (!this.authenticated || !this.selfPeer) {
          return;
        }
        if (!this.peersInfo.has(msg.from_peer_id)) {
          return;
        }
        await this.handleIncomingOffer(msg.from_peer_id, msg.sdp);
        return;
      }

      case "webrtc_answer": {
        if (!this.authenticated || !this.selfPeer) {
          return;
        }
        if (!this.peersInfo.has(msg.from_peer_id)) {
          return;
        }
        await this.handleIncomingAnswer(msg.from_peer_id, msg.sdp);
        return;
      }

      case "ice_candidate": {
        if (!this.authenticated || !this.selfPeer) {
          return;
        }
        if (!this.peersInfo.has(msg.from_peer_id)) {
          return;
        }
        await this.handleIncomingIceCandidate(msg.from_peer_id, msg.candidate);
        return;
      }

      case "force_mute": {
        if (this.audioTrack) {
          this.audioTrack.enabled = false;
        }
        this.isAudioEnabled = false;
        this.notice = "Your microphone was muted by the host.";
        this.sendMediaStateUpdate({ audio_enabled: false });
        this.emit();
        return;
      }

      case "kicked": {
        this.intentionalClose = true;
        const message =
          msg.reason || "You were removed from the meeting by the host.";
        this.terminatedReason = "kicked";
        this.terminatedMessage = message;
        this.error = message;
        this.connectionState = "disconnected";
        this.resolveAllPendingHostCommands({
          ok: false,
          message: "You were removed from the meeting.",
        });
        clearSessionParticipantToken(this.meetingCode);
        clearSessionHostToken(this.meetingCode);
        this.cleanupAllPeerConnections();
        this.stopAllLocalMedia();
        this.closeSocketSafely(1000, "Removed by host.");
        this.authenticated = false;
        this.emit();
        return;
      }

      case "meeting_ended": {
        this.intentionalClose = true;
        const message = "The host ended this meeting for all participants.";
        this.terminatedReason = "meeting_ended";
        this.terminatedMessage = message;
        this.notice = message;
        this.connectionState = "disconnected";
        this.resolveAllPendingHostCommands({
          ok: false,
          message: "The meeting has ended.",
        });
        clearSessionParticipantToken(this.meetingCode);
        clearSessionHostToken(this.meetingCode);
        this.cleanupAllPeerConnections();
        this.stopAllLocalMedia();
        this.closeSocketSafely(4000, "Meeting ended by host.");
        this.authenticated = false;
        this.emit();
        return;
      }

      case "host_action_ack": {
        const matchIdx = this.pendingHostCommands.findIndex(
          (entry) =>
            entry.action === msg.action &&
            (entry.targetPeerId === undefined ||
              entry.targetPeerId === msg.target_peer_id),
        );
        if (matchIdx !== -1) {
          const [matched] = this.pendingHostCommands.splice(matchIdx, 1);
          if (matched.timer !== null) {
            clearTimeout(matched.timer);
          }
          matched.resolve({
            ok: true,
            affectedPeerIds: msg.affected_peer_ids,
          });
        }
        return;
      }
    }
  }

  private getOrCreatePeerConnection(peerId: number): RTCPeerConnection {
    const existing = this.peerConnections.get(peerId);
    if (existing) {
      return existing;
    }

    const factory = this.deps.createPeerConnection ?? defaultCreatePeerConnection;
    const pc = factory({ iceServers: this.iceServers });
    this.peerConnections.set(peerId, pc);

    const outgoingTracks: Array<{ track: MediaStreamTrack; stream: MediaStream }> = [];
    const activePreviewStream = this.localStream;
    if (this.audioTrack && activePreviewStream) {
      outgoingTracks.push({ track: this.audioTrack, stream: activePreviewStream });
    }
    const outgoingVideo = this.getActiveOutgoingVideoTrack();
    if (outgoingVideo) {
      const videoStream =
        this.isScreenSharing && this.displayStream
          ? this.displayStream
          : activePreviewStream;
      if (videoStream) {
        outgoingTracks.push({ track: outgoingVideo, stream: videoStream });
      }
    }

    for (const item of outgoingTracks) {
      const sender = pc.addTrack(item.track, item.stream);
      if (item.track.kind === "video") {
        this.videoSenders.set(peerId, sender);
      }
    }

    pc.onicecandidate = (event: RTCPeerConnectionIceEvent) => {
      if (this.disposed || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      if (!event.candidate || !this.authenticated) {
        return;
      }
      const candidateInit =
        typeof event.candidate.toJSON === "function"
          ? event.candidate.toJSON()
          : (event.candidate as unknown as RTCIceCandidateInit);
      this.sendJson({
        type: "ice_candidate",
        target_peer_id: peerId,
        candidate: candidateInit,
      });
    };

    pc.ontrack = (event: RTCTrackEvent) => {
      if (this.disposed || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      const existingRemote = this.remoteStreams.get(peerId);
      const inboundStream = event.streams?.[0];

      if (inboundStream) {
        this.remoteStreams.set(peerId, inboundStream);
      } else if (existingRemote) {
        if (!existingRemote.getTracks().some((t) => t.id === event.track.id)) {
          existingRemote.addTrack(event.track);
        }
        this.remoteStreams.set(peerId, this.createStream(existingRemote.getTracks()) ?? existingRemote);
      } else {
        const created = this.createStream([event.track]);
        if (created) {
          this.remoteStreams.set(peerId, created);
        }
      }
      this.emit();
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      const peerInfo = this.peersInfo.get(peerId);
      if (peerInfo) {
        this.peersInfo.set(peerId, {
          ...peerInfo,
          iceConnectionState: pc.connectionState,
        });
      }
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.closePeerConnection(peerId);
      }
      this.emit();
    };

    return pc;
  }

  private async createAndSendOffer(
    peerId: number,
    pc: RTCPeerConnection,
  ): Promise<void> {
    if (this.disposed || !this.authenticated || this.peerConnections.get(peerId) !== pc) {
      return;
    }

    try {
      const offer = await pc.createOffer();
      if (this.disposed || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      await pc.setLocalDescription(offer);
      const description = pc.localDescription ?? offer;
      this.sendJson({
        type: "webrtc_offer",
        target_peer_id: peerId,
        sdp: {
          type: description.type,
          sdp: description.sdp ?? "",
        },
      });
    } catch {
      if (!this.disposed) {
        this.notice = `Negotiation warning with participant ${peerId}.`;
        this.emit();
      }
    }
  }

  private async handleIncomingOffer(
    fromPeerId: number,
    rawSdp: RTCSessionDescriptionInit | string,
  ): Promise<void> {
    if (!this.selfPeer || !this.peersInfo.has(fromPeerId)) {
      return;
    }
    const offerDesc: RTCSessionDescriptionInit =
      typeof rawSdp === "string" ? { type: "offer", sdp: rawSdp } : rawSdp;

    const pc = this.getOrCreatePeerConnection(fromPeerId);

    try {
      if (pc.signalingState !== "stable") {
        const isPolite = this.selfPeer.participant_id < fromPeerId;
        if (!isPolite) {
          return;
        }
        await pc.setLocalDescription({ type: "rollback" });
      }

      await pc.setRemoteDescription(offerDesc);
      if (this.disposed || this.peerConnections.get(fromPeerId) !== pc) {
        return;
      }

      await this.flushPendingIceCandidates(fromPeerId, pc);

      const answer = await pc.createAnswer();
      if (this.disposed || this.peerConnections.get(fromPeerId) !== pc) {
        return;
      }
      await pc.setLocalDescription(answer);
      const description = pc.localDescription ?? answer;
      this.sendJson({
        type: "webrtc_answer",
        target_peer_id: fromPeerId,
        sdp: {
          type: description.type,
          sdp: description.sdp ?? "",
        },
      });
    } catch {
      if (!this.disposed) {
        this.notice = `Unable to process offer from participant ${fromPeerId}.`;
        this.emit();
      }
    }
  }

  private async handleIncomingAnswer(
    fromPeerId: number,
    rawSdp: RTCSessionDescriptionInit | string,
  ): Promise<void> {
    const pc = this.peerConnections.get(fromPeerId);
    if (!pc || !this.peersInfo.has(fromPeerId)) {
      return;
    }

    const answerDesc: RTCSessionDescriptionInit =
      typeof rawSdp === "string" ? { type: "answer", sdp: rawSdp } : rawSdp;

    try {
      await pc.setRemoteDescription(answerDesc);
      if (this.disposed || this.peerConnections.get(fromPeerId) !== pc) {
        return;
      }
      await this.flushPendingIceCandidates(fromPeerId, pc);
    } catch {
      if (!this.disposed) {
        this.notice = `Unable to process answer from participant ${fromPeerId}.`;
        this.emit();
      }
    }
  }

  private async handleIncomingIceCandidate(
    fromPeerId: number,
    rawCandidate: RTCIceCandidateInit | string,
  ): Promise<void> {
    if (!this.peersInfo.has(fromPeerId)) {
      return;
    }

    const candidateInit: RTCIceCandidateInit =
      typeof rawCandidate === "string"
        ? { candidate: rawCandidate }
        : rawCandidate;

    const pc = this.peerConnections.get(fromPeerId);
    if (!pc || !pc.remoteDescription) {
      const queue = this.pendingIceCandidates.get(fromPeerId) ?? [];
      queue.push(candidateInit);
      this.pendingIceCandidates.set(fromPeerId, queue);
      return;
    }

    try {
      await pc.addIceCandidate(candidateInit);
    } catch {
      // Ignore individual bad/stale ICE candidates without dropping room
    }
  }

  private async flushPendingIceCandidates(
    peerId: number,
    pc: RTCPeerConnection,
  ): Promise<void> {
    const queued = this.pendingIceCandidates.get(peerId);
    if (!queued || queued.length === 0) {
      return;
    }
    this.pendingIceCandidates.delete(peerId);

    for (const candidate of queued) {
      if (this.disposed || this.peerConnections.get(peerId) !== pc) {
        return;
      }
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // Continue flushing remaining candidates
      }
    }
  }

  private closePeerConnection(peerId: number): void {
    const pc = this.peerConnections.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Ignore already closed connections
      }
      this.peerConnections.delete(peerId);
    }
    this.videoSenders.delete(peerId);
    this.pendingIceCandidates.delete(peerId);
    this.remoteStreams.delete(peerId);
    this.peersInfo.delete(peerId);
  }

  private cleanupAllPeerConnections(): void {
    for (const peerId of Array.from(this.peerConnections.keys())) {
      this.closePeerConnection(peerId);
    }
    this.peerConnections.clear();
    this.videoSenders.clear();
    this.pendingIceCandidates.clear();
    this.remoteStreams.clear();
    this.peersInfo.clear();
  }

  private sendMediaStateUpdate(update: {
    audio_enabled?: boolean;
    video_enabled?: boolean;
    screen_sharing?: boolean;
  }): void {
    if (!this.authenticated) {
      return;
    }
    this.sendJson({
      type: "media_state_update",
      ...update,
    });
  }

  private async attachOrReplaceTrackOnPeers(
    track: MediaStreamTrack,
    stream: MediaStream,
  ): Promise<void> {
    const renegotiateTargets: Array<[number, RTCPeerConnection]> = [];

    for (const [peerId, pc] of this.peerConnections.entries()) {
      const existingSender =
        track.kind === "video"
          ? this.videoSenders.get(peerId) ??
            pc.getSenders().find((s) => s.track?.kind === "video")
          : pc.getSenders().find((s) => s.track?.kind === track.kind);

      if (existingSender) {
        await existingSender.replaceTrack(track);
        if (track.kind === "video") {
          this.videoSenders.set(peerId, existingSender);
        }
      } else {
        const sender = pc.addTrack(track, stream);
        if (track.kind === "video") {
          this.videoSenders.set(peerId, sender);
        }
        renegotiateTargets.push([peerId, pc]);
      }
    }

    for (const [peerId, pc] of renegotiateTargets) {
      if (this.disposed) {
        return;
      }
      await this.createAndSendOffer(peerId, pc);
    }
  }

  async toggleAudio(): Promise<void> {
    if (this.disposed || this.mediaActionPending) {
      return;
    }

    if (this.audioTrack) {
      const next = !this.isAudioEnabled;
      this.audioTrack.enabled = next;
      this.isAudioEnabled = next;
      this.sendMediaStateUpdate({ audio_enabled: next });
      this.emit();
      return;
    }

    if (this.isAudioEnabled) {
      this.isAudioEnabled = false;
      this.sendMediaStateUpdate({ audio_enabled: false });
      this.emit();
      return;
    }

    this.mediaActionPending = true;
    try {
      const res = await acquireMediaWithFallback(
        { wantAudio: true, wantVideo: false },
        this.getMediaDevicesProvider(),
      );
      if (this.disposed) {
        stopMediaStream(res.stream);
        return;
      }
      const newAudioTrack = res.stream?.getAudioTracks()[0] ?? null;
      if (!newAudioTrack) {
        this.notice = res.notice ?? res.error ?? "Microphone is unavailable.";
        this.emit();
        return;
      }

      newAudioTrack.enabled = true;
      this.audioTrack = newAudioTrack;
      this.isAudioEnabled = true;
      this.notice = null;
      this.rebuildLocalPreviewStream();

      const targetStream = this.localStream ?? res.stream!;
      await this.attachOrReplaceTrackOnPeers(newAudioTrack, targetStream);
      this.sendMediaStateUpdate({ audio_enabled: true });
      this.emit();
    } finally {
      this.mediaActionPending = false;
    }
  }

  async toggleVideo(): Promise<void> {
    if (this.disposed || this.mediaActionPending) {
      return;
    }

    if (this.cameraVideoTrack) {
      const next = !this.isVideoEnabled;
      this.cameraVideoTrack.enabled = next;
      this.isVideoEnabled = next;
      this.sendMediaStateUpdate({ video_enabled: next });
      this.emit();
      return;
    }

    if (this.isVideoEnabled) {
      this.isVideoEnabled = false;
      this.sendMediaStateUpdate({ video_enabled: false });
      this.emit();
      return;
    }

    this.mediaActionPending = true;
    try {
      const res = await acquireMediaWithFallback(
        { wantAudio: false, wantVideo: true },
        this.getMediaDevicesProvider(),
      );
      if (this.disposed) {
        stopMediaStream(res.stream);
        return;
      }

      const newVideoTrack = res.stream?.getVideoTracks()[0] ?? null;
      if (!newVideoTrack) {
        this.notice = res.notice ?? res.error ?? "Camera is unavailable.";
        this.emit();
        return;
      }

      newVideoTrack.enabled = true;
      this.cameraVideoTrack = newVideoTrack;
      this.isVideoEnabled = true;
      this.notice = null;
      this.rebuildLocalPreviewStream();

      if (!this.isScreenSharing) {
        const targetStream = this.localStream ?? res.stream!;
        await this.attachOrReplaceTrackOnPeers(newVideoTrack, targetStream);
      }

      this.sendMediaStateUpdate({ video_enabled: true });
      this.emit();
    } finally {
      this.mediaActionPending = false;
    }
  }

  async startScreenShare(): Promise<void> {
    if (this.disposed || this.isScreenSharing || this.screenSharePending) {
      return;
    }

    const provider = this.getMediaDevicesProvider();
    if (!provider || typeof provider.getDisplayMedia !== "function") {
      this.notice = "Screen sharing is not supported in this browser.";
      this.emit();
      return;
    }

    this.screenSharePending = true;
    try {
      const screenStream = await provider.getDisplayMedia({
        video: true,
        audio: false,
      });

      if (this.disposed) {
        stopMediaStream(screenStream);
        return;
      }

      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) {
        stopMediaStream(screenStream);
        this.notice = "No video track returned for screen sharing.";
        this.emit();
        return;
      }

      this.displayStream = screenStream;
      this.isScreenSharing = true;
      this.notice = null;

      const handleNativeEnded = () => {
        void this.stopScreenShare();
      };
      screenTrack.addEventListener("ended", handleNativeEnded);
      this.screenEndedCleanup = () => {
        screenTrack.removeEventListener("ended", handleNativeEnded);
      };

      await this.attachOrReplaceTrackOnPeers(screenTrack, screenStream);
      this.rebuildLocalPreviewStream();
      this.sendMediaStateUpdate({ screen_sharing: true });
      this.emit();
    } catch (err) {
      this.isScreenSharing = false;
      const errName =
        err instanceof DOMException || err instanceof Error ? err.name : "";
      this.notice =
        errName === "NotAllowedError" || errName === "PermissionDeniedError"
          ? "Screen sharing permission was denied or cancelled."
          : "Unable to start screen sharing in this browser.";
      this.emit();
    } finally {
      this.screenSharePending = false;
    }
  }

  async stopScreenShare(): Promise<void> {
    if (!this.isScreenSharing && !this.displayStream) {
      return;
    }

    if (this.screenEndedCleanup) {
      this.screenEndedCleanup();
      this.screenEndedCleanup = null;
    }

    const activeDisplay = this.displayStream;
    this.displayStream = null;
    this.isScreenSharing = false;

    const restoreTrack = this.cameraVideoTrack;
    if (restoreTrack) {
      restoreTrack.enabled = this.isVideoEnabled;
    }

    for (const [peerId, pc] of this.peerConnections.entries()) {
      const sender =
        this.videoSenders.get(peerId) ??
        pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) {
        try {
          await sender.replaceTrack(restoreTrack ?? null);
        } catch {
          // Ignore sender replacement error if peer is closing
        }
      }
    }

    stopMediaStream(activeDisplay);

    if (this.disposed) {
      return;
    }

    this.rebuildLocalPreviewStream();
    this.sendMediaStateUpdate({ screen_sharing: false });
    this.emit();
  }

  private stopAllLocalMedia(): void {
    if (this.screenEndedCleanup) {
      this.screenEndedCleanup();
      this.screenEndedCleanup = null;
    }
    if (this.audioTrack) {
      try {
        this.audioTrack.stop();
      } catch {
        // Ignore already stopped tracks
      }
      this.audioTrack = null;
    }
    if (this.cameraVideoTrack) {
      try {
        this.cameraVideoTrack.stop();
      } catch {
        // Ignore already stopped tracks
      }
      this.cameraVideoTrack = null;
    }
    stopMediaStream(this.displayStream);
    this.displayStream = null;
    stopMediaStream(this.localStream);
    this.localStream = null;
    this.isAudioEnabled = false;
    this.isVideoEnabled = false;
    this.isScreenSharing = false;
  }

  private resolveAllPendingHostCommands(result: HostControlResult): void {
    while (this.pendingHostCommands.length > 0) {
      const entry = this.pendingHostCommands.shift();
      if (!entry) {
        continue;
      }
      if (entry.timer !== null) {
        clearTimeout(entry.timer);
      }
      entry.resolve(result);
    }
  }

  private closeSocketSafely(code = 1000, reason = "Closing connection."): void {
    if (!this.ws) {
      return;
    }
    const socket = this.ws;
    this.detachSocketListeners(socket);
    this.ws = null;
    try {
      socket.close(code, reason);
    } catch {
      // Ignore already closed socket
    }
  }

  private dispatchHostCommand(
    action: "mute_peer" | "mute_all" | "kick_peer",
    payloadBuilder: (hostToken?: string) => OutboundClientMessage,
    targetPeerId?: number,
  ): Promise<HostControlResult> {
    if (this.disposed) {
      return Promise.resolve({
        ok: false,
        message: "Meeting session is closed.",
      });
    }

    const creds = this.resolveCredentials();
    const isHost = Boolean(this.selfPeer?.is_host ?? creds?.role === "host");
    if (!isHost) {
      return Promise.resolve({
        ok: false,
        message: "Only the meeting host can execute host controls.",
      });
    }

    if (!this.authenticated || !this.ws || this.ws.readyState !== WS_READY_OPEN) {
      return Promise.resolve({
        ok: false,
        message: "Real-time connection is not active.",
      });
    }

    if (
      targetPeerId !== undefined &&
      this.selfPeer?.participant_id === targetPeerId
    ) {
      return Promise.resolve({
        ok: false,
        message: "You cannot target yourself with this host control.",
      });
    }

    const duplicate = this.pendingHostCommands.some(
      (entry) =>
        entry.action === action && entry.targetPeerId === targetPeerId,
    );
    if (duplicate) {
      return Promise.resolve({
        ok: false,
        message: "Action is already in progress.",
      });
    }

    const hostToken =
      creds?.hostToken ?? getSessionHostToken(this.meetingCode) ?? undefined;
    const payload = payloadBuilder(hostToken);

    return new Promise<HostControlResult>((resolve) => {
      const pending: PendingHostCommand = {
        action,
        targetPeerId,
        resolve,
        timer: null,
      };
      pending.timer = setTimeout(() => {
        const idx = this.pendingHostCommands.indexOf(pending);
        if (idx !== -1) {
          this.pendingHostCommands.splice(idx, 1);
        }
        resolve({
          ok: false,
          message: "Host control request timed out.",
        });
      }, 5000);

      this.pendingHostCommands.push(pending);
      const sent = this.sendJson(payload);
      if (!sent) {
        const idx = this.pendingHostCommands.indexOf(pending);
        if (idx !== -1) {
          this.pendingHostCommands.splice(idx, 1);
        }
        if (pending.timer !== null) {
          clearTimeout(pending.timer);
        }
        resolve({
          ok: false,
          message: "Unable to send host command over WebSocket.",
        });
      }
    });
  }

  mutePeer(targetPeerId: number): Promise<HostControlResult> {
    return this.dispatchHostCommand(
      "mute_peer",
      (hostToken) => ({
        type: "mute_peer",
        target_peer_id: targetPeerId,
        ...(hostToken ? { host_token: hostToken } : {}),
      }),
      targetPeerId,
    );
  }

  muteAll(): Promise<HostControlResult> {
    return this.dispatchHostCommand("mute_all", (hostToken) => ({
      type: "mute_all",
      ...(hostToken ? { host_token: hostToken } : {}),
    }));
  }

  kickPeer(targetPeerId: number, reason?: string): Promise<HostControlResult> {
    return this.dispatchHostCommand(
      "kick_peer",
      (hostToken) => ({
        type: "kick_peer",
        target_peer_id: targetPeerId,
        ...(reason ? { reason } : {}),
        ...(hostToken ? { host_token: hostToken } : {}),
      }),
      targetPeerId,
    );
  }

  async endMeetingForAll(): Promise<{ ok: boolean; message?: string }> {
    if (this.disposed) {
      return { ok: false, message: "Meeting session is already closed." };
    }

    const creds = this.resolveCredentials();
    const isHost = Boolean(this.selfPeer?.is_host ?? creds?.role === "host");
    if (!isHost) {
      return {
        ok: false,
        message: "Only the meeting host can end the meeting for all participants.",
      };
    }

    if (this.authenticated && this.ws && this.ws.readyState === WS_READY_OPEN) {
      this.intentionalClose = true;
      const sent = this.sendJson({ type: "end_meeting" });
      if (sent) {
        this.cleanupAllPeerConnections();
        this.stopAllLocalMedia();
        clearSessionHostToken(this.meetingCode);
        clearSessionParticipantToken(this.meetingCode);
        this.authenticated = false;
        this.connectionState = "disconnected";
        this.emit();
        return { ok: true };
      }
      this.intentionalClose = false;
    }

    const hostToken = creds?.hostToken ?? getSessionHostToken(this.meetingCode);
    if (!hostToken) {
      return {
        ok: false,
        message: `Host authorization required: no host token for meeting ${this.meetingCode} is stored in this browser session.`,
      };
    }

    try {
      await endMeeting(this.meetingCode, hostToken);
      clearSessionHostToken(this.meetingCode);
      clearSessionParticipantToken(this.meetingCode);
      this.leaveRoom();
      return { ok: true };
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Unable to end the meeting right now. Please try again.";
      this.error = message;
      this.emit();
      return { ok: false, message };
    }
  }

  leaveRoom(): void {
    if (this.disposed) {
      return;
    }
    this.intentionalClose = true;
    this.resolveAllPendingHostCommands({
      ok: false,
      message: "Left meeting before command completed.",
    });
    this.cleanupAllPeerConnections();
    this.stopAllLocalMedia();
    this.closeSocketSafely(1000, "Participant left meeting.");

    this.authenticated = false;
    this.connectionState = "disconnected";
    this.emit();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.intentionalClose = true;
    this.resolveAllPendingHostCommands({
      ok: false,
      message: "Session disposed.",
    });
    this.cleanupAllPeerConnections();
    this.stopAllLocalMedia();
    this.closeSocketSafely(1000, "Session disposed.");

    this.authenticated = false;
    this.disposed = true;
  }
}
