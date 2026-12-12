import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  ApiError,
  createMeeting,
  endMeeting,
  getMeeting,
  getMeetings,
  joinMeeting,
  updateMeeting,
} from "./api.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("API client wrappers", () => {
  it("fetches upcoming and recent meetings without sending host token", async () => {
    let capturedUrl = "";
    let capturedHeaders: Headers | undefined;

    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = new Headers(init?.headers);
      return mockJsonResponse({
        upcoming: [
          {
            id: 1,
            meeting_code: "123-456-7890",
            title: "Standup",
            description: null,
            scheduled_at: "2026-12-14T10:00:00Z",
            duration_minutes: 30,
            status: "scheduled",
            host_name: "Parv",
            created_at: "2026-12-13T03:00:00Z",
            started_at: null,
            ended_at: null,
          },
        ],
        recent: [],
      });
    };

    const result = await getMeetings();
    assert.equal(capturedUrl, "http://localhost:8000/api/meetings");
    assert.equal(capturedHeaders?.get("X-Host-Token"), null);
    assert.equal(result.upcoming.length, 1);
    assert.equal(result.upcoming[0].meeting_code, "123-456-7890");
  });

  it("normalizes meeting code on getMeeting", async () => {
    let capturedUrl = "";
    globalThis.fetch = async (input) => {
      capturedUrl = String(input);
      return mockJsonResponse({
        id: 2,
        meeting_code: "123-456-7890",
        title: "Details",
        description: null,
        scheduled_at: "2026-12-14T10:00:00Z",
        duration_minutes: 30,
        status: "scheduled",
        host_name: "Parv",
        created_at: "2026-12-13T03:00:00Z",
        started_at: null,
        ended_at: null,
        participants: [],
      });
    };

    const detail = await getMeeting("1234567890");
    assert.equal(capturedUrl, "http://localhost:8000/api/meetings/123-456-7890");
    assert.deepEqual(detail.participants, []);
  });

  it("sends POST /api/meetings and PATCH /api/meetings/{code} with X-Host-Token", async () => {
    const calls: Array<{ url: string; method: string; token: string | null }> = [];

    globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        token: headers.get("X-Host-Token"),
      });

      if (init?.method === "POST" && String(input).endsWith("/api/meetings")) {
        return mockJsonResponse(
          {
            id: 3,
            meeting_code: "555-666-7777",
            title: "Created",
            description: null,
            scheduled_at: "2026-12-14T10:00:00Z",
            duration_minutes: 45,
            status: "scheduled",
            host_name: "Parv",
            created_at: "2026-12-13T03:00:00Z",
            started_at: null,
            ended_at: null,
            host_token: "secret-host-token",
          },
          201,
        );
      }

      return mockJsonResponse({
        id: 3,
        meeting_code: "555-666-7777",
        title: "Updated",
        description: null,
        scheduled_at: "2026-12-14T11:00:00Z",
        duration_minutes: 60,
        status: "scheduled",
        host_name: "Parv",
        created_at: "2026-12-13T03:00:00Z",
        started_at: null,
        ended_at: null,
      });
    };

    const created = await createMeeting({
      is_instant: false,
      title: "Created",
      scheduled_at: "2026-12-14T10:00:00Z",
      duration_minutes: 45,
      host_name: "Parv",
    });
    assert.equal(created.host_token, "secret-host-token");

    const updated = await updateMeeting(
      "5556667777",
      { title: "Updated", duration_minutes: 60 },
      "secret-host-token",
    );
    assert.equal(updated.title, "Updated");

    assert.equal(calls[0].token, null);
    assert.equal(calls[1].method, "PATCH");
    assert.equal(calls[1].url, "http://localhost:8000/api/meetings/555-666-7777");
    assert.equal(calls[1].token, "secret-host-token");
  });

  it("sends X-Host-Token only when provided on joinMeeting and always on endMeeting", async () => {
    const tokens: Array<string | null> = [];
    globalThis.fetch = async (input, init) => {
      tokens.push(new Headers(init?.headers).get("X-Host-Token"));
      if (String(input).endsWith("/end")) {
        return mockJsonResponse({
          id: 4,
          meeting_code: "111-222-3333",
          title: "Ended",
          description: null,
          scheduled_at: "2026-12-14T10:00:00Z",
          duration_minutes: 30,
          status: "ended",
          host_name: "Parv",
          created_at: "2026-12-13T03:00:00Z",
          started_at: "2026-12-13T03:05:00Z",
          ended_at: "2026-12-13T03:10:00Z",
        });
      }
      return mockJsonResponse({
        participant_id: 10,
        meeting_code: "111-222-3333",
        display_name: "Guest",
        role: "participant",
        joined_at: "2026-12-13T03:05:00Z",
      });
    };

    await joinMeeting("111-222-3333", { display_name: "Guest" });
    await joinMeeting("111-222-3333", { display_name: "Host" }, "tok-123");
    await endMeeting("111-222-3333", "tok-123");

    assert.deepEqual(tokens, [null, "tok-123", "tok-123"]);
  });
});

describe("API error and edge-case handling", () => {
  it("parses FastAPI 422 validation errors into readable ApiError messages", async () => {
    globalThis.fetch = async () =>
      mockJsonResponse(
        {
          detail: [
            {
              loc: ["body", "title"],
              msg: "String should have at least 2 characters",
              type: "string_too_short",
            },
          ],
        },
        422,
      );

    await assert.rejects(
      () =>
        createMeeting({
          title: "A",
          host_name: "Parv",
          is_instant: true,
        }),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 422);
        assert.match(err.message, /title: String should have at least 2 characters/);
        return true;
      },
    );
  });

  it("handles 4xx/5xx errors and non-JSON error responses cleanly", async () => {
    globalThis.fetch = async () =>
      mockJsonResponse({ detail: "Invalid host authorization token." }, 403);

    await assert.rejects(
      () => endMeeting("123-456-7890", "bad-token"),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 403);
        assert.equal(err.message, "Invalid host authorization token.");
        return true;
      },
    );

    globalThis.fetch = async () =>
      new Response("Internal Server Error", {
        status: 500,
        headers: { "content-type": "text/plain" },
      });

    await assert.rejects(
      () => getMeetings(),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 500);
        assert.match(err.message, /unexpected error/i);
        return true;
      },
    );
  });

  it("maps network failures to ApiError with isNetworkError=true", async () => {
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };

    await assert.rejects(
      () => getMeetings(),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 0);
        assert.equal(err.isNetworkError, true);
        assert.match(err.message, /Unable to reach the meetings server/i);
        return true;
      },
    );
  });

  it("rejects unexpected JSON shapes from GET /api/meetings", async () => {
    globalThis.fetch = async () => mockJsonResponse({ items: [] }, 200);

    await assert.rejects(
      () => getMeetings(),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.match(err.message, /Unexpected meeting list format/i);
        return true;
      },
    );
  });
});
