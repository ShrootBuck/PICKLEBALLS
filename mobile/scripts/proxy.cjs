const { createProxyServer } = require("http-proxy-3");
exports.createApiProxy = (target) => {
  const origin = new URL(target).origin;
  const proxy = createProxyServer({
    target: origin,
    changeOrigin: true,
    ws: true,
  });
  proxy.on("error", (_error, _request, response) => {
    if (response?.writeHead) {
      response.writeHead(502, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ error: "The Pickle Balls API is unavailable." }),
      );
    }
  });
  return (request, response) => {
    const incomingOrigin = request.headers.origin;
    // Preserve CSRF checks for browsers. Only rewrite this server's own Origin.
    if (incomingOrigin && incomingOrigin === `http://${request.headers.host}`)
      request.headers.origin = origin;
    if (request.headers.referer) {
      const referer = new URL(request.headers.referer);
      if (referer.host === request.headers.host)
        request.headers.referer = origin + referer.pathname + referer.search;
    }
    proxy.web(request, response);
  };
};
