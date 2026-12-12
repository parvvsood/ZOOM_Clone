import { normalizeMeetingCode } from "./meeting-utils.ts";

const PARTICIPANT_TOKEN_PREFIX = "zoom_clone_participant_token_";

function getStorageKey(meetingCode: string): string {
  return `${PARTICIPANT_TOKEN_PREFIX}${normalizeMeetingCode(meetingCode)}`;
}

export function getSessionParticipantToken(meetingCode: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const token = window.sessionStorage.getItem(getStorageKey(meetingCode));
    return token && token.trim().length > 0 ? token : null;
  } catch {
    return null;
  }
}

export function setSessionParticipantToken(
  meetingCode: string,
  participantToken: string,
): void {
  if (typeof window === "undefined" || !participantToken.trim()) {
    return;
  }
  try {
    window.sessionStorage.setItem(getStorageKey(meetingCode), participantToken);
  } catch {
    // Ignore sessionStorage restrictions in private/sandboxed contexts
  }
}

export function clearSessionParticipantToken(meetingCode: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(getStorageKey(meetingCode));
  } catch {
    // Ignore sessionStorage restrictions
  }
}
