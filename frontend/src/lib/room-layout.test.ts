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
  buildRoomTiles,
  computeElapsedSeconds,
  formatElapsedDuration,
  getParticipantInitials,
  getVideoGridConfig,
} from "./room-layout.ts";
import { WebRTCRoomEngine } from "./webrtc-manager.ts";

const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    value: originalWindow,
    configurable: true,
    writable: true,
  });
  globalThis.fetch = originalFetch;
});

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

describe("Room layout, initials, and duration helpers", () => {
  it("extracts avatar initials across single-word, multi-word, and empty names", () => {
    assert.equal(getParticipantInitials("Alice Host"), "AH");
    assert.equal(getParticipantInitials("Bob"), "BO");
    assert.equal(getParticipantInitials("  Parv   Kumar   Sood "), "PS");
    assert.equal(getParticipantInitials("   "), "?");
  });

  it("formats elapsed duration and falls back safely for missing timestamps", () => {
    assert.equal(formatElapsedDuration(-5), "00:00");
    assert.equal(formatElapsedDuration(0), "00:00");
    assert.equal(formatElapsedDuration(65), "01:05");
    assert.equal(formatElapsedDuration(3665), "01:01:05");

    const nowMs = Date.parse("2026-12-13T10:15:30Z");
    assert.equal(
      computeElapsedSeconds("2026-12-13T10:10:00Z", nowMs - 10_000, nowMs),
      330,
    );
    assert.equal(computeElapsedSeconds(null, nowMs - 45_000, nowMs), 45);
    assert.equal(computeElapsedSeconds("invalid-date", nowMs - 12_000, nowMs), 12);
  });

  it("selects adaptive video grid layouts for 1, 2, 3-4, 5+, and screen-share states", () => {
    const single = getVideoGridConfig(1, false);
    assert.equal(single.mode, "single");
    assert.match(single.gridClassName, /grid-cols-1/);

    const pair = getVideoGridConfig(2, false);
    assert.equal(pair.mode, "pair");
    assert.match(pair.gridClassName, /md:grid-cols-2/);

    const quad3 = getVideoGridConfig(3, false);
    const quad4 = getVideoGridConfig(4, false);
    assert.equal(quad3.mode, "quad");
    assert.equal(quad4.mode, "quad");
    assert.match(quad4.gridClassName, /sm:grid-cols-2/);

    const multi = getVideoGridConfig(6, false);
    assert.equal(multi.mode, "multi");
    assert.match(multi.gridClassName, /lg:grid-cols-3/);

    const screen = getVideoGridConfig(3, true);
    assert.equal(screen.mode, "screen-share");
  });

  it("builds local and remote participant tiles with muted, host, and screen-share state", () => {
    const fakeStream = {} as MediaStream;
    const remoteStreams = new Map<number, MediaStream>([[2, fakeStream]]);

    const { tiles, screenShareTile } = buildRoomTiles({
      selfPeer: {
        participant_id: 1,
        display_name: "Alice Host",
        is_host: true,
        audio_enabled: false,
        video_enabled: true,
        screen_sharing: false,
      },
      fallbackDisplayName: "Guest",
      fallbackIsHost: false,
      localStream: fakeStream,
      isAudioEnabled: false,
      isVideoEnabled: true,
      isScreenSharing: false,
      peers: [
        {
          participant_id: 2,
          display_name: "Bob Presenter",
          is_host: false,
          audio_enabled: true,
          video_enabled: true,
          screen_sharing: true,
          iceConnectionState: "connected",
        },
        {
          participant_id: 3,
          display_name: "Carol Audio",
          is_host: false,
          audio_enabled: false,
          video_enabled: false,
          screen_sharing: false,
          iceConnectionState: "connecting",
        },
      ],
      remoteStreams,
    });

    assert.equal(tiles.length, 3);
    assert.equal(tiles[0]?.isLocal, true);
    assert.equal(tiles[0]?.isHost, true);
    assert.equal(tiles[0]?.isAudioEnabled, false);
    assert.equal(tiles[1]?.isScreenSharing, true);
    assert.equal(tiles[2]?.stream, null);
    assert.equal(screenShareTile?.participantId, 2);
  });
});

describe("Host endMeetingForAll lifecycle", () => {
  it("prevents guests from ending a meeting and clears host/participant tokens when host ends", async () => {
    installMockSessionStorage();
    setSessionHostToken("123-456-7890", "host-tok-abc");
    setSessionParticipantToken("123-456-7890", "part-tok-xyz");

    const guestEngine = new WebRTCRoomEngine({
      meetingCode: "123-456-7890",
      credentials: {
        participantId: 2,
        displayName: "Guest",
        role: "participant",
        participantToken: "part-tok-xyz",
        hostToken: null,
        muteMic: true,
        turnOffCamera: true,
      },
      onStateChange: () => {},
    });

    const guestAttempt = await guestEngine.endMeetingForAll();
    assert.equal(guestAttempt.ok, false);
    assert.match(guestAttempt.message ?? "", /only the meeting host/i);

    let restEndToken: string | null = null;
    globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
      restEndToken = new Headers(init?.headers).get("X-Host-Token");
      return new Response(
        JSON.stringify({
          id: 1,
          meeting_code: "123-456-7890",
          title: "Room Sync",
          description: null,
          scheduled_at: "2026-12-13T10:00:00Z",
          duration_minutes: 30,
          status: "ended",
          host_name: "Host",
          created_at: "2026-12-13T09:50:00Z",
          started_at: "2026-12-13T10:00:00Z",
          ended_at: "2026-12-13T10:15:00Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const hostEngine = new WebRTCRoomEngine({
      meetingCode: "123-456-7890",
      credentials: {
        participantId: 1,
        displayName: "Host",
        role: "host",
        participantToken: "part-tok-xyz",
        hostToken: "host-tok-abc",
        muteMic: true,
        turnOffCamera: true,
      },
      onStateChange: () => {},
    });

    const hostAttempt = await hostEngine.endMeetingForAll();
    assert.equal(hostAttempt.ok, true);
    assert.equal(restEndToken, "host-tok-abc");
    assert.equal(getSessionHostToken("123-456-7890"), null);
    assert.equal(getSessionParticipantToken("123-456-7890"), null);
    hostEngine.dispose();
  });
});
