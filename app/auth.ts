import { defineAuth } from "void/auth";
import { admin, twoFactor } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import {
  APIError,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
} from "better-auth/api";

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
          twoFactorEnabled?: boolean;
          mustChangePassword?: boolean;
          banned?: boolean;
        };
        if (user.banned || !user.twoFactorEnabled || user.mustChangePassword) {
          throw new APIError("FORBIDDEN", {
            message: "2段階認証と初期パスワードの設定が必要です。",
          });
        }
      }),
    }],
  },
};

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    return /^(password|hash|secret|token)$/i.test(key) ? [] : [[key, redact(item)]];
  }));
}

export default defineAuth(({ defaults }) => ({
  ...defaults,
  user: {
    ...defaults.user,
    additionalFields: {
      ...defaults.user?.additionalFields,
      mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
    },
  },
  plugins: [
    ...(defaults.plugins ?? []),
    disablePublicSignup,
    safeAuthResponses,
    requireEnrolledAdminAccount,
    admin({
      defaultRole: "viewer",
      adminRoles: ["owner"],
      roles: {
        owner: accessControl.newRole({
          user: ["create", "list", "set-role", "ban", "get", "update"],
          session: ["list", "revoke", "delete"],
        }),
      },
    }),
    twoFactor({ issuer: "申込管理", skipVerificationOnEnable: false }),
  ],
}));
