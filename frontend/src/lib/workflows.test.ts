import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { getSessionHostToken, setSessionHostToken } from "./host-token-storage.ts";
import { getSessionParticipantToken } from "./participant-token-storage.ts";
import {
  acquireMediaWithFallback,
  classifyMediaError,
  stopMediaStream,
} from "./media-devices.ts";
import {
  createInstantMeetingAction,
  scheduleMeetingAction,
  submitPreJoinAction,
  verifyMeetingForJoinAction,
} from "./meeting-actions.ts";
import { getPreJoinState, savePreJoinState } from "./prejoin-storage.ts";

const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;

function installMockWindowStorage() {
  const sessionStore = new Map<string, string>();
  let localStorageAccessed = false;

  Object.defineProperty(globalThis, "window", {
    value: {
      sessionStorage: {
        getItem: (key: string) => sessionStore.get(key) ?? null,
        setItem: (key: string, value: string) => {
          sessionStore.set(key, value);
        },
        removeItem: (key: string) => {
          sessionStore.delete(key);
        },
      },
      localStorage: {
        getItem: () => {
          localStorageAccessed = true;
          return null;
        },
        setItem: () => {
          localStorageAccessed = true;
        },
      },
    },
    configurable: true,
  });

  return {
    sessionStore,
    wasLocalStorageAccessed: () => localStorageAccessed,
  };
}

function createFakeStream(options: { audioTracks?: number; videoTracks?: number }) {
  const stoppedIds: string[] = [];
  const audio = Array.from({ length: options.audioTracks ?? 0 }, (_, idx) => ({
    kind: "audio",
    id: `audio-${idx}`,
    enabled: true,
    stop: () => {
      stoppedIds.push(`audio-${idx}`);
    },
  }));
  const video = Array.from({ length: options.videoTracks ?? 0 }, (_, idx) => ({
    kind: "video",
    id: `video-${idx}`,
    enabled: true,
    stop: () => {
      stoppedIds.push(`video-${idx}`);
    },
  }));
  const all = [...audio, ...video];

  const stream = {
    getAudioTracks: () => audio,
    getVideoTracks: () => video,
    getTracks: () => all,
  } as unknown as MediaStream;

  return { stream, stoppedIds };
}

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    value: originalWindow,
    configurable: true,
    writable: true,
  });
  globalThis.fetch = originalFetch;
});

describe("Issue #9 meeting workflow actions", () => {
  it("creates an instant meeting, stores host token in sessionStorage only, and returns code", async () => {
    const { wasLocalStorageAccessed } = installMockWindowStorage();
    let capturedBody: Record<string, unknown> | null = null;

    globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: 101,
          meeting_code: "314-159-2653",
          title: "Instant Meeting",
          description: null,
          scheduled_at: null,
          duration_minutes: 30,
          status: "active",
          host_name: "Alice Host",
          created_at: "2026-12-13T10:00:00Z",
          started_at: "2026-12-13T10:00:00Z",
          ended_at: null,
          host_token: "secret-instant-token-abc",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const result = await createInstantMeetingAction("Alice Host");

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.meetingCode, "314-159-2653");
      assert.equal(result.meeting.status, "active");
    }
    assert.deepEqual(capturedBody, {
      is_instant: true,
      title: "Instant Meeting",
      duration_minutes: 30,
      host_name: "Alice Host",
    });
    assert.equal(
      getSessionHostToken("314-159-2653"),
      "secret-instant-token-abc",
    );
    assert.equal(wasLocalStorageAccessed(), false);
  });

  it("schedules a meeting, stores host token in sessionStorage, and returns summary data", async () => {
    const { wasLocalStorageAccessed } = installMockWindowStorage();
    let capturedBody: Record<string, unknown> | null = null;

    globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: 102,
          meeting_code: "271-828-1828",
          title: "Architecture Sync",
          description: "Discuss signaling protocol",
          scheduled_at: "2026-12-20T15:30:00Z",
          duration_minutes: 45,
          status: "scheduled",
          host_name: "Guest Host",
          created_at: "2026-12-13T10:00:00Z",
          started_at: null,
          ended_at: null,
          host_token: "secret-scheduled-token-xyz",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const result = await scheduleMeetingAction({
      title: "Architecture Sync",
      description: "Discuss signaling protocol",
      date: "2026-12-20",
      startTime: "15:30",
      durationMinutes: 45,
      scheduledAtIso: "2026-12-20T15:30:00.000Z",
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.meetingCode, "271-828-1828");
      assert.equal(result.title, "Architecture Sync");
      assert.equal(result.meeting.status, "scheduled");
    }
    assert.deepEqual(capturedBody, {
      is_instant: false,
      title: "Architecture Sync",
      description: "Discuss signaling protocol",
      scheduled_at: "2026-12-20T15:30:00.000Z",
      duration_minutes: 45,
      host_name: "Guest Host",
    });
    assert.equal(
      getSessionHostToken("271-828-1828"),
      "secret-scheduled-token-xyz",
    );
    assert.equal(wasLocalStorageAccessed(), false);
  });

  it("verifies valid, ended, and missing meeting codes without sending host tokens", async () => {
    installMockWindowStorage();
    setSessionHostToken("111-222-3333", "should-not-be-sent-on-get");
    const capturedHeaders: Headers[] = [];
    let requestedUrl = "";

    globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
      requestedUrl = String(input);
      capturedHeaders.push(new Headers(init?.headers));
      if (requestedUrl.endsWith("/111-222-3333")) {
        return new Response(
          JSON.stringify({
            id: 1,
            meeting_code: "111-222-3333",
            title: "Active Sync",
            description: null,
            scheduled_at: null,
            duration_minutes: 30,
            status: "active",
            host_name: "Host",
            created_at: "2026-12-13T10:00:00Z",
            started_at: "2026-12-13T10:00:00Z",
            ended_at: null,
            participants: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (requestedUrl.endsWith("/444-555-6666")) {
        return new Response(
          JSON.stringify({
            id: 2,
            meeting_code: "444-555-6666",
            title: "Ended Sync",
            description: null,
            scheduled_at: null,
            duration_minutes: 30,
            status: "ended",
            host_name: "Host",
            created_at: "2026-12-13T08:00:00Z",
            started_at: "2026-12-13T08:00:00Z",
            ended_at: "2026-12-13T08:30:00Z",
            participants: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ detail: "Meeting not found." }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const valid = await verifyMeetingForJoinAction("1112223333");
    assert.equal(valid.ok, true);
    assert.match(requestedUrl, /\/api\/meetings\/111-222-3333$/);
    assert.equal(capturedHeaders[0]?.get("X-Host-Token"), null);

    const ended = await verifyMeetingForJoinAction("444-555-6666");
    assert.deepEqual(ended, {
      ok: false,
      status: 400,
      message: "This meeting has already ended and cannot be joined.",
    });

    const missing = await verifyMeetingForJoinAction("999-999-9999");
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.status, 404);
      assert.equal(missing.message, "Meeting not found.");
    }
  });

  it("rejects blank display names before calling pre-join API", async () => {
    installMockWindowStorage();
    let fetchCalled = false;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    const result = await submitPreJoinAction("111-222-3333", "   ");
    assert.equal(result.ok, false);
    assert.equal(fetchCalled, false);
    if (!result.ok) {
      assert.match(result.message, /display name/i);
    }
  });

  it("submits host join with X-Host-Token, guest join without X-Host-Token, and stores participant_token in sessionStorage only", async () => {
    const { wasLocalStorageAccessed } = installMockWindowStorage();
    setSessionHostToken("555-666-7777", "host-secret-999");

    const recordedHeaders: Array<string | null> = [];
    globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const token = headers.get("X-Host-Token");
      recordedHeaders.push(token);

      return new Response(
        JSON.stringify({
          participant_id: token ? 1 : 2,
          meeting_code: token ? "555-666-7777" : "888-999-0000",
          display_name: token ? "Alice Host" : "Bob Guest",
          role: token ? "host" : "participant",
          joined_at: "2026-12-13T10:05:00Z",
          participant_token: token ? "ws-host-participant-tok" : "ws-guest-participant-tok",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const hostResult = await submitPreJoinAction("5556667777", "  Alice Host  ");
    assert.equal(hostResult.ok, true);
    if (hostResult.ok) {
      assert.equal(hostResult.data.role, "host");
      assert.equal(hostResult.data.participant_id, 1);
      assert.equal(hostResult.data.participant_token, "ws-host-participant-tok");
    }
    assert.equal(
      getSessionParticipantToken("555-666-7777"),
      "ws-host-participant-tok",
    );

    const guestResult = await submitPreJoinAction("8889990000", "Bob Guest");
    assert.equal(guestResult.ok, true);
    if (guestResult.ok) {
      assert.equal(guestResult.data.role, "participant");
      assert.equal(guestResult.data.participant_id, 2);
      assert.equal(guestResult.data.participant_token, "ws-guest-participant-tok");
    }
    assert.equal(
      getSessionParticipantToken("888-999-0000"),
      "ws-guest-participant-tok",
    );

    assert.deepEqual(recordedHeaders, ["host-secret-999", null]);
    assert.equal(wasLocalStorageAccessed(), false);
  });

  it("surfaces 400, 403, 404, and network failures cleanly on pre-join", async () => {
    installMockWindowStorage();

    for (const [status, detail] of [
      [400, "Cannot join an ended meeting."],
      [403, "Invalid host token."],
      [404, "Meeting not found."],
    ] as const) {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ detail }), {
          status,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch;

      const res = await submitPreJoinAction("123-456-7890", "Parv");
      assert.deepEqual(res, { ok: false, status, message: detail });
    }

    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;

    const netErr = await submitPreJoinAction("123-456-7890", "Parv");
    assert.equal(netErr.ok, false);
    if (!netErr.ok) {
      assert.match(netErr.message, /reach the meetings server/i);
    }
  });
});

describe("Media preview, permission-denial fallback, and track cleanup", () => {
  it("acquires audio+video when permitted", async () => {
    const fake = createFakeStream({ audioTracks: 1, videoTracks: 1 });
    const res = await acquireMediaWithFallback(
      { wantAudio: true, wantVideo: true },
      { getUserMedia: async () => fake.stream },
    );

    assert.equal(res.mode, "audio-video");
    assert.equal(res.audioEnabled, true);
    assert.equal(res.videoEnabled, true);
    assert.equal(res.error, null);
    assert.equal(res.stream, fake.stream);
  });

  it("falls back to audio-only when camera/AV permission is denied but microphone succeeds", async () => {
    const audioOnly = createFakeStream({ audioTracks: 1, videoTracks: 0 });
    let calls = 0;

    const res = await acquireMediaWithFallback(
      { wantAudio: true, wantVideo: true },
      {
        getUserMedia: async (constraints) => {
          calls += 1;
          if (constraints.video) {
            const err = new Error("Permission denied");
            err.name = "NotAllowedError";
            throw err;
          }
          return audioOnly.stream;
        },
      },
    );

    assert.equal(calls, 2);
    assert.equal(res.mode, "audio-only");
    assert.equal(res.audioEnabled, true);
    assert.equal(res.videoEnabled, false);
    assert.match(res.notice ?? "", /audio-only fallback/i);
  });

  it("falls back to listen-only when both camera and mic permissions are denied", async () => {
    const res = await acquireMediaWithFallback(
      { wantAudio: true, wantVideo: true },
      {
        getUserMedia: async () => {
          const err = new Error("Permission denied");
          err.name = "NotAllowedError";
          throw err;
        },
      },
    );

    assert.equal(res.mode, "listen-only");
    assert.equal(res.audioEnabled, false);
    assert.equal(res.videoEnabled, false);
    assert.equal(res.stream, null);
    assert.match(res.notice ?? "", /listen-only mode/i);
    assert.equal(classifyMediaError(res.error), "Unable to access your camera or microphone.");
  });

  it("enters listen-only without requesting devices when both toggles are off", async () => {
    let called = false;
    const res = await acquireMediaWithFallback(
      { wantAudio: false, wantVideo: false },
      {
        getUserMedia: async () => {
          called = true;
          return createFakeStream({ audioTracks: 1 }).stream;
        },
      },
    );

    assert.equal(called, false);
    assert.equal(res.mode, "listen-only");
    assert.equal(res.error, null);
  });

  it("stops every audio and video track during media cleanup", () => {
    const fake = createFakeStream({ audioTracks: 1, videoTracks: 1 });
    stopMediaStream(fake.stream);
    assert.deepEqual(fake.stoppedIds, ["audio-0", "video-0"]);
  });
});

describe("Pre-join session storage", () => {
  it("persists and restores pre-join state keyed by normalized meeting code", () => {
    const { wasLocalStorageAccessed } = installMockWindowStorage();

    savePreJoinState("1234567890", {
      displayName: "Parv Sood",
      muteMic: true,
      turnOffCamera: false,
      participantId: 7,
      role: "host",
    });

    const restored = getPreJoinState("123-456-7890");
    assert.deepEqual(restored, {
      displayName: "Parv Sood",
      muteMic: true,
      turnOffCamera: false,
      participantId: 7,
      role: "host",
    });
    assert.equal(getPreJoinState("999-999-9999"), null);
    assert.equal(wasLocalStorageAccessed(), false);
  });
});
