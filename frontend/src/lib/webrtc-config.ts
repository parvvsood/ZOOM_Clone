import { normalizeMeetingCode } from "./meeting-utils.ts";

const DEFAULT_HTTP_API_URL = "http://localhost:8000";
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
];

function isLocalHostName(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "::1";
}

export function convertHttpUrlToWsUrl(
  baseUrl: string,
  preferWss?: boolean,
): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return "ws://localhost:8000";
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid backend base URL: "${baseUrl}"`);
  }

  const securePage =
    preferWss !== undefined
      ? preferWss
      : typeof window !== "undefined" && window.location?.protocol === "https:";

  if (parsed.protocol === "https:") {
    parsed.protocol = "wss:";
  } else if (parsed.protocol === "http:") {
    parsed.protocol =
      securePage && !isLocalHostName(parsed.hostname) ? "wss:" : "ws:";
  } else if (parsed.protocol === "ws:" && securePage && !isLocalHostName(parsed.hostname)) {
    parsed.protocol = "wss:";
  } else if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}" for WebSocket.`);
  }

  return parsed.toString().replace(/\/+$/, "");
}

export function getWebSocketBaseUrl(overrides?: {
  wsBaseUrl?: string;
  apiBaseUrl?: string;
  preferWss?: boolean;
}): string {
  const explicitWs =
    overrides?.wsBaseUrl !== undefined
      ? overrides.wsBaseUrl.trim()
      : process.env.NEXT_PUBLIC_WS_BASE_URL?.trim();

  if (explicitWs && explicitWs.length > 0) {
    return convertHttpUrlToWsUrl(explicitWs, overrides?.preferWss);
  }

  const configuredApi =
    overrides?.apiBaseUrl !== undefined
      ? overrides.apiBaseUrl.trim()
      : process.env.NEXT_PUBLIC_API_BASE_URL?.trim();

  return convertHttpUrlToWsUrl(
    configuredApi && configuredApi.length > 0 ? configuredApi : DEFAULT_HTTP_API_URL,
    overrides?.preferWss,
  );
}

export function buildRoomWebSocketUrl(
  meetingCode: string,
  overrides?: { wsBaseUrl?: string; apiBaseUrl?: string; preferWss?: boolean },
): string {
  const normalizedCode = normalizeMeetingCode(meetingCode);
  if (!normalizedCode) {
    throw new Error("Cannot build WebSocket URL for an empty meeting code.");
  }
  const baseWsUrl = getWebSocketBaseUrl(overrides);
  return `${baseWsUrl}/ws/rooms/${encodeURIComponent(normalizedCode)}`;
}

function isValidIceServerEntry(entry: unknown): entry is RTCIceServer {
  if (!entry || typeof entry !== "object") {
    return false;
  }
  const candidate = entry as Record<string, unknown>;
  const { urls, username, credential } = candidate;

  const hasValidUrls =
    (typeof urls === "string" && urls.trim().length > 0) ||
    (Array.isArray(urls) &&
      urls.length > 0 &&
      urls.every((item) => typeof item === "string" && item.trim().length > 0));

  if (!hasValidUrls) {
    return false;
  }
  if (username !== undefined && typeof username !== "string") {
    return false;
  }
  if (credential !== undefined && typeof credential !== "string") {
    return false;
  }
  return true;
}

export function parseIceServers(rawEnv?: string | null): RTCIceServer[] {
  const raw =
    rawEnv !== undefined ? rawEnv : process.env.NEXT_PUBLIC_ICE_SERVERS;

  if (!raw || !raw.trim()) {
    return DEFAULT_ICE_SERVERS.map((server) => ({ ...server }));
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_ICE_SERVERS.map((server) => ({ ...server }));
    }

    const validServers: RTCIceServer[] = [];
    for (const item of parsed) {
      if (!isValidIceServerEntry(item)) {
        continue;
      }
      const normalized: RTCIceServer = {
        urls: Array.isArray(item.urls) ? [...item.urls] : item.urls,
      };
      if (item.username !== undefined) {
        normalized.username = item.username;
      }
      if (item.credential !== undefined) {
        normalized.credential = item.credential;
      }
      validServers.push(normalized);
    }

    return validServers.length > 0
      ? validServers
      : DEFAULT_ICE_SERVERS.map((server) => ({ ...server }));
  } catch {
    return DEFAULT_ICE_SERVERS.map((server) => ({ ...server }));
  }
}
