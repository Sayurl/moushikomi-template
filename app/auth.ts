import { defineAuth } from "void/auth";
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
        if (!encodedPayload) return;
        let payload: { userId?: unknown };
        try {
          const decoded = atob(encodedPayload.replaceAll("-", "+").replaceAll("_", "/"));
          payload = JSON.parse(decoded) as { userId?: unknown };
        } catch {
          throw new APIError("UNAUTHORIZED", {
            message: "確認リンクの期限切れ、または使用済みです。",
          });
        }
        if (typeof payload.userId === "string") {
          const adapter = context.context.internalAdapter as {
            findUserById(id: string): Promise<{ role?: string } | null>;
          };
          const user = await adapter.findUserById(payload.userId);
          if (user && user.role !== "buyer") return;
        }
        if (!await consumeVerificationToken(token)) {
          throw new APIError("UNAUTHORIZED", {
            message: "確認リンクの期限切れ、または使用済みです。",
          });
        }
      }),
    }],
  },
};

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
  emailAndPassword: {
    ...defaults.emailAndPassword,
    enabled: defaults.emailAndPassword?.enabled ?? true,
    requireEmailVerification: true,
    autoSignIn: false,
    resetPasswordTokenExpiresIn: 3600,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      const buyer = user as typeof user & { role?: string };
      if (buyer.role !== "buyer") return;
      return sendBuyerMail(buyer.email, "buyer-reset", url, "1時間").catch(() => undefined);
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
      return sendBuyerMail(buyer.email, "buyer-verify", url, "24時間").catch(() => undefined);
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
      expiresIn: 900,
      disableSignUp: true,
      storeToken: "hashed",
      sendMagicLink: async ({ email, url }, ctx) => {
        const result = await ctx?.context.internalAdapter.findUserByEmail(email);
        const user = result?.user as { role?: string; twoFactorEnabled?: boolean } | undefined;
        if (!user || !eligibleForBuyerMagicLink(user.role, user.twoFactorEnabled)) return;
        await sendBuyerMail(email, "buyer-magic-link", url, "15分").catch(() => undefined);
      },
    })] : []),
  ],
}));
