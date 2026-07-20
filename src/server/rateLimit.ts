import type { NextFunction, Request, Response } from "express";
import { AppError } from "./types";

type Bucket = { count: number; resetAt: number };

export function createRateLimiter(options: { windowMs: number; max: number }) {
  const buckets = new Map<string, Bucket>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || "local";
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    current.count += 1;
    if (current.count > options.max) {
      next(new AppError("RATE_LIMITED", "Demasiadas solicitudes. Espera un momento antes de reintentar.", 429));
      return;
    }
    next();
  };
}
