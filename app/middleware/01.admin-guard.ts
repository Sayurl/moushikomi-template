import { defineMiddleware } from "void";
import { env } from "void/env";
import { CAPABILITIES } from "../src/staff/capabilities";
import { resolveActor, type Actor } from "../src/staff/authorize";
import {
  constantTimeEqual,
  createSessionValue,
  forbiddenPage,
  isAdminPath,
  readCookie,
  selectAdminProtection,
  sessionCookie,
  verifyAccessJwt,
  verifySessionValue,
} from "../src/admin/guard";

let warnedAboutMissingProtection = false;

function forbidden(kind: "key" | "access" | "unconfigured"): Response {
  return new Response(forbiddenPage(kind), {
    status: 403,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

async function continueAdmin(
  c: Parameters<Parameters<typeof defineMiddleware>[0]>[0],
  next: () => Promise<void>,
  actor: Actor,
): Promise<Response> {
  c.set("actor", actor);
  await next();
  c.res.headers.set("Cache-Control", "private, no-store");
  c.res.headers.set("X-Robots-Tag", "noindex");
  return c.res;
}

export default defineMiddleware(async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (!isAdminPath(path)) return next();
  if (path === "/admin/login") return continuePublic(c, next);

  const sessionActor = await resolveActor(c);
  if (sessionActor?.kind === "user") return continueAdmin(c, next, sessionActor);

  const protection = selectAdminProtection({
    teamDomain: env.ACCESS_TEAM_DOMAIN,
    audience: env.ACCESS_AUD,
    adminKey: env.ADMIN_KEY,
    development: import.meta.env.DEV,
  });

  if (protection.mode === "access") {
    const token = c.req.header("Cf-Access-Jwt-Assertion");
    if (!token || !(await verifyAccessJwt(token, protection.teamDomain, protection.audience))) {
      return forbidden("access");
    }
    return continueAdmin(c, next, { kind: "access", capabilities: CAPABILITIES });
  }

  if (protection.mode === "invalid-key") return forbidden("unconfigured");

  if (protection.mode === "key") {
    const adminKey = protection.adminKey;

    const url = new URL(c.req.url);
    const suppliedKey = url.searchParams.get("key");
    if (c.req.method === "GET" && path === "/admin" && suppliedKey !== null) {
      if (!constantTimeEqual(suppliedKey, adminKey)) return forbidden("key");
      url.searchParams.delete("key");
      const issuedAt = Math.floor(Date.now() / 1000);
      const value = await createSessionValue(adminKey, issuedAt);
      const headers = new Headers({
        Location: `${url.pathname}${url.search}`,
        "Set-Cookie": sessionCookie(value, url.protocol === "https:"),
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
        "Referrer-Policy": "no-referrer",
      });
      return new Response(null, { status: 303, headers });
    }

    // セットアップウィザードからの呼び出しは Authorization: Bearer <合鍵>。
    // URL に鍵を載せない。
    const authorization = c.req.header("Authorization") ?? "";
    if (authorization.startsWith("Bearer ")) {
      if (!constantTimeEqual(authorization.slice(7), adminKey)) return forbidden("key");
      return continueAdmin(c, next, { kind: "key", capabilities: CAPABILITIES });
    }

    const cookie = readCookie(c.req.header("Cookie") ?? null);
    if (!(await verifySessionValue(adminKey, cookie))) return forbidden("key");
    return continueAdmin(c, next, { kind: "key", capabilities: CAPABILITIES });
  }

  if (protection.mode === "development-bypass") {
    if (!warnedAboutMissingProtection) {
      console.warn(
        "管理画面の保護が設定されていません。内部ユーザーでログインしてください。",
      );
      warnedAboutMissingProtection = true;
    }
    return forbidden("unconfigured");
  }
  return forbidden("unconfigured");
});

async function continuePublic(
  c: Parameters<Parameters<typeof defineMiddleware>[0]>[0],
  next: () => Promise<void>,
): Promise<Response> {
  await next();
  c.res.headers.set("Cache-Control", "private, no-store");
  c.res.headers.set("X-Robots-Tag", "noindex");
  return c.res;
}
