import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const codes = new Map();

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString("utf8");
  const url = new URL(req.url ?? "/", "http://127.0.0.1");

  if (req.method === "POST" && url.pathname === "/v1/saml/authorize") {
    const payload = JSON.parse(body || "{}");
    const requestId = `req_${randomUUID()}`;
    const code = `ra_code_${randomUUID()}`;
    codes.set(code, {
      user: {
        id: "usr_subject_demo",
        email: "demo@acme.com",
        firstName: "Demo",
        lastName: "User",
        groups: ["engineering"],
      },
      enterpriseOrgId: "org_acme",
      connectionId: "saml_acme",
      state: payload.state,
    });
    const ssoUrl = `http://127.0.0.1:4011/idp/sso?code=${encodeURIComponent(code)}&state=${encodeURIComponent(payload.state ?? "")}&redirect_uri=${encodeURIComponent(payload.redirectUri ?? "")}`;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ssoUrl, requestId }));
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/saml/token") {
    const payload = JSON.parse(body || "{}");
    const identity = codes.get(payload.code);
    if (!identity) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "invalid_code" }));
      return;
    }
    codes.delete(payload.code);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      user: identity.user,
      enterpriseOrgId: identity.enterpriseOrgId,
      connectionId: identity.connectionId,
    }));
    return;
  }

  if (req.method === "GET" && url.pathname === "/idp/sso") {
    const redirectUri = url.searchParams.get("redirect_uri");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!redirectUri || !code) {
      res.writeHead(400, { "content-type": "text/plain" });
      res.end("missing");
      return;
    }
    const next = new URL(redirectUri);
    next.searchParams.set("code", code);
    if (state) next.searchParams.set("state", state);
    res.writeHead(302, { location: next.toString() });
    res.end();
    return;
  }

  res.writeHead(404);
  res.end("not found");
});

server.listen(4011, "127.0.0.1", () => {
  console.log("mock regionauth listening on 4011");
});
