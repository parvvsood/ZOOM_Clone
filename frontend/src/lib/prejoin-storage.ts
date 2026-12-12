import type { ParticipantRole } from "@/types/meeting";
import { normalizeMeetingCode } from "./meeting-utils.ts";

const PREJOIN_PREFIX = "zoom_clone_prejoin_";

export interface PreJoinSessionState {
  displayName: string;
  muteMic: boolean;
  turnOffCamera: boolean;
  participantId?: number;
  role?: ParticipantRole;
}

function getPreJoinKey(meetingCode: string): string {
  return `${PREJOIN_PREFIX}${normalizeMeetingCode(meetingCode)}`;
}

export function getPreJoinState(meetingCode: string): PreJoinSessionState | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(getPreJoinKey(meetingCode));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PreJoinSessionState>;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return {
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : "",
      muteMic: Boolean(parsed.muteMic),
      turnOffCamera: Boolean(parsed.turnOffCamera),
      participantId:
        typeof parsed.participantId === "number" ? parsed.participantId : undefined,
      role:
        parsed.role === "host" || parsed.role === "participant"
          ? parsed.role
          : undefined,
    };
  } catch {
    return null;
  }
}

export function savePreJoinState(
  meetingCode: string,
  state: PreJoinSessionState,
): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(
      getPreJoinKey(meetingCode),
      JSON.stringify(state),
    );
  } catch {
    // Ignore sessionStorage restrictions
  }
}
