import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { MembershipRole, PlatformRole } from "@qrpulse/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Pool } from "pg";

export interface AuthContext {
  userId: string;
  email?: string;
  businessId: string | null;
  role: MembershipRole | null;
  branchScopeIds: string[] | null;
  isPlatformAdmin: boolean;
  platformRole: PlatformRole;
  isCashierPinSession?: boolean;
  impersonatedBy?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      rawBody?: Buffer;
    }
  }
}

/**
 * Minimal HS256 JWT signer/verifier for short-lived Cashier PIN & audited ops impersonation tokens.
 */
export function signAppToken(payload: Record<string, unknown>, secret: string, ttlSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyAppToken(token: string, secret: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
  if (typeof decoded.exp === "number" && decoded.exp < Math.floor(Date.now() / 1000)) return null;
  return decoded;
}

export function hashPin(pin: string, salt = crypto.randomBytes(16).toString("hex")): string {
  const derived = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const actual = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function createAuthMiddleware(deps: {
  supabase: SupabaseClient;
  pool: Pool;
  appJwtSecret: string;
}) {
  const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader?.startsWith("Bearer ")) {
        res.status(401).json({ error: "Missing bearer token" });
        return;
      }
      const token = authHeader.slice(7).trim();

      // 1. Check short-lived app tokens (Cashier PIN or audited impersonation)
      const appClaims = verifyAppToken(token, deps.appJwtSecret);
      if (appClaims && typeof appClaims.businessId === "string") {
        if (appClaims.kind === "cashier_pin") {
          req.auth = {
            userId: String(appClaims.userId ?? ""),
            businessId: appClaims.businessId,
            role: "cashier",
            branchScopeIds: Array.isArray(appClaims.branchScopeIds) ? (appClaims.branchScopeIds as string[]) : null,
            isPlatformAdmin: false,
            platformRole: null,
            isCashierPinSession: true,
          };
          next();
          return;
        }
        if (appClaims.kind === "ops_impersonate") {
          req.auth = {
            userId: String(appClaims.actorId ?? ""),
            businessId: appClaims.businessId,
            role: "owner",
            branchScopeIds: null,
            isPlatformAdmin: true,
            platformRole: "ops_manager",
            impersonatedBy: String(appClaims.actorId ?? ""),
          };
          next();
          return;
        }
      }

      // 2. Verify Supabase Auth JWT
      const { data, error } = await deps.supabase.auth.getUser(token);
      if (error || !data.user) {
        res.status(401).json({ error: "Invalid or expired session" });
        return;
      }

      const profileRes = await deps.pool.query<{ is_platform_admin: boolean; platform_role: PlatformRole }>(
        `SELECT is_platform_admin, platform_role FROM public.profiles WHERE id = $1`,
        [data.user.id]
      );
      const profile = profileRes.rows[0];

      const memberRes = await deps.pool.query<{
        business_id: string;
        role: MembershipRole;
        branch_scope_ids: string[] | null;
      }>(
        `SELECT business_id, role, branch_scope_ids
         FROM public.business_memberships
         WHERE user_id = $1 AND status = 'active'
         ORDER BY created_at ASC
         LIMIT 1`,
        [data.user.id]
      );
      const member = memberRes.rows[0];

      req.auth = {
        userId: data.user.id,
        email: data.user.email,
        businessId: member?.business_id ?? null,
        role: member?.role ?? null,
        branchScopeIds: member?.branch_scope_ids ?? null,
        isPlatformAdmin: Boolean(profile?.is_platform_admin),
        platformRole: profile?.platform_role ?? null,
      };
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireTenant = (roles?: MembershipRole[]) => {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!req.auth?.businessId) {
        res.status(403).json({ error: "No active business membership found" });
        return;
      }
      if (roles && !req.auth.isPlatformAdmin && (!req.auth.role || !roles.includes(req.auth.role))) {
        res.status(403).json({ error: "Insufficient role permissions" });
        return;
      }
      next();
    };
  };

  const requirePlatformAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth?.isPlatformAdmin) {
      res.status(403).json({ error: "Platform admin access required" });
      return;
    }
    next();
  };

  return { requireAuth, requireTenant, requirePlatformAdmin };
}
