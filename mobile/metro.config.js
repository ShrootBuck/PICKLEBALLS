const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");
const { createApiProxy } = require("./scripts/proxy.cjs");
const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, "..")];
// Shared modules outside mobile/ also resolve dependencies from the app install.
config.resolver.nodeModulesPaths = [
  path.join(__dirname, "node_modules"),
  ...config.resolver.nodeModulesPaths,
];
const proxy = createApiProxy(
  process.env.PB_API_PROXY_TARGET || "http://localhost:3000",
);
config.server.enhanceMiddleware = (middleware) => (request, response, next) =>
  request.url?.startsWith("/api/")
    ? proxy(request, response)
    : middleware(request, response, next);
module.exports = config;
