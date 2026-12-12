export const DURATION_OPTIONS = [
  { value: 15, label: "15 minutes" },
  { value: 30, label: "30 minutes" },
  { value: 45, label: "45 minutes" },
  { value: 60, label: "1 hour" },
  { value: 90, label: "1 hour 30 minutes" },
  { value: 120, label: "2 hours" },
] as const;

export type ParseMeetingResult =
  | { ok: true; code: string }
  | { ok: false; error: string };

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface JoinMeetingFormValues {
  meetingInput: string;
  displayName: string;
  muteMic: boolean;
  turnOffCamera: boolean;
}

export interface ValidatedJoinMeeting {
  meetingCode: string;
  displayName: string;
  muteMic: boolean;
  turnOffCamera: boolean;
}

export interface JoinMeetingErrors {
  meetingInput?: string;
  displayName?: string;
}

export interface ScheduleMeetingFormValues {
  title: string;
  description: string;
  date: string;
  startTime: string;
  durationMinutes: number;
}

export interface ValidatedScheduleMeeting {
  title: string;
  description: string;
  date: string;
  startTime: string;
  scheduledAtIso: string;
  durationMinutes: number;
}

export interface ScheduleMeetingErrors {
  title?: string;
  description?: string;
  date?: string;
  startTime?: string;
  durationMinutes?: string;
}

export function formatMeetingCode(digits: string): string {
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
}

function normalizeTenDigitToken(rawToken: string): ParseMeetingResult {
  const trimmed = rawToken.trim();
  if (!trimmed || !/^[\d\s-]+$/.test(trimmed)) {
    return {
      ok: false,
      error:
        "Enter a valid 10-digit meeting ID (e.g., 123-456-7890) or a /join/ or /room/ link.",
    };
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length !== 10) {
    return {
      ok: false,
      error: "Meeting ID must contain exactly 10 digits (e.g., 123-456-7890).",
    };
  }

  return { ok: true, code: formatMeetingCode(digits) };
}

export function parseMeetingInput(rawInput: string): ParseMeetingResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Please enter a meeting ID or invitation link.",
    };
  }

  const looksLikeUrlOrPath =
    /^https?:\/\//i.test(trimmed) ||
    trimmed.includes("/") ||
    trimmed.includes(".");

  if (!looksLikeUrlOrPath) {
    return normalizeTenDigitToken(trimmed);
  }

  try {
    const url = /^https?:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : trimmed.startsWith("/")
        ? new URL(trimmed, "https://placeholder.local")
        : trimmed.toLowerCase().startsWith("join/") ||
            trimmed.toLowerCase().startsWith("room/")
          ? new URL(`/${trimmed}`, "https://placeholder.local")
          : new URL(`https://${trimmed}`);

    const segments = url.pathname.split("/").filter(Boolean);
    const routeSegment =
      segments.length >= 2 ? segments[segments.length - 2].toLowerCase() : "";
    const codeSegment =
      segments.length >= 2 ? decodeURIComponent(segments[segments.length - 1]) : "";

    if (routeSegment !== "join" && routeSegment !== "room") {
      return {
        ok: false,
        error:
          "Invitation link must include a /join/ or /room/ meeting path (e.g., .../join/123-456-7890).",
      };
    }

    return normalizeTenDigitToken(codeSegment);
  } catch {
    return {
      ok: false,
      error:
        "Invalid meeting link format. Enter a 10-digit ID or a valid /join/ or /room/ URL.",
    };
  }
}

export function validateDisplayName(rawName: string): ValidationResult<string> {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { ok: false, error: "Please enter your display name." };
  }
  if (trimmed.length < 2) {
    return {
      ok: false,
      error: "Display name must be at least 2 characters.",
    };
  }
  if (trimmed.length > 50) {
    return {
      ok: false,
      error: "Display name must be 50 characters or fewer.",
    };
  }
  return { ok: true, value: trimmed };
}

export function validateJoinMeetingForm(
  values: JoinMeetingFormValues,
):
  | { ok: true; data: ValidatedJoinMeeting }
  | { ok: false; errors: JoinMeetingErrors } {
  const errors: JoinMeetingErrors = {};

  const parsedCode = parseMeetingInput(values.meetingInput);
  if (!parsedCode.ok) {
    errors.meetingInput = parsedCode.error;
  }

  const parsedName = validateDisplayName(values.displayName);
  if (!parsedName.ok) {
    errors.displayName = parsedName.error;
  }

  if (!parsedCode.ok || !parsedName.ok) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      meetingCode: parsedCode.code,
      displayName: parsedName.value,
      muteMic: values.muteMic,
      turnOffCamera: values.turnOffCamera,
    },
  };
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}

export function getDefaultScheduleDateTime(now: Date = new Date()): {
  date: string;
  startTime: string;
  durationMinutes: number;
} {
  const target = new Date(now.getTime() + 15 * 60_000);
  const minutes = target.getMinutes();
  const roundedMinutes = minutes <= 30 ? 30 : 60;
  target.setMinutes(roundedMinutes, 0, 0);

  return {
    date: `${target.getFullYear()}-${padTwo(target.getMonth() + 1)}-${padTwo(target.getDate())}`,
    startTime: `${padTwo(target.getHours())}:${padTwo(target.getMinutes())}`,
    durationMinutes: 30,
  };
}

function parseLocalDateTime(dateStr: string, timeStr: string): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    return null;
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  const candidate = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null;
  }

  return candidate;
}

export function validateScheduleMeetingForm(
  values: ScheduleMeetingFormValues,
  now: Date = new Date(),
):
  | { ok: true; data: ValidatedScheduleMeeting }
  | { ok: false; errors: ScheduleMeetingErrors } {
  const errors: ScheduleMeetingErrors = {};

  const trimmedTitle = values.title.trim();
  if (!trimmedTitle) {
    errors.title = "Please enter a meeting title.";
  } else if (trimmedTitle.length < 2) {
    errors.title = "Meeting title must be at least 2 characters.";
  } else if (trimmedTitle.length > 100) {
    errors.title = "Meeting title must be 100 characters or fewer.";
  }

  const trimmedDescription = values.description.trim();
  if (trimmedDescription.length > 500) {
    errors.description = "Description must be 500 characters or fewer.";
  }

  if (!values.date.trim()) {
    errors.date = "Please select a meeting date.";
  }

  if (!values.startTime.trim()) {
    errors.startTime = "Please select a start time.";
  }

  let scheduledDate: Date | null = null;
  if (values.date.trim() && values.startTime.trim()) {
    scheduledDate = parseLocalDateTime(values.date, values.startTime);
    if (!scheduledDate) {
      errors.date = "Please enter a valid date and time.";
    } else if (scheduledDate.getTime() <= now.getTime()) {
      errors.startTime = "Meeting date and time must be in the future.";
    }
  }

  if (
    !Number.isFinite(values.durationMinutes) ||
    values.durationMinutes < 15 ||
    values.durationMinutes > 480
  ) {
    errors.durationMinutes = "Please select a valid meeting duration.";
  }

  if (Object.keys(errors).length > 0 || !scheduledDate) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      title: trimmedTitle,
      description: trimmedDescription,
      date: values.date.trim(),
      startTime: values.startTime.trim(),
      scheduledAtIso: scheduledDate.toISOString(),
      durationMinutes: values.durationMinutes,
    },
  };
}
