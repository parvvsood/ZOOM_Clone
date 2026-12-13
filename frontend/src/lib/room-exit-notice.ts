const ROOM_EXIT_NOTICE_KEY = "zoom_clone_room_exit_notice";

export interface RoomExitNotice {
  meetingCode: string;
  reason: "kicked" | "meeting_ended";
  message: string;
  tone: "error" | "success";
}

export function setRoomExitNotice(notice: RoomExitNotice): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(ROOM_EXIT_NOTICE_KEY, JSON.stringify(notice));
  } catch {
    // Ignore sessionStorage restrictions
  }
}

export function getRoomExitNotice(): RoomExitNotice | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(ROOM_EXIT_NOTICE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<RoomExitNotice>;
    if (
      !parsed ||
      typeof parsed.message !== "string" ||
      typeof parsed.meetingCode !== "string" ||
      (parsed.reason !== "kicked" && parsed.reason !== "meeting_ended")
    ) {
      return null;
    }
    return {
      meetingCode: parsed.meetingCode,
      reason: parsed.reason,
      message: parsed.message,
      tone: parsed.tone === "success" ? "success" : "error",
    };
  } catch {
    return null;
  }
}

export function clearRoomExitNotice(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(ROOM_EXIT_NOTICE_KEY);
  } catch {
    // Ignore sessionStorage restrictions
  }
}
