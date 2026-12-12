import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { mapMeetingRecordToSummary } from "../types/meeting.ts";
import { copyTextToClipboard } from "./clipboard.ts";
import {
  clearSessionHostToken,
  getSessionHostToken,
  setSessionHostToken,
} from "./host-token-storage.ts";
import { buildJoinInviteUrl } from "./meeting-utils.ts";

const originalWindow = globalThis.window;
const originalNavigator = globalThis.navigator;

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

    const result = await copyTextToClipboard("http://localhost:3000/join/842-910-3574");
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

    setSessionHostToken("1234567890", "tok-secret");
    assert.equal(getSessionHostToken("123-456-7890"), "tok-secret");
    clearSessionHostToken("123-456-7890");
    assert.equal(getSessionHostToken("123-456-7890"), null);
    assert.equal(localStorageAccessed, false);
  });
});
