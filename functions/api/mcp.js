// Cloudflare Pages Function for /api/mcp. It runs the same handler as api/mcp.js
// (written for a Node-style req/res pair), so the endpoint behaves the same on any host.
import handler from "../../api/mcp.js";

/** Collects what a Node-style handler writes, then turns it into a Response. */
class NodeStyleResponse {
  constructor() {
    this.code = 200;
    this.headers = new Headers();
    this.body = null;
  }

  setHeader(key, value) {
    this.headers.set(key, String(value));
    return this;
  }

  status(code) {
    this.code = code;
    return this;
  }

  json(value) {
    this.headers.set("Content-Type", "application/json; charset=utf-8");
    this.body = JSON.stringify(value);
    return this;
  }

  end() {
    return this;
  }

  toResponse() {
    return new Response(this.body, { status: this.code, headers: this.headers });
  }
}

export async function onRequest({ request }) {
  const res = new NodeStyleResponse();
  const body = request.method === "POST" ? await request.text() : undefined;
  handler({ method: request.method, body: body === "" ? undefined : body }, res);
  return res.toResponse();
}
