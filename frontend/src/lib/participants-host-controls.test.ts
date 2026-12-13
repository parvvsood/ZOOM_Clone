import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  getSessionHostToken,
  setSessionHostToken,
} from "./host-token-storage.ts";
import {
  getSessionParticipantToken,
  setSessionParticipantToken,
} from "./participant-token-storage.ts";
import {
  filterAndSortParticipants,
  getParticipantHostPermissions,
} from "./participants-panel.ts";
import {
  clearRoomExitNotice,
  getRoomExitNotice,
  setRoomExitNotice,
} from "./room-exit-notice.ts";
import type { RoomParticipantTile } from "./room-layout.ts";
import { WebRTCRoomEngine, type WebSocketLike } from "./webrtc-manager.ts";

const originalWindow = globalThis.window;

function installMockSessionStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    value: {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    },
    configurable: true,
  });
  return store;
}

class FakeTrack {
  readonly id: string;
  readonly kind: "audio" | "video";
  enabled = true;
  readyState: "live" | "ended" = "live";
  stopped = false;

  constructor(kind: "audio" | "video", id: string) {
    this.kind = kind;
    this.id = id;
  }

  addEventListener(): void {}
  removeEventListener(): void {}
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
}

class FakeWebSocket implements WebSocketLike {
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readonly sent: Array<Record<string, unknown>> = [];
  closed = false;

  open(): void {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }

  emitServerMessage(payload: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<unknown>);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    value: originalWindow,
    configurable: true,
    writable: true,
  });
});

describe("Participants panel filtering, sorting, and permission boundaries", () => {
  const sampleTiles: RoomParticipantTile[] = [
    {
      key: "peer-3",
      participantId: 3,
      displayName: "Zoe Guest",
      isLocal: false,
      isHost: false,
      isAudioEnabled: true,
      isVideoEnabled: false,
      isScreenSharing: false,
      connectionState: "connected",
      stream: null,
    },
    {
      key: "local-1",
      participantId: 1,
      displayName: "Alice Host",
      isLocal: true,
      isHost: true,
      isAudioEnabled: true,
      isVideoEnabled: true,
      isScreenSharing: false,
      connectionState: "connected",
      stream: null,
    },
    {
      key: "peer-2",
      participantId: 2,
      displayName: "Bob Guest",
      isLocal: false,
      isHost: false,
      isAudioEnabled: false,
      isVideoEnabled: true,
      isScreenSharing: true,
      connectionState: "connected",
      stream: null,
    },
  ];

  it("sorts host first and filters participants case-insensitively by search query", () => {
    const allSorted = filterAndSortParticipants(sampleTiles, "");
    assert.deepEqual(
      allSorted.map((t) => t.displayName),
      ["Alice Host", "Bob Guest", "Zoe Guest"],
    );

    const bobOnly = filterAndSortParticipants(sampleTiles, "  bob ");
    assert.deepEqual(
      bobOnly.map((t) => t.displayName),
      ["Bob Guest"],
    );

    const none = filterAndSortParticipants(sampleTiles, "nonexistent");
    assert.equal(none.length, 0);
  });

  it("exposes mute/kick permissions strictly to host on non-host guests", () => {
    const [zoe, aliceHost, bob] = sampleTiles;

    assert.deepEqual(getParticipantHostPermissions(aliceHost, true), {
      canMute: false,
      canKick: false,
    });
    assert.deepEqual(getParticipantHostPermissions(bob, true), {
      canMute: true,
      canKick: true,
    });
    assert.deepEqual(getParticipantHostPermissions(zoe, false), {
      canMute: false,
      canKick: false,
    });
    assert.deepEqual(getParticipantHostPermissions(bob, false), {
      canMute: false,
      canKick: false,
    });
  });
});

describe("WebRTCRoomEngine host moderation & termination handlers", () => {
  it("host sends mute_peer, mute_all, and kick_peer messages, resolves ACKs, and handles server rejections cleanly", async () => {
    installMockSessionStorage();
    setSessionHostToken("123-456-7890", "host-secret-123");
    const sockets: FakeWebSocket[] = [];

    const engine = new WebRTCRoomEngine({
      meetingCode: "123-456-7890",
      credentials: {
        participantId: 1,
        displayName: "Alice Host",
        role: "host",
        participantToken: "ptok-1",
        hostToken: "host-secret-123",
        muteMic: true,
        turnOffCamera: true,
      },
      onStateChange: () => {},
      deps: {
        wsBaseUrl: "ws://localhost:8000",
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
        createMediaStream: (t) =>
          new FakeMediaStream(t) as unknown as MediaStream,
        createPeerConnection: () =>
          ({
            connectionState: "connected",
            signalingState: "stable",
            localDescription: null,
            remoteDescription: null,
            addTrack: () => ({}),
            getSenders: () => [],
            createOffer: async () => ({ type: "offer", sdp: "x" }),
            createAnswer: async () => ({ type: "answer", sdp: "y" }),
            setLocalDescription: async () => {},
            setRemoteDescription: async () => {},
            addIceCandidate: async () => {},
            close: () => {},
          }) as unknown as RTCPeerConnection,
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
        display_name: "Alice Host",
        is_host: true,
        audio_enabled: false,
        video_enabled: false,
        screen_sharing: false,
      },
      peers: [
        {
          participant_id: 2,
          display_name: "Guest A",
          is_host: false,
          audio_enabled: true,
          video_enabled: true,
          screen_sharing: false,
        },
      ],
    });
    await flushMicrotasks();

    // Cannot target self
    const selfRes = await engine.mutePeer(1);
    assert.equal(selfRes.ok, false);

    // mute_peer + duplicate guard + ACK resolution
    const mutePromise = engine.mutePeer(2);
    const dupMute = await engine.mutePeer(2);
    assert.equal(dupMute.ok, false);
    assert.match(dupMute.message ?? "", /already in progress/i);

    assert.deepEqual(ws.sent.at(-1), {
      type: "mute_peer",
      target_peer_id: 2,
      host_token: "host-secret-123",
    });
    ws.emitServerMessage({
      type: "host_action_ack",
      action: "mute_peer",
      target_peer_id: 2,
    });
    assert.deepEqual(await mutePromise, { ok: true, affectedPeerIds: undefined });

    // mute_all + ACK resolution
    const muteAllPromise = engine.muteAll();
    assert.deepEqual(ws.sent.at(-1), {
      type: "mute_all",
      host_token: "host-secret-123",
    });
    ws.emitServerMessage({
      type: "host_action_ack",
      action: "mute_all",
      affected_peer_ids: [2],
    });
    assert.deepEqual(await muteAllPromise, { ok: true, affectedPeerIds: [2] });

    // kick_peer + server error propagation keeps room healthy
    const kickFailPromise = engine.kickPeer(999);
    ws.emitServerMessage({
      type: "error",
      code: "invalid_target",
      message: "Target participant 999 is not connected in this room.",
    });
    assert.deepEqual(await kickFailPromise, {
      ok: false,
      message: "Target participant 999 is not connected in this room.",
    });
    assert.equal(engine.getSnapshot().connectionState, "connected");

    // kick_peer + ACK resolution
    const kickPromise = engine.kickPeer(2, "Removed by host.");
    assert.deepEqual(ws.sent.at(-1), {
      type: "kick_peer",
      target_peer_id: 2,
      reason: "Removed by host.",
      host_token: "host-secret-123",
    });
    ws.emitServerMessage({
      type: "host_action_ack",
      action: "kick_peer",
      target_peer_id: 2,
    });
    assert.deepEqual(await kickPromise, { ok: true, affectedPeerIds: undefined });

    engine.dispose();
  });

  it("blocks unauthorized guest host commands and cleans up media + tokens on kicked and meeting_ended", async () => {
    installMockSessionStorage();

    for (const scenario of ["kicked", "meeting_ended"] as const) {
      setSessionParticipantToken("555-666-7777", "guest-ptok");
      const audioTrack = new FakeTrack("audio", "mic-guest");
      const videoTrack = new FakeTrack("video", "cam-guest");
      const sockets: FakeWebSocket[] = [];
      let closedPc = false;

      const engine = new WebRTCRoomEngine({
        meetingCode: "555-666-7777",
        credentials: {
          participantId: 2,
          displayName: "Guest A",
          role: "participant",
          participantToken: "guest-ptok",
          hostToken: null,
          muteMic: false,
          turnOffCamera: false,
        },
        onStateChange: () => {},
        deps: {
          wsBaseUrl: "ws://localhost:8000",
          mediaDevices: {
            getUserMedia: async () =>
              new FakeMediaStream([
                audioTrack as unknown as MediaStreamTrack,
                videoTrack as unknown as MediaStreamTrack,
              ]) as unknown as MediaStream,
          },
          createMediaStream: (t) =>
            new FakeMediaStream(t) as unknown as MediaStream,
          createWebSocket: () => {
            const ws = new FakeWebSocket();
            sockets.push(ws);
            return ws;
          },
          createPeerConnection: () =>
            ({
              connectionState: "connected",
              signalingState: "stable",
              localDescription: null,
              remoteDescription: null,
              addTrack: () => ({}),
              getSenders: () => [],
              createOffer: async () => ({ type: "offer", sdp: "x" }),
              createAnswer: async () => ({ type: "answer", sdp: "y" }),
              setLocalDescription: async () => {},
              setRemoteDescription: async () => {},
              addIceCandidate: async () => {},
              close: () => {
                closedPc = true;
              },
            }) as unknown as RTCPeerConnection,
        },
      });

      engine.start();
      await flushMicrotasks();
      const ws = sockets[0];
      ws.open();
      ws.emitServerMessage({
        type: "room_state",
        meeting_code: "555-666-7777",
        self_peer: {
          participant_id: 2,
          display_name: "Guest A",
          is_host: false,
          audio_enabled: true,
          video_enabled: true,
          screen_sharing: false,
        },
        peers: [
          {
            participant_id: 1,
            display_name: "Host",
            is_host: true,
            audio_enabled: true,
            video_enabled: true,
            screen_sharing: false,
          },
        ],
      });
      await flushMicrotasks();

      // Guest attempts host controls -> rejected without sending WS messages
      const sentBefore = ws.sent.length;
      assert.equal((await engine.mutePeer(1)).ok, false);
      assert.equal((await engine.muteAll()).ok, false);
      assert.equal((await engine.kickPeer(1)).ok, false);
      assert.equal(ws.sent.length, sentBefore);

      // Incoming force_mute disables local mic and broadcasts media_state_update
      ws.emitServerMessage({
        type: "force_mute",
        meeting_code: "555-666-7777",
        participant_id: 2,
        by_peer_id: 1,
      });
      assert.equal(audioTrack.enabled, false);
      assert.equal(engine.getSnapshot().isAudioEnabled, false);

      // Incoming kicked or meeting_ended cleans up everything and clears tokens
      if (scenario === "kicked") {
        ws.emitServerMessage({
          type: "kicked",
          meeting_code: "555-666-7777",
          participant_id: 2,
          by_peer_id: 1,
          reason: "Removed by meeting host.",
        });
      } else {
        ws.emitServerMessage({
          type: "meeting_ended",
          meeting_code: "555-666-7777",
          ended_by_peer_id: 1,
          ended_at: "2026-12-13T10:15:00Z",
        });
      }

      const snap = engine.getSnapshot();
      assert.equal(snap.terminatedReason, scenario);
      assert.equal(audioTrack.stopped, true);
      assert.equal(videoTrack.stopped, true);
      assert.equal(closedPc, true);
      assert.equal(ws.closed, true);
      assert.equal(getSessionParticipantToken("555-666-7777"), null);
      assert.equal(getSessionHostToken("555-666-7777"), null);
      engine.dispose();
    }
  });
});

describe("Room exit notice sessionStorage handoff", () => {
  it("stores, reads, and clears room exit notice cleanly", () => {
    installMockSessionStorage();

    setRoomExitNotice({
      meetingCode: "123-456-7890",
      reason: "kicked",
      message: "Removed by host.",
      tone: "error",
    });

    assert.deepEqual(getRoomExitNotice(), {
      meetingCode: "123-456-7890",
      reason: "kicked",
      message: "Removed by host.",
      tone: "error",
    });

    clearRoomExitNotice();
    assert.equal(getRoomExitNotice(), null);
  });
});
