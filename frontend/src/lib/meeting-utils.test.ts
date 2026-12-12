import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatMeetingCode,
  getDefaultScheduleDateTime,
  parseMeetingInput,
  validateDisplayName,
  validateJoinMeetingForm,
  validateScheduleMeetingForm,
} from "./meeting-utils.ts";

describe("formatMeetingCode", () => {
  it("formats 10 digits into XXX-XXX-XXXX", () => {
    assert.equal(formatMeetingCode("1234567890"), "123-456-7890");
  });
});

describe("parseMeetingInput", () => {
  it("accepts formatted 10-digit IDs", () => {
    assert.deepEqual(parseMeetingInput("123-456-7890"), {
      ok: true,
      code: "123-456-7890",
    });
  });

  it("accepts unformatted 10-digit IDs and spaces", () => {
    assert.deepEqual(parseMeetingInput("1234567890"), {
      ok: true,
      code: "123-456-7890",
    });
    assert.deepEqual(parseMeetingInput(" 842 910 3574 "), {
      ok: true,
      code: "842-910-3574",
    });
  });

  it("accepts full /join/ and /room/ URLs with optional query parameters", () => {
    assert.deepEqual(
      parseMeetingInput("http://localhost:3000/join/123-456-7890"),
      { ok: true, code: "123-456-7890" },
    );
    assert.deepEqual(
      parseMeetingInput("https://zoom.example.com/room/1234567890/?pwd=abc"),
      { ok: true, code: "123-456-7890" },
    );
    assert.deepEqual(parseMeetingInput("/join/842-910-3574"), {
      ok: true,
      code: "842-910-3574",
    });
    assert.deepEqual(parseMeetingInput("zoom.example.com/room/5193047721"), {
      ok: true,
      code: "519-304-7721",
    });
  });

  it("rejects empty, wrong-length, alphabetic, and unsupported-path inputs", () => {
    assert.equal(parseMeetingInput("   ").ok, false);
    assert.equal(parseMeetingInput("123-456-789").ok, false);
    assert.equal(parseMeetingInput("12345678901").ok, false);
    assert.equal(parseMeetingInput("123-abc-7890").ok, false);
    assert.equal(
      parseMeetingInput("https://example.com/settings/123-456-7890").ok,
      false,
    );
  });
});

describe("validateDisplayName", () => {
  it("trims valid names and rejects short, empty, or overlong names", () => {
    assert.deepEqual(validateDisplayName("  Alex Rivera  "), {
      ok: true,
      value: "Alex Rivera",
    });
    assert.equal(validateDisplayName("   ").ok, false);
    assert.equal(validateDisplayName(" A ").ok, false);
    assert.equal(validateDisplayName("A".repeat(51)).ok, false);
  });
});

describe("validateJoinMeetingForm", () => {
  it("normalizes meeting code and display name while preserving media preferences", () => {
    const result = validateJoinMeetingForm({
      meetingInput: "https://localhost:3000/join/1234567890",
      displayName: "  Parv Sood ",
      muteMic: true,
      turnOffCamera: false,
    });

    assert.deepEqual(result, {
      ok: true,
      data: {
        meetingCode: "123-456-7890",
        displayName: "Parv Sood",
        muteMic: true,
        turnOffCamera: false,
      },
    });
  });

  it("returns inline errors for both fields when invalid", () => {
    const result = validateJoinMeetingForm({
      meetingInput: "invalid-id",
      displayName: "P",
      muteMic: false,
      turnOffCamera: false,
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.errors.meetingInput);
      assert.ok(result.errors.displayName);
    }
  });
});

describe("validateScheduleMeetingForm", () => {
  const fixedNow = new Date(2026, 11, 13, 10, 0, 0, 0);

  it("produces a valid future default date and time", () => {
    const defaults = getDefaultScheduleDateTime(fixedNow);
    const result = validateScheduleMeetingForm(
      {
        title: "Architecture Sync",
        description: "Discuss signaling",
        ...defaults,
      },
      fixedNow,
    );
    assert.equal(result.ok, true);
  });

  it("rejects missing title and past date/time", () => {
    const result = validateScheduleMeetingForm(
      {
        title: " ",
        description: "",
        date: "2026-12-13",
        startTime: "09:30",
        durationMinutes: 30,
      },
      fixedNow,
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.errors.title);
      assert.ok(result.errors.startTime);
    }
  });

  it("rejects non-existent calendar dates like Feb 31", () => {
    const result = validateScheduleMeetingForm(
      {
        title: "Design Review",
        description: "",
        date: "2027-02-31",
        startTime: "12:00",
        durationMinutes: 45,
      },
      fixedNow,
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.errors.date);
    }
  });
});
