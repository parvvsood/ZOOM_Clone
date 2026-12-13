import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildRoomWebSocketUrl,
  parseIceServers,
} from "./webrtc-config.ts";
import {
  parseInboundServerMessage,
  shouldInitiateOffer,
} from "./signaling-protocol.ts";
import {
  type FullMediaDevicesLike,
  type RoomJoinCredentials,
  WebRTCRoomEngine,
  type WebSocketLike,
} from "./webrtc-manager.ts";

class FakeTrack {
  readonly id: string;
  readonly kind: "audio" | "video";
  enabled = true;
  readyState: "live" | "ended" = "live";
  stopped = false;
  private listeners = new Map<string, Set<() => void>>();

  constructor(kind: "audio" | "video", id: string) {
    this.kind = kind;
    this.id = id;
  }

  addEventListener(type: string, cb: () => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(cb);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, cb: () => void): void {
    this.listeners.get(type)?.delete(cb);
  }

  dispatchEnded(): void {
    this.readyState = "ended";
    for (const cb of Array.from(this.listeners.get("ended") ?? [])) {
      cb();
    }
  }

  stop(): void {
    this.stopped = true;
    this.readyState = "ended";
  }
}

class FakeMediaStream {
  private tracks: FakeTrack[];

  constructor(tracks: MediaStreamTrack[] = []) {
    this.tracks = [...(tracks as unknown as FakeTrack[])];
  }

  getTracks(): MediaStreamTrack[] {
    return this.tracks as unknown as MediaStreamTrack[];
  }

  getAudioTracks(): MediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === "audio") as unknown as MediaStreamTrack[];
  }

  getVideoTracks(): MediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === "video") as unknown as MediaStreamTrack[];
  }

  addTrack(track: MediaStreamTrack): void {
    this.tracks.push(track as unknown as FakeTrack);
  }
}

class FakeRtpSender {
  track: FakeTrack | null;
  readonly replacedWith: Array<FakeTrack | null> = [];

  constructor(track: FakeTrack) {
    this.track = track;
  }

  async replaceTrack(nextTrack: MediaStreamTrack | null): Promise<void> {
    const casted = nextTrack as unknown as FakeTrack | null;
    this.track = casted;
    this.replacedWith.push(casted);
  }
}

class FakePeerConnection {
  readonly config: RTCConfiguration;
  signalingState: RTCSignalingState = "stable";
  connectionState: RTCPeerConnectionState = "new";
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  closed = false;

  onicecandidate: ((ev: RTCPeerConnectionIceEvent) => void) | null = null;
  ontrack: ((ev: RTCTrackEvent) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;

  readonly senders: FakeRtpSender[] = [];
  readonly addedIceCandidates: RTCIceCandidateInit[] = [];
  offerCount = 0;
  answerCount = 0;

  constructor(config: RTCConfiguration) {
    this.config = config;
  }

  addTrack(track: MediaStreamTrack): FakeRtpSender {
    const sender = new FakeRtpSender(track as unknown as FakeTrack);
    this.senders.push(sender);
    return sender;
  }

  getSenders(): RTCRtpSender[] {
    return this.senders as unknown as RTCRtpSender[];
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    this.offerCount += 1;
    return { type: "offer", sdp: `fake-offer-${this.offerCount}` };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    this.answerCount += 1;
    return { type: "answer", sdp: `fake-answer-${this.answerCount}` };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    if (desc.type === "rollback") {
      this.signalingState = "stable";
      return;
    }
    this.localDescription = desc;
    this.signalingState =
      desc.type === "offer" ? "have-local-offer" : "stable";
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
    this.signalingState =
      desc.type === "offer" ? "have-remote-offer" : "stable";
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.remoteDescription) {
      throw new Error("Remote description must be set before addIceCandidate.");
    }
    this.addedIceCandidates.push(candidate);
  }

  emitIceCandidate(candidate: RTCIceCandidateInit): void {
    this.onicecandidate?.({
      candidate: {
        ...candidate,
        toJSON: () => candidate,
      },
    } as unknown as RTCPeerConnectionIceEvent);
  }

  emitTrack(track: FakeTrack, stream?: FakeMediaStream): void {
    this.ontrack?.({
      track: track as unknown as MediaStreamTrack,
      streams: stream ? ([stream] as unknown as MediaStream[]) : [],
    } as unknown as RTCTrackEvent);
  }

  close(): void {
    this.closed = true;
    this.connectionState = "closed";
  }
}

class FakeWebSocket implements WebSocketLike {
  readonly url: string;
  readyState = 0; // CONNECTING
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readonly sentMessages: Array<Record<string, unknown>> = [];
  closedWith: { code?: number; reason?: string } | null = null;

  constructor(url: string) {
    this.url = url;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }

  emitServerMessage(payload: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<unknown>);
  }

  send(data: string): void {
    this.sentMessages.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }

  triggerServerClose(code: number, reason = ""): void {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function createHarness(options: {
  credentials?: RoomJoinCredentials | null;
  iceServers?: RTCIceServer[];
  mediaDevices?: FullMediaDevicesLike | null;
}) {
  const sockets: FakeWebSocket[] = [];
  const peerConnections: FakePeerConnection[] = [];
  const snapshots: ReturnType<WebRTCRoomEngine["getSnapshot"]>[] = [];

  const engine = new WebRTCRoomEngine({
    meetingCode: "1234567890",
    credentials: options.credentials,
    iceServers: options.iceServers,
    onStateChange: (snap) => snapshots.push(snap),
    deps: {
      wsBaseUrl: "ws://localhost:8000",
      mediaDevices: options.mediaDevices,
      createMediaStream: (tracks) =>
        new FakeMediaStream(tracks) as unknown as MediaStream,
      createWebSocket: (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      createPeerConnection: (cfg) => {
        const pc = new FakePeerConnection(cfg);
        peerConnections.push(pc);
        return pc as unknown as RTCPeerConnection;
      },
    },
  });

  return { engine, sockets, peerConnections, snapshots };
}

describe("WebRTC config & signaling protocol utilities", () => {
  it("constructs WebSocket URLs for HTTP and HTTPS backends without tokens", () => {
    assert.equal(
      buildRoomWebSocketUrl("1234567890", {
        wsBaseUrl: "",
        apiBaseUrl: "http://localhost:8000/",
      }),
      "ws://localhost:8000/ws/rooms/123-456-7890",
    );
    assert.equal(
      buildRoomWebSocketUrl("123-456-7890", {
        wsBaseUrl: "",
        apiBaseUrl: "https://api.zoomclone.example.com/",
      }),
      "wss://api.zoomclone.example.com/ws/rooms/123-456-7890",
    );
    assert.equal(
      buildRoomWebSocketUrl("9876543210", {
        wsBaseUrl: "https://realtime.example.com",
      }),
      "wss://realtime.example.com/ws/rooms/987-654-3210",
    );
    assert.equal(
      buildRoomWebSocketUrl("9876543210", {
        wsBaseUrl: "ws://realtime.example.com",
        preferWss: true,
      }),
      "wss://realtime.example.com/ws/rooms/987-654-3210",
    );
    assert.equal(
      buildRoomWebSocketUrl("9876543210", {
        wsBaseUrl: "ws://localhost:8000",
        preferWss: true,
      }),
      "ws://localhost:8000/ws/rooms/987-654-3210",
    );
  });

  it("parses valid STUN/TURN ICE configs and falls back safely on malformed values", () => {
    const parsed = parseIceServers(
      JSON.stringify([
        { urls: "stun:stun.l.google.com:19302" },
        {
          urls: ["turn:turn.example.com:3478"],
          username: "demo",
          credential: "secret",
        },
        { bad: true },
      ]),
    );
    assert.equal(parsed.length, 2);
    assert.equal(parsed[1]?.username, "demo");

    assert.deepEqual(parseIceServers("{broken-json"), [
      { urls: "stun:stun.l.google.com:19302" },
    ]);
    assert.deepEqual(parseIceServers(""), [
      { urls: "stun:stun.l.google.com:19302" },
    ]);
  });

  it("enforces deterministic offer initiator rule and validates inbound messages", () => {
    assert.equal(shouldInitiateOffer(2, 1), true);
    assert.equal(shouldInitiateOffer(1, 2), false);
    assert.equal(shouldInitiateOffer(5, 5), false);

    assert.equal(parseInboundServerMessage("not json"), null);
    assert.equal(parseInboundServerMessage(JSON.stringify({ type: "unknown" })), null);
    assert.equal(
      parseInboundServerMessage(
        JSON.stringify({
          type: "force_mute",
          meeting_code: "123-456-7890",
          participant_id: 2,
          by_peer_id: 1,
        }),
      )?.type,
      "force_mute",
    );
  });
});

describe("WebRTCRoomEngine authentication and session lifecycle", () => {
  it("fails immediately on missing participant credentials without opening WebSocket", async () => {
    const h1 = createHarness({ credentials: null });
    h1.engine.start();
    await flushMicrotasks();
    assert.equal(h1.sockets.length, 0);
    assert.equal(h1.engine.getSnapshot().connectionState, "error");
    assert.match(h1.engine.getSnapshot().error ?? "", /credentials/i);

    const h2 = createHarness({
      credentials: {
        participantId: 2,
        displayName: "Guest",
        role: "participant",
        participantToken: null,
        hostToken: null,
        muteMic: true,
        turnOffCamera: true,
      },
    });
    h2.engine.start();
    await flushMicrotasks();
    assert.equal(h2.sockets.length, 0);
    assert.equal(h2.engine.getSnapshot().connectionState, "error");
    assert.match(h2.engine.getSnapshot().error ?? "", /participant connection token/i);
  });

  it("sends exact host and guest authenticate frames without leaking tokens into WS URL", async () => {
    const hostHarness = createHarness({
      credentials: {
        participantId: 1,
        displayName: "Alice Host",
        role: "host",
        participantToken: "ptok-1",
        hostToken: "htok-secret",
        muteMic: true,
        turnOffCamera: true,
      },
    });
    hostHarness.engine.start();
    await flushMicrotasks();
    assert.equal(hostHarness.sockets.length, 1);
    assert.equal(
      hostHarness.sockets[0].url,
      "ws://localhost:8000/ws/rooms/123-456-7890",
    );
    hostHarness.sockets[0].open();
    assert.deepEqual(hostHarness.sockets[0].sentMessages[0], {
      type: "authenticate",
      participant_id: 1,
      participant_token: "ptok-1",
      host_token: "htok-secret",
      audio_enabled: false,
      video_enabled: false,
      screen_sharing: false,
    });
    hostHarness.engine.dispose();

    const guestHarness = createHarness({
      credentials: {
        participantId: 2,
        displayName: "Bob Guest",
        role: "participant",
        participantToken: "ptok-2",
        hostToken: null,
        muteMic: true,
        turnOffCamera: true,
      },
    });
    guestHarness.engine.start();
    await flushMicrotasks();
    guestHarness.sockets[0].open();
    assert.deepEqual(guestHarness.sockets[0].sentMessages[0], {
      type: "authenticate",
      participant_id: 2,
      participant_token: "ptok-2",
      audio_enabled: false,
      video_enabled: false,
      screen_sharing: false,
    });
    assert.equal("host_token" in guestHarness.sockets[0].sentMessages[0], false);
    guestHarness.engine.dispose();
  });

  it("handles WebSocket auth rejection by stopping media and reporting error", async () => {
    const audioTrack = new FakeTrack("audio", "a1");
    const { engine, sockets } = createHarness({
      credentials: {
        participantId: 2,
        displayName: "Bob",
        role: "participant",
        participantToken: "bad-tok",
        hostToken: null,
        muteMic: false,
        turnOffCamera: true,
      },
      mediaDevices: {
        getUserMedia: async () =>
          new FakeMediaStream([audioTrack as unknown as MediaStreamTrack]) as unknown as MediaStream,
      },
    });

    engine.start();
    await flushMicrotasks();
    sockets[0].open();
    sockets[0].emitServerMessage({
      type: "error",
      code: "forbidden",
      message: "Invalid participant connection token.",
    });
    sockets[0].triggerServerClose(4403, "Invalid participant connection token.");

    assert.equal(engine.getSnapshot().connectionState, "error");
    assert.equal(engine.getSnapshot().error, "Invalid participant connection token.");
    assert.equal(audioTrack.stopped, true);
  });

  it("protects against duplicate WebSocket connections during React Strict Mode", async () => {
    let wsCreateCount = 0;
    let gumCalls = 0;
    const sharedMedia: FullMediaDevicesLike = {
      getUserMedia: async () => {
        gumCalls += 1;
        return new FakeMediaStream([]) as unknown as MediaStream;
      },
    };
    const creds: RoomJoinCredentials = {
      participantId: 1,
      displayName: "Host",
      role: "host",
      participantToken: "p1",
      hostToken: "h1",
      muteMic: false,
      turnOffCamera: false,
    };

    const e1 = new WebRTCRoomEngine({
      meetingCode: "123-456-7890",
      credentials: creds,
      onStateChange: () => {},
      deps: {
        mediaDevices: sharedMedia,
        createMediaStream: (t) => new FakeMediaStream(t) as unknown as MediaStream,
        createWebSocket: (url) => {
          wsCreateCount += 1;
          return new FakeWebSocket(url);
        },
      },
    });
    const e2 = new WebRTCRoomEngine({
      meetingCode: "123-456-7890",
      credentials: creds,
      onStateChange: () => {},
      deps: {
        mediaDevices: sharedMedia,
        createMediaStream: (t) => new FakeMediaStream(t) as unknown as MediaStream,
        createWebSocket: (url) => {
          wsCreateCount += 1;
          return new FakeWebSocket(url);
        },
      },
    });

    // Synchronous mount -> Strict Mode cleanup -> remount
    e1.start();
    e1.dispose();
    e2.start();

    await flushMicrotasks();
    assert.equal(gumCalls, 1);
    assert.equal(wsCreateCount, 1);
    e2.dispose();
  });
});

describe("WebRTC negotiation, ICE buffering, peer lifecycle, and cleanup", () => {
  it("initializes room_state, initiates offer when localId > remoteId, and handles answer/ICE relay + buffering/flushing", async () => {
    const audioTrack = new FakeTrack("audio", "local-a");
    const videoTrack = new FakeTrack("video", "local-v");
    const { engine, sockets, peerConnections } = createHarness({
      credentials: {
        participantId: 5,
        displayName: "Guest Five",
        role: "participant",
        participantToken: "p5",
        hostToken: null,
        muteMic: false,
        turnOffCamera: false,
      },
      iceServers: [{ urls: "stun:stun.custom.test:3478" }],
      mediaDevices: {
        getUserMedia: async () =>
          new FakeMediaStream([
            audioTrack as unknown as MediaStreamTrack,
            videoTrack as unknown as MediaStreamTrack,
          ]) as unknown as MediaStream,
      },
    });

    engine.start();
    await flushMicrotasks();
    const ws = sockets[0];
    ws.open();

    // Receive room_state with peer 2 (5 > 2 -> initiates offer) and peer 9 (5 < 9 -> waits)
    ws.emitServerMessage({
      type: "room_state",
      meeting_code: "123-456-7890",
      self_peer: {
        participant_id: 5,
        display_name: "Guest Five",
        is_host: false,
        audio_enabled: true,
        video_enabled: true,
        screen_sharing: false,
      },
      peers: [
        {
          participant_id: 2,
          display_name: "Peer Two",
          is_host: true,
          audio_enabled: true,
          video_enabled: true,
          screen_sharing: false,
        },
        {
          participant_id: 9,
          display_name: "Peer Nine",
          is_host: false,
          audio_enabled: false,
          video_enabled: false,
          screen_sharing: false,
        },
      ],
    });
    await flushMicrotasks();

    assert.equal(peerConnections.length, 2);
    assert.deepEqual(peerConnections[0].config.iceServers, [
      { urls: "stun:stun.custom.test:3478" },
    ]);

    // Initiated offer only to Peer 2
    const sentOffers = ws.sentMessages.filter((m) => m.type === "webrtc_offer");
    assert.equal(sentOffers.length, 1);
    assert.equal(sentOffers[0].target_peer_id, 2);

    // ICE candidate arrives for Peer 9 BEFORE Peer 9's offer -> buffered
    const pc9 = peerConnections[1];
    ws.emitServerMessage({
      type: "ice_candidate",
      from_peer_id: 9,
      target_peer_id: 5,
      candidate: { candidate: "candidate:early-1", sdpMid: "0" },
    });
    ws.emitServerMessage({
      type: "ice_candidate",
      from_peer_id: 9,
      target_peer_id: 5,
      candidate: { candidate: "candidate:early-2", sdpMid: "0" },
    });
    await flushMicrotasks();
    assert.equal(pc9.addedIceCandidates.length, 0);

    // Incoming offer from Peer 9 -> sets remoteDescription, flushes buffered ICE in order, sends answer
    ws.emitServerMessage({
      type: "webrtc_offer",
      from_peer_id: 9,
      target_peer_id: 5,
      sdp: { type: "offer", sdp: "peer9-offer-sdp" },
    });
    await flushMicrotasks();

    assert.deepEqual(pc9.addedIceCandidates, [
      { candidate: "candidate:early-1", sdpMid: "0" },
      { candidate: "candidate:early-2", sdpMid: "0" },
    ]);
    const sentAnswers = ws.sentMessages.filter((m) => m.type === "webrtc_answer");
    assert.equal(sentAnswers.length, 1);
    assert.equal(sentAnswers[0].target_peer_id, 9);

    // Outgoing ICE candidate relays to Peer 2
    peerConnections[0].emitIceCandidate({ candidate: "candidate:local-to-2", sdpMid: "0" });
    const sentIce = ws.sentMessages.filter((m) => m.type === "ice_candidate");
    assert.equal(sentIce.length, 1);
    assert.equal(sentIce[0].target_peer_id, 2);

    // Peer 2 sends answer + remote track arrives
    ws.emitServerMessage({
      type: "webrtc_answer",
      from_peer_id: 2,
      target_peer_id: 5,
      sdp: { type: "answer", sdp: "peer2-answer-sdp" },
    });
    await flushMicrotasks();
    assert.equal(peerConnections[0].remoteDescription?.type, "answer");

    const remoteTrack = new FakeTrack("video", "remote-v2");
    peerConnections[0].emitTrack(
      remoteTrack,
      new FakeMediaStream([remoteTrack as unknown as MediaStreamTrack]),
    );
    assert.equal(engine.getSnapshot().remoteStreams.has(2), true);

    // Peer 2 leaves -> closed, remote stream cleared, stale messages ignored cleanly
    ws.emitServerMessage({
      type: "peer_left",
      meeting_code: "123-456-7890",
      participant_id: 2,
      reason: "disconnected",
    });
    await flushMicrotasks();
    assert.equal(peerConnections[0].closed, true);
    assert.equal(engine.getSnapshot().remoteStreams.has(2), false);

    // Stale offer from departed Peer 2 must NOT recreate RTCPeerConnection
    ws.emitServerMessage({
      type: "webrtc_offer",
      from_peer_id: 2,
      target_peer_id: 5,
      sdp: { type: "offer", sdp: "stale-offer" },
    });
    await flushMicrotasks();
    assert.equal(peerConnections.length, 2);

    // Peer 11 joins dynamically -> waits for 11's offer (5 < 11)
    ws.emitServerMessage({
      type: "peer_joined",
      meeting_code: "123-456-7890",
      peer: {
        participant_id: 11,
        display_name: "Peer Eleven",
        is_host: false,
        audio_enabled: true,
        video_enabled: false,
        screen_sharing: false,
      },
    });
    await flushMicrotasks();
    assert.equal(peerConnections.length, 3);
    assert.equal(engine.getSnapshot().peers.some((p) => p.participant_id === 11), true);

    // Complete cleanup on leaveRoom & post-dispose silence
    engine.leaveRoom();
    assert.equal(peerConnections[1].closed, true);
    assert.equal(peerConnections[2].closed, true);
    assert.equal(audioTrack.stopped, true);
    assert.equal(videoTrack.stopped, true);
    assert.equal(ws.closedWith?.code, 1000);
    assert.equal(ws.onopen, null);
    assert.equal(ws.onmessage, null);
  });

  it("handles permission denial audio-only fallback, mic/cam toggles without repeated getUserMedia, force_mute, screen share, and WS disconnect cleanup", async () => {
    const audioTrack = new FakeTrack("audio", "mic-1");
    const camTrack = new FakeTrack("video", "cam-1");
    const screenTrack = new FakeTrack("video", "screen-1");
    let gumCalls = 0;

    const { engine, sockets, peerConnections, snapshots } = createHarness({
      credentials: {
        participantId: 2,
        displayName: "Guest Two",
        role: "participant",
        participantToken: "p2",
        hostToken: null,
        muteMic: false,
        turnOffCamera: false,
      },
      mediaDevices: {
        getUserMedia: async (constraints) => {
          gumCalls += 1;
          if (gumCalls === 1 && constraints.video) {
            const denied = new Error("Permission denied");
            denied.name = "NotAllowedError";
            throw denied;
          }
          if (constraints.video) {
            return new FakeMediaStream([
              camTrack as unknown as MediaStreamTrack,
            ]) as unknown as MediaStream;
          }
          return new FakeMediaStream([
            audioTrack as unknown as MediaStreamTrack,
          ]) as unknown as MediaStream;
        },
        getDisplayMedia: async () =>
          new FakeMediaStream([
            screenTrack as unknown as MediaStreamTrack,
          ]) as unknown as MediaStream,
      },
    });

    engine.start();
    await flushMicrotasks();
    // Primary AV denied -> automatic audio-only fallback (2 getUserMedia calls inside fallback helper)
    assert.equal(engine.getSnapshot().isAudioEnabled, true);
    assert.equal(engine.getSnapshot().isVideoEnabled, false);
    assert.match(engine.getSnapshot().notice ?? "", /audio-only fallback/i);

    const ws = sockets[0];
    ws.open();
    ws.emitServerMessage({
      type: "room_state",
      meeting_code: "123-456-7890",
      self_peer: {
        participant_id: 2,
        display_name: "Guest Two",
        is_host: false,
        audio_enabled: true,
        video_enabled: false,
        screen_sharing: false,
      },
      peers: [
        {
          participant_id: 1,
          display_name: "Host One",
          is_host: true,
          audio_enabled: true,
          video_enabled: true,
          screen_sharing: false,
        },
      ],
    });
    await flushMicrotasks();

    // Mic toggle off & on reuses track.enabled without extra getUserMedia calls
    const callsBeforeToggle = gumCalls;
    await engine.toggleAudio();
    assert.equal(audioTrack.enabled, false);
    assert.equal(engine.getSnapshot().isAudioEnabled, false);
    await engine.toggleAudio();
    assert.equal(audioTrack.enabled, true);
    assert.equal(gumCalls, callsBeforeToggle);

    // Turn video ON lazily (camera permission granted this time), then toggle OFF/ON reuses track
    await engine.toggleVideo();
    assert.equal(engine.getSnapshot().isVideoEnabled, true);
    const callsAfterCamAcquire = gumCalls;
    await engine.toggleVideo();
    assert.equal(camTrack.enabled, false);
    assert.equal(engine.getSnapshot().isVideoEnabled, false);
    await engine.toggleVideo();
    assert.equal(camTrack.enabled, true);
    assert.equal(gumCalls, callsAfterCamAcquire);

    // Remote peer_media_updated updates remote peer state cleanly
    ws.emitServerMessage({
      type: "peer_media_updated",
      meeting_code: "123-456-7890",
      participant_id: 1,
      audio_enabled: false,
      video_enabled: true,
      screen_sharing: false,
    });
    assert.equal(engine.getSnapshot().peers[0]?.audio_enabled, false);

    // Incoming force_mute disables audio track + broadcasts media_state_update
    ws.emitServerMessage({
      type: "force_mute",
      meeting_code: "123-456-7890",
      participant_id: 2,
      by_peer_id: 1,
    });
    assert.equal(audioTrack.enabled, false);
    assert.equal(engine.getSnapshot().isAudioEnabled, false);
    assert.deepEqual(
      ws.sentMessages.at(-1),
      { type: "media_state_update", audio_enabled: false },
    );

    // Start screen sharing -> replaces video sender track via replaceTrack while keeping camTrack intact
    const pc1 = peerConnections[0];
    await engine.startScreenShare();
    assert.equal(engine.getSnapshot().isScreenSharing, true);
    const videoSender = pc1.senders.find((s) => s.track?.id === "screen-1");
    assert.ok(videoSender);
    assert.equal(camTrack.stopped, false);

    // Native browser Stop Sharing ("ended" event) restores camTrack cleanly and stops screenTrack
    screenTrack.dispatchEnded();
    await flushMicrotasks();
    assert.equal(engine.getSnapshot().isScreenSharing, false);
    assert.equal(screenTrack.stopped, true);
    assert.equal(videoSender?.track?.id, "cam-1");
    assert.equal(camTrack.enabled, true);

    // Unexpected WS disconnect closes peer connections
    ws.triggerServerClose(1006, "Network dropped");
    assert.equal(pc1.closed, true);
    assert.equal(engine.getSnapshot().connectionState, "disconnected");

    // Dispose suppresses subsequent callbacks and stops remaining tracks
    const countBeforeDispose = snapshots.length;
    engine.dispose();
    assert.equal(audioTrack.stopped, true);
    assert.equal(camTrack.stopped, true);
    ws.emitServerMessage({
      type: "error",
      code: "late",
      message: "Should be ignored after dispose",
    });
    assert.equal(snapshots.length, countBeforeDispose);
  });

  it("supports camera-less screen sharing via addTrack renegotiation and polite-peer glare rollback", async () => {
    const screenTrack = new FakeTrack("video", "camless-screen");
    const { engine, sockets, peerConnections } = createHarness({
      credentials: {
        participantId: 1,
        displayName: "Host One",
        role: "host",
        participantToken: "p1",
        hostToken: "h1",
        muteMic: true,
        turnOffCamera: true,
      },
      mediaDevices: {
        getUserMedia: async () =>
          new FakeMediaStream([]) as unknown as MediaStream,
        getDisplayMedia: async () =>
          new FakeMediaStream([
            screenTrack as unknown as MediaStreamTrack,
          ]) as unknown as MediaStream,
      },
    });

    engine.start();
    await flushMicrotasks();
    const ws = sockets[0];
    ws.open();
    ws.emitServerMessage({
      type: "room_state",
      meeting_code: "123-456-7890",
      self_peer: {
        participant_id: 1,
        display_name: "Host One",
        is_host: true,
        audio_enabled: false,
        video_enabled: false,
        screen_sharing: false,
      },
      peers: [
        {
          participant_id: 2,
          display_name: "Guest Two",
          is_host: false,
          audio_enabled: false,
          video_enabled: false,
          screen_sharing: false,
        },
      ],
    });
    await flushMicrotasks();

    const pc2 = peerConnections[0];
    assert.equal(pc2.senders.length, 0);

    // Start screen share without camera -> addTrack + renegotiation offer sent
    await engine.startScreenShare();
    assert.equal(engine.getSnapshot().isScreenSharing, true);
    assert.equal(pc2.senders.length, 1);
    assert.equal(pc2.senders[0]?.track?.id, "camless-screen");
    assert.equal(pc2.offerCount, 1);

    // Polite peer (1 < 2) receives colliding offer while have-local-offer -> rolls back cleanly and answers
    ws.emitServerMessage({
      type: "webrtc_offer",
      from_peer_id: 2,
      target_peer_id: 1,
      sdp: { type: "offer", sdp: "colliding-offer-from-2" },
    });
    await flushMicrotasks();
    assert.equal(pc2.answerCount, 1);

    // Stopping screen share without camera replaces outgoing video track with null cleanly
    await engine.stopScreenShare();
    assert.equal(engine.getSnapshot().isScreenSharing, false);
    assert.equal(screenTrack.stopped, true);
    assert.equal(pc2.senders[0]?.track, null);
    engine.dispose();
  });
});
