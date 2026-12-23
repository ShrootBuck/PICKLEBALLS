import { expo } from "@better-auth/expo";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import {
  APIError,
  addOAuthServerContext,
  createAuthMiddleware,
  getAuthoritativeSessionFromCtx,
  getOAuthState,
} from "better-auth/api";
import { nextCookies } from "better-auth/next-js";

import { revokeAppleAccess } from "@/lib/apple-revocation";
import { ensureBootstrapMembership } from "@/lib/bootstrap";
import { ACTIVE_CIRCLE_COOKIE } from "@/lib/circle-cookie";
import {
  findReservedInvite,
  redeemReservedInvite,
  reserveInvite,
} from "@/lib/invites";
import { getInitials as initials } from "@/lib/names";
import { getPrisma } from "@/lib/prisma";
import { reviewLogin } from "@/lib/review-login";
import { isReviewMember, reviewPeerPrefix } from "@/lib/review-peer";

function oauthClaim(state: Awaited<ReturnType<typeof getOAuthState>>) {
  const context = state?.serverContext;
  if (
    typeof context?.inviteId !== "string" ||
    typeof context?.claimNonce !== "string"
  ) {
    return null;
  }
  return { inviteId: context.inviteId, claimNonce: context.claimNonce };
}

const configuredOrigins = [
  "pickleballs://",
  // Zayd's Expo Go tunnel. Keep this host-specific for production OAuth redirects.
  "exps://c-shrootbuck-jf4kd4-mwiqaluo65c9cfc0.on.expo.app",
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:3000"]),
  process.env.BETTER_AUTH_URL,
  process.env.NEXT_PUBLIC_APP_URL,
].filter((value): value is string => Boolean(value));

export const appleSignInEnabled = Boolean(
  process.env.APPLE_CLIENT_ID && process.env.APPLE_CLIENT_SECRET,
);

export const googleSignInEnabled = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
);

function supportedProvider(provider: unknown) {
  return (
    provider === "discord" ||
    (provider === "apple" && appleSignInEnabled) ||
    (provider === "google" && googleSignInEnabled)
  );
}

export const auth = betterAuth({
  appName: "Pickle Balls",
  database: prismaAdapter(getPrisma(), { provider: "postgresql" }),
  trustedOrigins: [
    ...new Set(configuredOrigins),
    ...(appleSignInEnabled ? ["https://appleid.apple.com"] : []),
  ],
  socialProviders: {
    ...(appleSignInEnabled
      ? {
          apple: {
            clientId: process.env.APPLE_CLIENT_ID ?? "",
            clientSecret: process.env.APPLE_CLIENT_SECRET ?? "",
            disableImplicitSignUp: true,
            disableIdTokenSignIn: true,
            mapProfileToUser: (profile: { name?: string }) => ({
              name: profile.name?.trim() || "Pickle Balls member",
            }),
          },
        }
      : {}),
    ...(googleSignInEnabled
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID ?? "",
            clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
            disableImplicitSignUp: true,
            overrideUserInfoOnSignIn: true,
            prompt: "select_account" as const,
          },
        }
      : {}),
    discord: {
      clientId:
        process.env.DISCORD_CLIENT_ID ??
        (process.env.NODE_ENV === "production"
          ? (() => {
              throw new Error("DISCORD_CLIENT_ID is not configured");
            })()
          : "discord-client-not-configured"),
      clientSecret:
        process.env.DISCORD_CLIENT_SECRET ??
        (process.env.NODE_ENV === "production"
          ? (() => {
              throw new Error("DISCORD_CLIENT_SECRET is not configured");
            })()
          : "discord-secret-not-configured"),
      disableImplicitSignUp: true,
      overrideUserInfoOnSignIn: true,
      mapProfileToUser: (profile) => ({
        discordId: profile.id,
        discordUsername: profile.username,
        email: profile.email ?? `${profile.id}@discord.placeholder.invalid`,
        emailVerified: profile.verified || profile.email == null,
        name: profile.global_name || profile.username,
        image: profile.image_url,
        initials: initials(profile.global_name || profile.username),
      }),
    },
  },
  emailAndPassword: { enabled: false },
  disabledPaths: [
    "/sign-up/email",
    "/sign-in/email",
    "/request-password-reset",
    "/reset-password",
    "/send-verification-email",
    "/verify-email",
  ],
  user: {
    additionalFields: {
      initials: {
        type: "string",
        required: false,
        defaultValue: "PB",
        input: false,
      },
      discordId: { type: "string", required: false, input: false },
      discordUsername: { type: "string", required: false, input: false },
    },
    validateUserInfo: async ({ source }) => {
      if (source.action !== "create-user") return;
      if (!supportedProvider(source.oauth?.providerId)) {
        return { error: "unsupported_sign_in_provider" };
      }
      // Open registration: Supported providers may sign up. An invite is only
      // needed to join somebody else's circle; creating your own happens
      // on /circles after sign-in.
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/link-social") {
        const session = await getAuthoritativeSessionFromCtx(ctx);
        if (!session) throw new APIError("UNAUTHORIZED");
        if (isReviewMember(session.user.id)) throw new APIError("FORBIDDEN");
        if (
          Date.now() - new Date(session.session.createdAt).getTime() >=
          10 * 60_000
        ) {
          throw new APIError("FORBIDDEN", {
            code: "SESSION_NOT_FRESH",
            message: "Sign in again before connecting another sign-in method.",
          });
        }
        return;
      }
      if (ctx.path !== "/sign-in/social") return;
      const body = ctx.body as
        | {
            provider?: string;
            additionalData?: { inviteToken?: unknown };
          }
        | undefined;
      if (!supportedProvider(body?.provider)) return;

      const token = body?.additionalData?.inviteToken;
      if (typeof token !== "string" || token.length === 0) return;
      const reservation = await reserveInvite(token);
      if (!reservation) {
        throw new APIError("FORBIDDEN", {
          message: "That invite is expired, used, or already claimed.",
        });
      }
      await addOAuthServerContext({
        inviteId: reservation.inviteId,
        claimNonce: reservation.claimNonce,
      });
    }),
    after: createAuthMiddleware(async (ctx) => {
      // Better Auth hooks receive the route pattern, not the resolved URL.
      if (ctx.path !== "/callback/:id" || !supportedProvider(ctx.params?.id))
        return;
      const claim = oauthClaim(await getOAuthState());
      if (!claim) return;
      if (!ctx.context.newSession) {
        // A valid OAuth cancellation should let a personal invite retry
        // immediately. The server-only nonce prevents releasing another flow.
        await getPrisma().invite.updateMany({
          where: {
            id: claim.inviteId,
            claimNonce: claim.claimNonce,
            usedAt: null,
          },
          data: { claimNonce: null, claimExpiresAt: null },
        });
        return;
      }
      const invite = await findReservedInvite(claim.inviteId, claim.claimNonce);
      if (!invite) throw ctx.redirect("/circles?invite=expired");
      const userId = ctx.context.newSession.user.id;
      const existing = await getPrisma().membership.findUnique({
        where: { userId_circleId: { userId, circleId: invite.circleId } },
      });
      if (existing) {
        await getPrisma().invite.updateMany({
          where: { id: invite.id, claimNonce: claim.claimNonce, usedAt: null },
          data: { claimNonce: null, claimExpiresAt: null },
        });
      } else {
        try {
          await redeemReservedInvite(claim.inviteId, claim.claimNonce, userId);
        } catch {
          throw ctx.redirect("/circles?invite=expired");
        }
      }
      ctx.setCookie(ACTIVE_CIRCLE_COOKIE, invite.circleId, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        sameSite: "lax",
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
      });
    }),
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session, ctx) => {
          if (
            session.userId.startsWith(reviewPeerPrefix) ||
            (isReviewMember(session.userId) && ctx?.path !== "/sign-in/review")
          )
            throw new APIError("FORBIDDEN");
        },
      },
    },
    account: {
      delete: {
        before: async (account) => {
          if (account.providerId === "apple") await revokeAppleAccess(account);
        },
      },
      create: {
        before: async (account) => {
          if (
            account.userId.startsWith(reviewPeerPrefix) ||
            isReviewMember(account.userId)
          )
            throw new APIError("FORBIDDEN");
          // Keep the existing issuer/accountId uniqueness contract while newer
          // Better Auth releases identify accounts by providerId/accountId.
          const issuer =
            account.providerId === "discord"
              ? "https://discord.com"
              : account.providerId === "google"
                ? "https://accounts.google.com"
                : account.providerId === "apple"
                  ? "https://appleid.apple.com"
                  : null;
          if (!issuer) throw new APIError("BAD_REQUEST");
          return { data: { ...account, issuer } };
        },
      },
    },
    user: {
      update: {
        before: async (userData) => {
          // Invite labels own the display name. Provider re-logins may
          // refresh the avatar and handle, but must not clobber the label or
          // switch the primary email when connected providers use different ones.
          // (Prisma skips `undefined` fields, so this preserves name/initials.)
          if (typeof userData.name === "string") {
            return {
              data: {
                ...userData,
                name: undefined,
                initials: undefined,
                email: undefined,
                emailVerified: undefined,
              },
            };
          }
        },
      },
      create: {
        before: async (user) => ({
          data: { ...user, initials: initials(user.name) },
        }),
        after: async (user) => {
          const discordId =
            typeof user.discordId === "string" ? user.discordId : null;
          await ensureBootstrapMembership(user.id, discordId);
        },
      },
    },
  },
  session: {
    // Rolling lifetime: continued browser use can stay signed in indefinitely.
    expiresIn: 60 * 60 * 24 * 365,
    updateAge: 60 * 60 * 24,
    freshAge: 10 * 60,
    // Only the browser's POST refresh may extend the session. Server component,
    // API and WebSocket reads cannot reliably deliver the matching Set-Cookie.
    deferSessionRefresh: true,
    // Deletion and session revocation must take effect immediately on every device.
    cookieCache: { enabled: false },
  },
  account: {
    additionalFields: {
      issuer: { type: "string", required: true, input: false, returned: false },
    },
    encryptOAuthTokens: true,
    storeStateStrategy: "database",
    accountLinking: {
      enabled: true,
      // A matching email can reuse an account only when both the existing
      // account and the incoming provider have verified it. No provider gets
      // a verification bypass, and profile labels stay unchanged on linking.
      requireLocalEmailVerified: true,
      trustedProviders: [],
      // Different emails are allowed only for deliberate linking from an
      // authenticated account. Automatic linking still requires an email match.
      allowDifferentEmails: true,
      updateUserInfoOnLink: false,
    },
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/review": { window: 60, max: 6 },
      "/sign-in/social": { window: 60, max: 8 },
      "/link-social": { window: 60, max: 8 },
      "/callback/discord": { window: 60, max: 12 },
      "/callback/apple": { window: 60, max: 12 },
      "/callback/google": { window: 60, max: 12 },
    },
  },
  advanced: {
    database: { joins: true },
    cookiePrefix: "pickle-balls",
    useSecureCookies: process.env.NODE_ENV === "production",
    ipAddress: {
      ipAddressHeaders: ["x-forwarded-for", "x-real-ip"],
      disableIpTracking: false,
    },
  },
  plugins: [expo(), reviewLogin, nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
