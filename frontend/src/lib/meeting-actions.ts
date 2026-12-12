import {
  type MeetingJoinResult,
  type MeetingSummary,
  mapMeetingRecordToSummary,
} from "../types/meeting.ts";
import {
  ApiError,
  createMeeting,
  endMeeting,
  getMeeting,
  joinMeeting,
} from "./api.ts";
import {
  clearSessionHostToken,
  getSessionHostToken,
  setSessionHostToken,
} from "./host-token-storage.ts";
import {
  clearSessionParticipantToken,
  setSessionParticipantToken,
} from "./participant-token-storage.ts";
import {
  type ValidatedScheduleMeeting,
  normalizeMeetingCode,
  validateDisplayName,
} from "./meeting-utils.ts";

export interface MeetingActionResult {
  ok: boolean;
  message: string;
}

export type InstantMeetingResult =
  | { ok: true; meetingCode: string; meeting: MeetingSummary }
  | { ok: false; message: string };

export type ScheduleMeetingActionResult =
  | { ok: true; meetingCode: string; title: string; meeting: MeetingSummary }
  | { ok: false; message: string };

export type PreJoinResult =
  | { ok: true; data: MeetingJoinResult }
  | { ok: false; status?: number; message: string };

export type LookupMeetingResult =
  | { ok: true; meeting: MeetingSummary }
  | { ok: false; status?: number; message: string };

export async function createInstantMeetingAction(
  hostName = "Guest Host",
): Promise<InstantMeetingResult> {
  const validName = validateDisplayName(hostName);
  const safeHostName = validName.ok ? validName.value : "Guest Host";

  try {
    const created = await createMeeting({
      is_instant: true,
      title: "Instant Meeting",
      duration_minutes: 30,
      host_name: safeHostName,
    });
    setSessionHostToken(created.meeting_code, created.host_token);
    return {
      ok: true,
      meetingCode: created.meeting_code,
      meeting: mapMeetingRecordToSummary(created),
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Unable to create an instant meeting. Please try again.";
    return { ok: false, message };
  }
}

export async function scheduleMeetingAction(
  payload: ValidatedScheduleMeeting,
  hostName = "Guest Host",
): Promise<ScheduleMeetingActionResult> {
  const validName = validateDisplayName(hostName);
  const safeHostName = validName.ok ? validName.value : "Guest Host";

  try {
    const created = await createMeeting({
      is_instant: false,
      title: payload.title,
      description: payload.description ? payload.description : null,
      scheduled_at: payload.scheduledAtIso,
      duration_minutes: payload.durationMinutes,
      host_name: safeHostName,
    });
    setSessionHostToken(created.meeting_code, created.host_token);
    return {
      ok: true,
      meetingCode: created.meeting_code,
      title: created.title,
      meeting: mapMeetingRecordToSummary(created),
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Unable to schedule meeting. Please try again.";
    return { ok: false, message };
  }
}

export async function verifyMeetingForJoinAction(
  rawCode: string,
): Promise<LookupMeetingResult> {
  const normalizedCode = normalizeMeetingCode(rawCode);
  try {
    const detail = await getMeeting(normalizedCode);
    if (detail.status === "ended") {
      return {
        ok: false,
        status: 400,
        message: "This meeting has already ended and cannot be joined.",
      };
    }
    return {
      ok: true,
      meeting: mapMeetingRecordToSummary(detail),
    };
  } catch (error) {
    if (error instanceof ApiError) {
      return { ok: false, status: error.status, message: error.message };
    }
    return {
      ok: false,
      message: "Unable to verify meeting availability. Please try again.",
    };
  }
}

export async function submitPreJoinAction(
  rawCode: string,
  rawDisplayName: string,
): Promise<PreJoinResult> {
  const nameCheck = validateDisplayName(rawDisplayName);
  if (!nameCheck.ok) {
    return { ok: false, message: nameCheck.error };
  }

  const normalizedCode = normalizeMeetingCode(rawCode);
  const hostToken = getSessionHostToken(normalizedCode);

  try {
    const joined = await joinMeeting(
      normalizedCode,
      { display_name: nameCheck.value },
      hostToken ?? undefined,
    );
    if (joined.participant_token) {
      setSessionParticipantToken(joined.meeting_code, joined.participant_token);
    }
    return { ok: true, data: joined };
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        status: error.status,
        message: error.message,
      };
    }
    return {
      ok: false,
      message: "Unable to join the meeting. Please try again.",
    };
  }
}

export async function startScheduledMeetingAction(
  meeting: MeetingSummary,
): Promise<MeetingActionResult> {
  const hostToken = getSessionHostToken(meeting.meetingCode);
  if (!hostToken) {
    return {
      ok: false,
      message: `Host authorization required: no host token for meeting ${meeting.meetingCode} is stored in this browser session.`,
    };
  }

  try {
    const started = await joinMeeting(
      meeting.meetingCode,
      { display_name: meeting.hostName },
      hostToken,
    );
    if (started.participant_token) {
      setSessionParticipantToken(started.meeting_code, started.participant_token);
    }
    return {
      ok: true,
      message: `Meeting "${meeting.title}" (${meeting.meetingCode}) is now active.`,
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Failed to start meeting. Please try again.";
    return { ok: false, message };
  }
}

export async function endHostedMeetingAction(
  meeting: MeetingSummary,
): Promise<MeetingActionResult> {
  const hostToken = getSessionHostToken(meeting.meetingCode);
  if (!hostToken) {
    return {
      ok: false,
      message: `Host authorization required: no host token for meeting ${meeting.meetingCode} is stored in this browser session.`,
    };
  }

  try {
    await endMeeting(meeting.meetingCode, hostToken);
    clearSessionHostToken(meeting.meetingCode);
    clearSessionParticipantToken(meeting.meetingCode);
    return {
      ok: true,
      message: `Meeting "${meeting.title}" (${meeting.meetingCode}) has ended.`,
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : "Failed to end meeting. Please try again.";
    return { ok: false, message };
  }
}
