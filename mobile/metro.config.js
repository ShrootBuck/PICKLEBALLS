const { getDefaultConfig } = require("expo/metro-config");
const { createApiProxy } = require("./scripts/proxy.cjs");
const config = getDefaultConfig(__dirname);
config.watchFolders = [require("node:path").resolve(__dirname, "..")];
const proxy = createApiProxy(
  process.env.PB_API_PROXY_TARGET || "http://localhost:3000",
);
config.server.enhanceMiddleware = (middleware) => (request, response, next) =>
  request.url?.startsWith("/api/")
    ? proxy(request, response)
    : middleware(request, response, next);
module.exports = config;
