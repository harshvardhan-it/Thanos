// worker/src/index.ts
var ALLOWED_REQUEST_HEADERS = "Authorization, Content-Type, X-Thanos-User-Id, Accept, Origin";
var src_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const origin = request.headers.get("Origin");
      if (request.method === "OPTIONS") {
        const headers2 = new Headers({
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": ALLOWED_REQUEST_HEADERS,
          "Access-Control-Max-Age": "600"
        });
        if (origin) {
          headers2.set("Access-Control-Allow-Origin", origin);
          headers2.set("Vary", "Origin");
        }
        return new Response(null, { status: 204, headers: headers2 });
      }
      const target = `${env.BACKEND_URL}${url.pathname}${url.search}`;
      const headers = new Headers();
      request.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (lower === "host" || lower === "content-length" || lower === "connection" || lower === "accept-encoding") {
          return;
        }
        headers.set(key, value);
      });
      headers.set("accept-encoding", "identity");
      const init = {
        method: request.method,
        headers
      };
      if (request.method !== "GET" && request.method !== "HEAD") {
        init.body = request.body;
        init.duplex = "half";
      }
      const upstream = await fetch(target, init);
      const responseHeaders = new Headers();
      upstream.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (lower.startsWith("access-control-") || lower === "content-length" || lower === "connection") {
          return;
        }
        responseHeaders.set(key, value);
      });
      if (origin) {
        responseHeaders.set("Access-Control-Allow-Origin", origin);
        responseHeaders.set("Vary", "Origin");
      }
      return new Response(upstream.body, {
        status: upstream.status,
        headers: responseHeaders
      });
    }
    if (request.method === "GET" || request.method === "HEAD") {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404)
        return asset;
      const index = await env.ASSETS.fetch(
        new Request(new URL("/index.html", url), request)
      );
      return new Response(index.body, {
        status: 200,
        headers: index.headers
      });
    }
    return env.ASSETS.fetch(request);
  }
};
export {
  src_default as default
};
//# sourceMappingURL=index.js.map
