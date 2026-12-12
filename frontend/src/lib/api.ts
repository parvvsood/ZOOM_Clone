import { normalizeMeetingCode } from "./meeting-utils.ts";
import type {
  MeetingCategory,
  MeetingCreatePayload,
  MeetingCreateResult,
  MeetingDetailResult,
  MeetingJoinPayload,
  MeetingJoinResult,
  MeetingListResult,
  MeetingRecord,
  MeetingUpdatePayload,
} from "@/types/meeting";

const DEFAULT_API_BASE_URL = "http://localhost:8000";

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const baseUrl = configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return baseUrl.replace(/\/+$/, "");
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: unknown;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    options: { status: number; detail?: unknown; isNetworkError?: boolean },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.detail = options.detail;
    this.isNetworkError = Boolean(options.isNetworkError);
  }
}

interface ValidationErrorItem {
  loc?: unknown;
  msg?: unknown;
}

function formatFastApiErrorDetail(detail: unknown, fallbackStatus: number): string {
  if (typeof detail === "string" && detail.trim().length > 0) {
    return detail.trim();
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const messages = detail
      .map((item) => {
        if (!item || typeof item !== "object") {
          return null;
        }
        const entry = item as ValidationErrorItem;
        const msg = typeof entry.msg === "string" ? entry.msg.trim() : "";
        if (!msg) {
          return null;
        }
        const locParts = Array.isArray(entry.loc)
          ? entry.loc.filter((part) => typeof part === "string" || typeof part === "number")
          : [];
        const field =
          locParts.length > 1 ? String(locParts[locParts.length - 1]) : "";
        return field ? `${field}: ${msg}` : msg;
      })
      .filter((msg): msg is string => Boolean(msg));

    if (messages.length > 0) {
      return messages.join("; ");
    }
  }

  if (fallbackStatus === 403) {
    return "Host authorization failed. Please verify your host token.";
  }
  if (fallbackStatus === 404) {
    return "The requested meeting was not found.";
  }
  if (fallbackStatus >= 500) {
    return "The server encountered an unexpected error. Please try again.";
  }
  return `Request failed with status ${fallbackStatus}.`;
}

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  hostToken?: string;
  signal?: AbortSignal;
}

async function apiRequest<TResponse>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<TResponse> {
  const { method = "GET", body, hostToken, signal } = options;
  const headers = new Headers({
    Accept: "application/json",
  });

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (hostToken && hostToken.trim().length > 0) {
    headers.set("X-Host-Token", hostToken.trim());
  }

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      "Unable to reach the meetings server. Check that the backend is running and try again.",
      { status: 0, isNetworkError: true },
    );
  }

  let parsedBody: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (response.status !== 204 && contentType.includes("application/json")) {
    try {
      parsedBody = await response.json();
    } catch {
      throw new ApiError("Received an invalid JSON response from the server.", {
        status: response.status,
      });
    }
  }

  if (!response.ok) {
    const detail =
      parsedBody && typeof parsedBody === "object" && "detail" in parsedBody
        ? (parsedBody as { detail: unknown }).detail
        : undefined;
    throw new ApiError(formatFastApiErrorDetail(detail, response.status), {
      status: response.status,
      detail,
    });
  }

  if (parsedBody === null && response.status !== 204) {
    throw new ApiError("Expected a JSON response from the server.", {
      status: response.status,
    });
  }

  return parsedBody as TResponse;
}

function assertMeetingListShape(data: unknown): MeetingListResult {
  if (
    !data ||
    typeof data !== "object" ||
    !Array.isArray((data as MeetingListResult).upcoming) ||
    !Array.isArray((data as MeetingListResult).recent)
  ) {
    throw new ApiError("Unexpected meeting list format returned by the server.", {
      status: 500,
    });
  }
  return data as MeetingListResult;
}

export async function getMeetings(
  category?: MeetingCategory,
  signal?: AbortSignal,
): Promise<MeetingListResult> {
  const query = category ? `?category=${encodeURIComponent(category)}` : "";
  const data = await apiRequest<unknown>(`/api/meetings${query}`, {
    method: "GET",
    signal,
  });
  return assertMeetingListShape(data);
}

export async function getMeeting(
  code: string,
  signal?: AbortSignal,
): Promise<MeetingDetailResult> {
  const normalized = normalizeMeetingCode(code);
  return apiRequest<MeetingDetailResult>(
    `/api/meetings/${encodeURIComponent(normalized)}`,
    {
      method: "GET",
      signal,
    },
  );
}

export async function createMeeting(
  payload: MeetingCreatePayload,
): Promise<MeetingCreateResult> {
  return apiRequest<MeetingCreateResult>("/api/meetings", {
    method: "POST",
    body: payload,
  });
}

export async function joinMeeting(
  code: string,
  payload: MeetingJoinPayload,
  hostToken?: string,
): Promise<MeetingJoinResult> {
  const normalized = normalizeMeetingCode(code);
  return apiRequest<MeetingJoinResult>(
    `/api/meetings/${encodeURIComponent(normalized)}/join`,
    {
      method: "POST",
      body: payload,
      hostToken,
    },
  );
}

export async function endMeeting(
  code: string,
  hostToken: string,
): Promise<MeetingRecord> {
  const normalized = normalizeMeetingCode(code);
  return apiRequest<MeetingRecord>(
    `/api/meetings/${encodeURIComponent(normalized)}/end`,
    {
      method: "POST",
      hostToken,
    },
  );
}

export async function updateMeeting(
  code: string,
  payload: MeetingUpdatePayload,
  hostToken: string,
): Promise<MeetingRecord> {
  const normalized = normalizeMeetingCode(code);
  return apiRequest<MeetingRecord>(
    `/api/meetings/${encodeURIComponent(normalized)}`,
    {
      method: "PATCH",
      body: payload,
      hostToken,
    },
  );
}
