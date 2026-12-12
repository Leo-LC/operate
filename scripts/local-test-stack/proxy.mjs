/**
 * TEST ONLY — thin proxy that exposes the local PostgREST under the URL shape
 * supabase-js expects (`${SUPABASE_URL}/rest/v1/...`). Runs on port 3002;
 * PostgREST listens on 3003. No secrets, no persistence.
 * Usage: node scripts/local-test-stack/proxy.mjs
 */
import http from "node:http";

const PGR_PORT = 3003;
const PORT = 3002;

const server = http.createServer((req, res) => {
  const rewritten = req.url.replace(/^\/rest\/v1/, "");
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    const headers = { ...req.headers };
    headers.host = `127.0.0.1:${PGR_PORT}`;
    delete headers.connection;
    delete headers["accept-encoding"];
    const upstream = http.request(
      {
        hostname: "127.0.0.1",
        port: PGR_PORT,
        path: rewritten || "/",
        method: req.method,
        headers,
      },
      (up) => {
        res.writeHead(up.statusCode ?? 500, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", (err) => {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: `proxy: ${String(err)}` }));
    });
    if (body.length > 0) upstream.write(body);
    upstream.end();
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[rest-proxy] :${PORT} -> postgrest :${PGR_PORT}`);
});
