import type { NextFunction, Request, Response } from "express";
import type { IncomingMessage } from "node:http";

function number(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return process.env[name]?.trim() && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Limits that protect the Gemini quota. Each can be changed in the environment. */
export const limits = () => ({
  unitsPerVisitor: number("AI_UNITS_PER_VISITOR", 400),
  windowMinutes: number("AI_WINDOW_MINUTES", 10),
  unitsPerDay: number("AI_UNITS_PER_DAY", 5000),
  livePerVisitor: number("LIVE_SESSIONS_PER_VISITOR", 2),
  liveTotal: number("LIVE_SESSIONS_TOTAL", 20),
  liveMinutes: number("LIVE_MAX_MINUTES", 20),
});

/** The caller's address. Forwarded addresses count only for the proxies you say you run (TRUST_PROXY_HOPS). */
export function visitor(req: IncomingMessage): string {
  const hops = number("TRUST_PROXY_HOPS", 0);
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",").map((ip) => ip.trim()).filter(Boolean);
  return (hops > 0 && forwarded[Math.max(0, forwarded.length - hops)]) || req.socket.remoteAddress || "unknown";
}

/** The app's own address, the addresses in ALLOWED_ORIGINS and, outside production, localhost. */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (host && url.host === host) return true;
  if (process.env.NODE_ENV !== "production" && /^(localhost|127\.0\.0\.1)$/.test(url.hostname)) return true;
  return (process.env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean)
    .includes(origin.replace(/\/+$/, ""));
}

/** Counts AI work per visitor and for the whole day. Kept in memory, so it suits one server. */
export class Quota {
  private visitors = new Map<string, { used: number; resetAt: number }>();
  private day = { used: 0, resetAt: 0 };

  /** Seconds to wait, or 0 when the work may go ahead and has been counted. */
  take(who: string, units: number, now = Date.now()): number {
    const { unitsPerVisitor, unitsPerDay, windowMinutes } = limits();
    if (now >= this.day.resetAt) this.day = { used: 0, resetAt: now + 86_400_000 };
    if (this.visitors.size > 10_000) {
      for (const [key, value] of this.visitors) if (now >= value.resetAt) this.visitors.delete(key);
    }
    let mine = this.visitors.get(who);
    if (!mine || now >= mine.resetAt) mine = { used: 0, resetAt: now + windowMinutes * 60_000 };
    if (this.day.used + units > unitsPerDay) return Math.ceil((this.day.resetAt - now) / 1000);
    if (mine.used + units > unitsPerVisitor) return Math.ceil((mine.resetAt - now) / 1000);
    mine.used += units;
    this.day.used += units;
    this.visitors.set(who, mine);
    return 0;
  }
}

export function corsAndOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (!originAllowed(origin, req.headers.host)) {
    res.status(403).json({ error: "This address may not use the FixEye server." });
    return;
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
}

export function spend(quota: Quota, units: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const wait = quota.take(visitor(req), units);
    if (wait === 0) return next();
    res.setHeader("Retry-After", String(wait));
    res.status(429).json({ error: `You have reached the usage limit. Try again in ${Math.ceil(wait / 60)} min.` });
  };
}
