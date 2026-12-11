import { availableParallelism } from "node:os";
import type { NextConfig } from "next";
import { releaseCommit } from "./lib/release-id";

import { SESSION_COOKIES } from "./lib/session-cookies";

const storageEndpoint =
  process.env.S3_PUBLIC_ENDPOINT || process.env.S3_ENDPOINT;
const websocketOrigin = new URL(
  process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
);
websocketOrigin.protocol =
  websocketOrigin.protocol === "https:" ? "wss:" : "ws:";
const mediaOrigin =
  process.env.PB_TEST_DATABASE === "disposable-docker" &&
  process.env.PB_TEST_R2_ENDPOINT
    ? new URL(process.env.PB_TEST_R2_ENDPOINT).origin
    : storageEndpoint
      ? new URL(storageEndpoint).origin
      : process.env.R2_ACCOUNT_ID &&
          /^[a-f0-9]{32}$/.test(process.env.R2_ACCOUNT_ID)
        ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
        : "";

const nextConfig: NextConfig = {
  skipTrailingSlashRedirect: true,
  deploymentId: releaseCommit || undefined,
  // Docker's shared checks already typechecked this exact source. Local builds
  // keep Next's default typecheck, and bun run typecheck remains available.
  typescript: {
    ignoreBuildErrors: process.env.PB_BUILD_TYPECHECKED === "true",
  },
  experimental: { cpus: availableParallelism(), globalNotFound: true },
  output: process.env.PB_SELF_HOSTED === "true" ? "standalone" : undefined,
  devIndicators:
    process.env.PB_TEST_DATABASE === "disposable-docker" ? false : undefined,
  distDir: process.env.PB_TEST_BUILD === "1" ? ".next-browser" : ".next",
  reactCompiler: true,
  serverExternalPackages: ["ws"],
  async redirects() {
    return [{ source: "/welcome", destination: "/", permanent: false }];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/",
          missing: SESSION_COOKIES.map((key) => ({
            type: "cookie" as const,
            key,
          })),
          destination: "/welcome",
        },
        {
          source: "/api/realtime",
          destination: `http://127.0.0.1:${process.env.PB_REALTIME_PORT || "3010"}/api/realtime`,
        },
      ],
    };
  },
  async headers() {
    const fixture = process.env.PB_TEST_DATABASE === "disposable-docker";
    const adParent = fixture
      ? "http://localhost:3317"
      : "https://pickle-balls.com";
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          {
            key: "Content-Security-Policy",
            value: `default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob: https://cdn.discordapp.com https://*.googleusercontent.com https://fav.farm ${mediaOrigin}; media-src 'self' blob: ${mediaOrigin}; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; connect-src 'self' ${websocketOrigin.origin} ${mediaOrigin}; worker-src 'self' blob:${fixture ? "; frame-src 'self' http://127.0.0.1:3317" : ""}`,
          },
        ],
      },
      {
        source: "/ad-frame.html",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin" },
          {
            key: "Content-Security-Policy",
            value: `sandbox allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src https:; script-src 'unsafe-inline' https:${fixture ? " http://127.0.0.1:3318" : ""}; style-src 'unsafe-inline' https:; img-src https: data:; frame-ancestors ${adParent}; base-uri 'none'; form-action 'none'; object-src 'none'`,
          },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/icons/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
