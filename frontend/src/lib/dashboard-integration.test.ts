import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  type MeetingSummary,
  mapMeetingRecordToSummary,
} from "../types/meeting.ts";
import { copyTextToClipboard } from "./clipboard.ts";
import {
  clearSessionHostToken,
  getSessionHostToken,
  setSessionHostToken,
} from "./host-token-storage.ts";
import {
  endHostedMeetingAction,
  startScheduledMeetingAction,
} from "./meeting-actions.ts";
import { buildJoinInviteUrl } from "./meeting-utils.ts";

const originalWindow = globalThis.window;
const originalNavigator = globalThis.navigator;
const originalFetch = globalThis.fetch;

function installMockSessionStorage() {
  const sessionStore = new Map<string, string>();
  let localStorageAccessed = false;

  Object.defineProperty(globalThis, "window", {
    value: {
      sessionStorage: {
        getItem: (key: string) => sessionStore.get(key) ?? null,
        setItem: (key: string, val: string) => {
          sessionStore.set(key, val);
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

const SAMPLE_MEETING: MeetingSummary = {
  id: "42",
  meetingCode: "842-910-3574",
  title: "Live Architecture Review",
  scheduledAt: "2026-12-13T10:00:00Z",
  durationMinutes: 45,
  status: "scheduled",
  hostName: "Parv Sood",
};

afterEach(() => {
  Object.defineProperty(globalThis, "window", {
    value: originalWindow,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "navigator", {
    value: originalNavigator,
    configurable: true,
    writable: true,
  });
  globalThis.fetch = originalFetch;
});

describe("API-to-dashboard mapping and invite URL builder", () => {
  it("maps backend MeetingRecord to MeetingSummary without token fields", () => {
    const summary = mapMeetingRecordToSummary({
      id: 42,
      meeting_code: "842-910-3574",
      title: "Live Architecture Review",
      description: null,
      scheduled_at: "2026-12-13T10:00:00Z",
      duration_minutes: 45,
      status: "active",
      host_name: "Parv Sood",
      created_at: "2026-12-13T09:50:00Z",
      started_at: "2026-12-13T10:00:00Z",
      ended_at: null,
    });

    assert.deepEqual(summary, {
      id: "42",
      meetingCode: "842-910-3574",
      title: "Live Architecture Review",
      description: undefined,
      scheduledAt: "2026-12-13T10:00:00Z",
      durationMinutes: 45,
      status: "active",
      hostName: "Parv Sood",
      startedAt: "2026-12-13T10:00:00Z",
      endedAt: undefined,
    });
  });

  it("constructs normalized /join/{code} invite URLs from origin", () => {
    assert.equal(
      buildJoinInviteUrl("8429103574", "http://localhost:3000/"),
      "http://localhost:3000/join/842-910-3574",
    );
    assert.equal(
      buildJoinInviteUrl("123-456-7890", "https://zoom.example.com"),
      "https://zoom.example.com/join/123-456-7890",
    );
  });
});

describe("copyTextToClipboard", () => {
  it("returns ok=true when clipboard writeText resolves", async () => {
    let copiedText = "";
    Object.defineProperty(globalThis, "navigator", {
      value: {
        clipboard: {
          writeText: async (text: string) => {
            copiedText = text;
          },
        },
      },
      configurable: true,
    });

    const result = await copyTextToClipboard(
      "http://localhost:3000/join/842-910-3574",
    );
    assert.deepEqual(result, { ok: true });
    assert.equal(copiedText, "http://localhost:3000/join/842-910-3574");
  });

  it("returns ok=false when clipboard rejects or is unavailable", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {
        clipboard: {
          writeText: async () => {
            throw new Error("Permission denied");
          },
        },
      },
      configurable: true,
    });

    assert.deepEqual(await copyTextToClipboard("abc"), { ok: false });

    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });
    assert.deepEqual(await copyTextToClipboard("abc"), { ok: false });
  });
});

describe("host-token-storage", () => {
  it("stores and clears tokens only in sessionStorage and never in localStorage", () => {
    const { wasLocalStorageAccessed } = installMockSessionStorage();

    setSessionHostToken("1234567890", "tok-secret");
    assert.equal(getSessionHostToken("123-456-7890"), "tok-secret");
    clearSessionHostToken("123-456-7890");
    assert.equal(getSessionHostToken("123-456-7890"), null);
    assert.equal(wasLocalStorageAccessed(), false);
  });
});

describe("host meeting action handlers", () => {
  it("blocks Start and End requests cleanly without calling fetch when session host token is missing", async () => {
    installMockSessionStorage();
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response("{}", { status: 500 });
    };

    const startRes = await startScheduledMeetingAction(SAMPLE_MEETING);
    assert.equal(startRes.ok, false);
    assert.match(startRes.message, /Host authorization required/i);

    const endRes = await endHostedMeetingAction(SAMPLE_MEETING);
    assert.equal(endRes.ok, false);
    assert.match(endRes.message, /Host authorization required/i);
    assert.equal(fetchCalls, 0);
  });

  it("calls host join for Start and keeps token until End succeeds", async () => {
    installMockSessionStorage();
    setSessionHostToken("842-910-3574", "valid-host-tok");

    const calls: Array<{ url: string; method: string; token: string | null }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        token: new Headers(init?.headers).get("X-Host-Token"),
      });

      if (String(input).endsWith("/join")) {
        return new Response(
          JSON.stringify({
            participant_id: 1,
            meeting_code: "842-910-3574",
            display_name: "Parv Sood",
            role: "host",
            joined_at: "2026-12-13T10:00:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          id: 42,
          meeting_code: "842-910-3574",
          title: "Live Architecture Review",
          description: null,
          scheduled_at: "2026-12-13T10:00:00Z",
          duration_minutes: 45,
          status: "ended",
          host_name: "Parv Sood",
          created_at: "2026-12-13T09:50:00Z",
          started_at: "2026-12-13T10:00:00Z",
          ended_at: "2026-12-13T10:05:00Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const startRes = await startScheduledMeetingAction(SAMPLE_MEETING);
    assert.equal(startRes.ok, true);
    assert.equal(getSessionHostToken("842-910-3574"), "valid-host-tok");

    const endRes = await endHostedMeetingAction(SAMPLE_MEETING);
    assert.equal(endRes.ok, true);
    assert.equal(getSessionHostToken("842-910-3574"), null);

    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "http://localhost:8000/api/meetings/842-910-3574/join");
    assert.equal(calls[0].token, "valid-host-tok");
    assert.equal(calls[1].url, "http://localhost:8000/api/meetings/842-910-3574/end");
    assert.equal(calls[1].token, "valid-host-tok");
  });

  it("preserves host token and returns backend error when End fails with 403", async () => {
    installMockSessionStorage();
    setSessionHostToken("842-910-3574", "stale-tok");

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ detail: "Invalid host authorization token." }),
        { status: 403, headers: { "content-type": "application/json" } },
      );

    const endRes = await endHostedMeetingAction(SAMPLE_MEETING);
    assert.equal(endRes.ok, false);
    assert.equal(endRes.message, "Invalid host authorization token.");
    assert.equal(getSessionHostToken("842-910-3574"), "stale-tok");
  });
});
