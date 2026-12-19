import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: "Validation failed",
      details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  const message = err instanceof Error ? err.message : "Internal server error";
  const pgCode = (err as { code?: string })?.code;

  if (pgCode === "23505") {
    res.status(409).json({ error: "Resource already exists" });
    return;
  }
  if (pgCode === "23503") {
    res.status(400).json({ error: "Referenced resource not found" });
    return;
  }

  console.error("[QrPulse API Error]", message);
  res.status(500).json({ error: process.env.NODE_ENV === "production" ? "Internal server error" : message });
}
