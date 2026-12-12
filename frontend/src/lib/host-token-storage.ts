import { normalizeMeetingCode } from "./meeting-utils.ts";

const HOST_TOKEN_PREFIX = "zoom_clone_host_token_";

function getStorageKey(meetingCode: string): string {
  return `${HOST_TOKEN_PREFIX}${normalizeMeetingCode(meetingCode)}`;
}

export function getSessionHostToken(meetingCode: string): string | null {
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

export function setSessionHostToken(meetingCode: string, hostToken: string): void {
  if (typeof window === "undefined" || !hostToken.trim()) {
    return;
  }
  try {
    window.sessionStorage.setItem(getStorageKey(meetingCode), hostToken);
  } catch {
    // Ignore sessionStorage restrictions in private/sandboxed contexts
  }
}

export function clearSessionHostToken(meetingCode: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(getStorageKey(meetingCode));
  } catch {
    // Ignore sessionStorage restrictions
  }
}
