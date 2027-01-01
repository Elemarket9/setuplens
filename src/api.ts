/// <reference types="vite/client" />
const STORAGE_KEY = "fixeye_api_base";

/**
 * Resolves the backend origin for REST and WebSocket calls.
 * - On web, defaults to relative "" (same origin).
 * - In Android APK (Capacitor), uses VITE_API_BASE_URL or a user-configured server URL in localStorage.
 */
export function getApiBaseUrl(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, "");
  } catch {
    // ignore storage errors
  }
  const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (envBase) return envBase.replace(/\/+$/, "");
  return "";
}

export function setApiBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, "");
  try {
    if (cleaned) window.localStorage.setItem(STORAGE_KEY, cleaned);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalized}` : normalized;
}

export function liveWsUrl(): string {
  const base = getApiBaseUrl();
  if (base) {
    const wsBase = base.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://");
    return `${wsBase}/api/live`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/api/live`;
}

/** Parses JSON safely and surfaces clean HTTP error messages if a proxy returns HTML/plain text. */
export async function safeReadJson<T = Record<string, unknown>>(
  res: Response,
  fallbackError = "Request failed.",
): Promise<T> {
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(`Server returned HTTP ${res.status}. Please check your connection and try again.`);
      }
      throw new Error("Received an unexpected response from the server.");
    }
  }
  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === "object" && "error" in parsed && typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `${fallbackError} (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return (parsed ?? {}) as T;
}
