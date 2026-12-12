import type { MeetingSummary } from "@/types/meeting";
import { ApiError, endMeeting, joinMeeting } from "./api.ts";
import {
  clearSessionHostToken,
  getSessionHostToken,
} from "./host-token-storage.ts";

export interface MeetingActionResult {
  ok: boolean;
  message: string;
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
    await joinMeeting(
      meeting.meetingCode,
      { display_name: meeting.hostName },
      hostToken,
    );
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
