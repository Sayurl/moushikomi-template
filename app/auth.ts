import { defineAuth } from "void/auth";
import { BASE_ERROR_CODES } from "@better-auth/core/error";
import { admin, magicLink, twoFactor } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { modules } from "./src/composition.generated";
import {
  APIError,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
} from "better-auth/api";
import { db, eq } from "void/db";
import { env } from "void/env";
import { mailSettings, campaigns } from "./src/modules/core/schema";
import { MAIL_PROVIDERS, sendMail, type MailProviderId } from "./src/mail";
import {
  buyerAuthMail,
  BUYER_MAGIC_LINK_EXPIRES_IN,
  canonicalAuthURL,
  consumeVerificationToken,
  eligibleForBuyerMagicLink,
  recordVerificationToken,
  reserveVerificationSend,
  type BuyerMailPurpose,
} from "./src/modules/buyers/auth-mail";

const accessControl = createAccessControl({
  user: ["create", "list", "set-role", "ban", "get", "update"],
  session: ["list", "revoke", "delete"],
});

const disablePublicSignup = {
  id: "disable-public-signup",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => context.path === "/sign-up/email",
      handler: createAuthMiddleware(async () => {
        throw new APIError("FORBIDDEN", { message: "新規登録は管理者に依頼してください。" });
      }),
    }],
  },
};

const forceBuyerSignup = {
  id: "force-buyer-signup",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => context.path === "/sign-up/email",
      handler: createAuthMiddleware(async (context) => {
        const [settings] = await db.select().from(mailSettings)
          .where(eq(mailSettings.campaignId, "default"));
        const providerIsConfigured = settings
          && (MAIL_PROVIDERS as string[]).includes(settings.provider)
          && settings.provider !== "none";
        if (!providerIsConfigured) {
          throw new APIError("FORBIDDEN", {
            message: "この店舗ではメールが設定されていないため、"
              + "アカウントの新規登録はできません",
          });
        }
        if (!(env as Record<string, string | undefined>).BUYER_PUBLIC_URL) {
          throw new APIError("FORBIDDEN", { message: "この店舗の公開 URL が設定されていません。" });
        }
        const body = context.body as Record<string, unknown>;
        delete body.role;
        delete body.banned;
        delete body.banReason;
        delete body.banExpires;
      }),
    }],
  },
};

const safeAuthResponses = {
  id: "redact-auth-secrets",
  hooks: {
    after: [{
      matcher: () => true,
      handler: createAuthMiddleware(async (context) => {
        const returned = context.context.returned;
        if (returned instanceof Response) {
          if (returned.status !== 200) return;
          const payload = await returned.clone().json().catch(() => null);
          if (payload === null) return;
          return new Response(JSON.stringify(redact(payload)), {
            status: returned.status,
            statusText: returned.statusText,
            headers: returned.headers,
          });
        }
        if (returned && typeof returned === "object") {
          return context.json(redact(returned) as Record<string, unknown>);
        }
      }),
    }],
  },
};

const requireEnrolledAdminAccount = {
  id: "require-enrolled-admin-account",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => context.path?.startsWith("/admin/") === true,
      handler: createAuthMiddleware(async (context) => {
        const state = await getAuthoritativeSessionFromCtx(context);
        if (!state) return;

        const user = state.user as typeof state.user & {
          role?: string;
          twoFactorEnabled?: boolean;
          mustChangePassword?: boolean;
          banned?: boolean;
        };
        if (!["owner", "staff", "viewer"].includes(user.role ?? "")) {
          throw new APIError("FORBIDDEN", { message: "この操作は管理者だけが行えます。" });
        }
        if (user.banned || !user.twoFactorEnabled || user.mustChangePassword) {
          throw new APIError("FORBIDDEN", {
            message: "2段階認証と初期パスワードの設定が必要です。",
          });
        }
      }),
    }],
  },
};

const consumeBuyerVerificationToken = {
  id: "consume-buyer-verification-token",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => context.path === "/verify-email",
      handler: createAuthMiddleware(async (context) => {
        const token = context.request?.url
          ? new URL(context.request.url).searchParams.get("token")
          : null;
        if (!token) return;
        const encodedPayload = token.split(".")[1];
        const callbackURL = new URL(context.request?.url ?? "http://localhost").searchParams
          .get("callbackURL");
        if (!encodedPayload) {
          return redirectWithAuthError(context, callbackURL, "INVALID_TOKEN");
        }
        let payload: { userId?: unknown };
        try {
          const decoded = atob(encodedPayload.replaceAll("-", "+").replaceAll("_", "/"));
          payload = JSON.parse(decoded) as { userId?: unknown };
        } catch {
          return redirectWithAuthError(context, callbackURL, "INVALID_TOKEN");
        }
        if (typeof payload.userId === "string") {
          const adapter = context.context.internalAdapter as {
            findUserById(id: string): Promise<{ role?: string } | null>;
          };
          const user = await adapter.findUserById(payload.userId);
          if (user && user.role !== "buyer") return;
        }
        if (!await consumeVerificationToken(token)) {
          return redirectWithAuthError(context, callbackURL, "INVALID_TOKEN");
        }
      }),
    }],
  },
};

function redirectWithAuthError(
  context: {
    context: { baseURL: string };
    redirect(url: string): unknown;
  },
  callbackURL: string | null,
  code: string,
): never {
  if (!callbackURL) {
    throw new APIError("UNAUTHORIZED", { message: "認証リンクを使用できません。" });
  }
  const baseURL = new URL(context.context.baseURL);
  const target = new URL(callbackURL, baseURL);
  if (target.origin !== baseURL.origin) {
    throw new APIError("UNAUTHORIZED", { message: "認証リンクを使用できません。" });
  }
  target.searchParams.set("error", code);
  throw context.redirect(target.toString());
}

const requireBuyerEmailVerification = {
  id: "require-buyer-email-verification",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => context.path === "/sign-in/email",
      handler: createAuthMiddleware(async (context) => {
        const body = context.body as { email?: unknown; password?: unknown };
        if (typeof body.email !== "string" || typeof body.password !== "string") return;
        const result = await context.context.internalAdapter.findUserByEmail(
          body.email,
          { includeAccounts: true },
        );
        const user = result?.user as {
          id: string; role?: string; emailVerified?: boolean;
        } | undefined;
        if (user?.role !== "buyer" || user.emailVerified) return;
        const credential = result?.accounts.find((account) => (
          account.providerId === "credential"
          && account.accountId === user.id
          && account.password
        ));
        if (!credential?.password) return;
        const passwordIsValid = await context.context.password.verify({
          hash: credential.password,
          password: body.password,
        });
        if (passwordIsValid) {
          throw APIError.from("FORBIDDEN", BASE_ERROR_CODES.EMAIL_NOT_VERIFIED);
        }
      }),
    }],
  },
};

const blockMagicLinkForTwoFactor = {
  id: "block-magic-link-for-two-factor",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => context.path === "/magic-link/verify",
      handler: createAuthMiddleware(async (context) => {
        const url = new URL(context.request?.url ?? "http://localhost");
        const token = url.searchParams.get("token");
        if (!token) return;
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
        const hash = btoa(String.fromCharCode(...new Uint8Array(digest)))
          .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
        const identifier = `magic-link:${hash}`;
        const adapter = context.context.internalAdapter as {
          findVerificationValue(id: string): Promise<{ value: string } | null>;
          consumeVerificationValue(id: string): Promise<{ value: string } | null>;
          findUserByEmail(email: string): Promise<{ user?: {
            role?: string; twoFactorEnabled?: boolean;
          } } | null>;
        };
        const record = await adapter.findVerificationValue(identifier);
        if (!record) return;
        let email: unknown;
        try {
          const payload = JSON.parse(record.value) as { email?: unknown };
          email = payload.email;
        } catch {
          return;
        }
        if (typeof email !== "string") return;
        const found = await adapter.findUserByEmail(email);
        if (found?.user?.role !== "buyer" || !found.user.twoFactorEnabled) return;
        await adapter.consumeVerificationValue(identifier);
        return redirectWithAuthError(
          context,
          url.searchParams.get("errorCallbackURL") ?? url.searchParams.get("callbackURL"),
          "TWO_FACTOR_REQUIRED",
        );
      }),
    }],
  },
};

function scheduleBuyerMail(
  email: string,
  purpose: BuyerMailPurpose,
  url: string,
  expires: string,
): Promise<void> {
  return deferUntilResponse(sendBuyerMail(email, purpose, url, expires).catch(() => undefined));
}

let workerWaitUntil: ((promise: Promise<unknown>) => void) | undefined;
const workerWaitUntilPromise = import("cloudflare:workers")
  .then((workers) => workers.waitUntil)
  .catch(() => undefined);
void workerWaitUntilPromise.then((handler) => { workerWaitUntil = handler; });

async function deferUntilResponse(promise: Promise<unknown>): Promise<void> {
  const handler = workerWaitUntil ?? await workerWaitUntilPromise;
  if (handler) {
    handler(promise);
    return;
  }
  await promise;
}

const normalizeBuyerAuthTiming = {
  id: "normalize-buyer-auth-timing",
  hooks: {
    before: [{
      matcher: (context: { path?: string }) => (
        context.path === "/sign-in/magic-link" || context.path === "/request-password-reset"
      ),
      handler: createAuthMiddleware(async () => {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }),
    }],
  },
};

async function sendBuyerMail(
  email: string,
  purpose: BuyerMailPurpose,
  url: string,
  expires: string,
) {
  const publicURL = (env as Record<string, string | undefined>).BUYER_PUBLIC_URL;
  if (!publicURL) return;
  const safeURL = canonicalAuthURL(url, publicURL);
  const [settings] = await db.select().from(mailSettings).where(eq(mailSettings.campaignId, "default"));
  const [campaign] = await db.select({ name: campaigns.name })
    .from(campaigns).where(eq(campaigns.id, "default"));
  if (!settings || settings.provider === "none" || !campaign) return;
  const provider = (MAIL_PROVIDERS as string[]).includes(settings.provider)
    ? settings.provider as MailProviderId
    : "none";
  const message = buyerAuthMail(campaign.name, purpose, safeURL, expires);
  await sendMail({
    to: email,
    ...message,
  }, { provider, from: settings.mailFrom, purpose });
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== "object") return value;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    return /^(password|hash|secret|token)$/i.test(key) ? [] : [[key, redact(item)]];
  }));
}

export default defineAuth(({ defaults }) => ({
  ...defaults,
  logger: { disabled: true },
  advanced: {
    ...defaults.advanced,
    backgroundTasks: {
      handler: (promise) => {
        if (workerWaitUntil) workerWaitUntil(promise);
        else {
          void workerWaitUntilPromise.then((handler) => {
            if (handler) handler(promise);
            else promise.catch(() => undefined);
          });
        }
      },
    },
  },
  emailAndPassword: {
    ...defaults.emailAndPassword,
    enabled: defaults.emailAndPassword?.enabled ?? true,
    requireEmailVerification: false,
    autoSignIn: false,
    resetPasswordTokenExpiresIn: 3600,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      const buyer = user as typeof user & { role?: string };
      if (buyer.role !== "buyer") return;
      return scheduleBuyerMail(buyer.email, "buyer-reset", url, "1時間");
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: false,
    autoSignInAfterVerification: false,
    expiresIn: 86400,
    sendVerificationEmail: async ({ user, url, token }) => {
      const buyer = user as typeof user & { role?: string };
      if (buyer.role !== "buyer") return;
      const allowed = await reserveVerificationSend(buyer.email).catch(() => false);
      if (!allowed) return;
      await recordVerificationToken(token);
      return scheduleBuyerMail(buyer.email, "buyer-verify", url, "24時間");
    },
  },
  user: {
    ...defaults.user,
    additionalFields: {
      ...defaults.user?.additionalFields,
      mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
    },
  },
  plugins: [
    ...(defaults.plugins ?? []),
    consumeBuyerVerificationToken,
    ...(modules.some((module) => module.manifest.id === "buyers")
      ? [requireBuyerEmailVerification, blockMagicLinkForTwoFactor]
      : []),
    normalizeBuyerAuthTiming,
    ...(modules.some((module) => module.manifest.id === "buyers") ? [] : [disablePublicSignup]),
    ...(modules.some((module) => module.manifest.id === "buyers") ? [forceBuyerSignup] : []),
    safeAuthResponses,
    requireEnrolledAdminAccount,
    admin({
      defaultRole: "buyer",
      adminRoles: ["owner"],
      roles: {
        owner: accessControl.newRole({
          user: ["create", "list", "set-role", "ban", "get", "update"],
          session: ["list", "revoke", "delete"],
        }),
      },
    }),
    twoFactor({ issuer: "申込管理", skipVerificationOnEnable: false }),
    ...(modules.some((module) => module.manifest.id === "buyers") ? [magicLink({
      expiresIn: BUYER_MAGIC_LINK_EXPIRES_IN,
      disableSignUp: true,
      storeToken: "hashed",
      sendMagicLink: async ({ email, url }, ctx) => {
        const result = await ctx?.context.internalAdapter.findUserByEmail(email);
        const user = result?.user as { role?: string; twoFactorEnabled?: boolean } | undefined;
        if (!user || !eligibleForBuyerMagicLink(user.role, user.twoFactorEnabled)) return;
        await scheduleBuyerMail(email, "buyer-magic-link", url, "15分");
      },
    })] : []),
  ],
}));
