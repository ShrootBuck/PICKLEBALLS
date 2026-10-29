import { availableParallelism } from "node:os";
import { resolve } from "node:path";
import { withPostHogConfig } from "@posthog/nextjs-config";
import type { NextConfig } from "next";
import { releaseCommit } from "./lib/release-id";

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
  ...(process.env.PB_TEST_DATABASE === "disposable-docker" &&
  process.env.PB_TEST_BUILD === "1"
    ? {
        webpack(config, { webpack }) {
          // The disposable browser fixture exercises the real chat UI/controller
          // against a local SDK double. Production never imports this module.
          config.plugins.push(
            new webpack.NormalModuleReplacementPlugin(
              /[/\\]lib[/\\]posthog-support-client(?:\.ts)?$/,
              resolve(process.cwd(), "tests/fixtures/support-client.ts"),
            ),
          );
          return config;
        },
      }
    : {}),
  skipTrailingSlashRedirect: true,
  ...(process.env.PB_TEST_DATABASE
    ? { env: { NEXT_PUBLIC_POSTHOG_ENABLED: "false" } }
    : {}),
  deploymentId: releaseCommit || undefined,
  // Docker's shared checks already typechecked this exact source. Local builds
  // keep Next's default typecheck, and bun run typecheck remains available.
  typescript: {
    ignoreBuildErrors: process.env.PB_BUILD_TYPECHECKED === "true",
  },
  experimental: { cpus: availableParallelism() },
  output: process.env.PB_SELF_HOSTED === "true" ? "standalone" : undefined,
  devIndicators:
    process.env.PB_TEST_DATABASE === "disposable-docker" ? false : undefined,
  distDir: process.env.PB_TEST_BUILD === "1" ? ".next-browser" : ".next",
  reactCompiler: true,
  serverExternalPackages: ["ws"],
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/api/realtime",
          destination: `http://127.0.0.1:${process.env.PB_REALTIME_PORT || "3010"}/api/realtime`,
        },
      ],
    };
  },
  async headers() {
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
            value: `default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob: https://cdn.discordapp.com https://fav.farm ${mediaOrigin}; media-src 'self' blob: ${mediaOrigin}; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; connect-src 'self' ${websocketOrigin.origin} ${mediaOrigin}; worker-src 'self' blob:`,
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
      {
        source: "/icon",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/apple-icon",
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

// The upload credential exists only in the web build environment, never NEXT_PUBLIC.
export default process.env.POSTHOG_API_KEY && !process.env.PB_TEST_DATABASE
  ? withPostHogConfig(nextConfig, {
      personalApiKey: process.env.POSTHOG_API_KEY,
      projectId: process.env.POSTHOG_PROJECT_ID,
      host: "https://us.posthog.com",
      sourcemaps: {
        enabled: true,
        releaseName: "pickleballs-web",
        releaseVersion: releaseCommit ?? undefined,
        deleteAfterUpload: true,
      },
    })
  : nextConfig;
