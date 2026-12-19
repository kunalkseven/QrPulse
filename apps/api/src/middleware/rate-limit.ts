import type { NextFunction, Request, Response } from "express";

const buckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Lightweight sliding-window limiter for public QR join & demo lead routes.
 */
export function publicRateLimit(maxRequests = 30, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${req.ip}:${req.baseUrl}`;
    const now = Date.now();
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: "Too many requests. Please wait a moment." });
      return;
    }
    existing.count += 1;
    next();
  };
}
