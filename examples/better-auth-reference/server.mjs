import { createServer } from "node:http";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { makeSignature } from "better-auth/crypto";
import { regionAuth } from "@regionauth/better-auth";
import { createRegionAuthClient } from "@regionauth/nextjs";

const SECRET = "fd010-reference-secret-value-32ch";
const db = { user: [], session: [], account: [], verification: [] };
const identities = new Map();
const createdThisCallback = [];

const client = createRegionAuthClient({
  apiKey: "ra_test_key",
  region: "ap-southeast-1",
  baseUrl: "http://127.0.0.1:4011",
});

async function signToken(token) {
  return `${token}.${await makeSignature(token, SECRET)}`;
}

async function readSession(cookie) {
  const response = await auth.handler(
    new Request("http://127.0.0.1:3014/api/auth/get-session", {
      headers: cookie ? { cookie } : {},
    }),
  );
  return { status: response.status, body: await response.json() };
}

function revokeCreatedSessions() {
  const tokens = new Set(createdThisCallback.map((session) => session.token));
  db.session = db.session.filter((session) => !tokens.has(session.token));
  createdThisCallback.length = 0;
}

export const auth = betterAuth({
  secret: SECRET,
  baseURL: "http://127.0.0.1:3014",
  database: memoryAdapter(db),
  emailAndPassword: { enabled: true },
  plugins: [
    regionAuth({
      client,
      callbackUrl: "http://127.0.0.1:3014/api/auth/regionauth/callback",
      webhookSecret: "whsec_test",
      identityAdapter: {
        async findUserByIdentity(key) {
          const userId = identities.get(
            `${key.enterpriseOrgId}:${key.connectionId}:${key.subjectId}`,
          );
          const user = db.user.find((row) => row.id === userId);
          return user ? { id: user.id, email: user.email } : null;
        },
        async linkIdentity(userId, key) {
          identities.set(
            `${key.enterpriseOrgId}:${key.connectionId}:${key.subjectId}`,
            userId,
          );
        },
        async createUser(input) {
          const ctx = await auth.$context;
          const created = await ctx.internalAdapter.createUser({
            email: input.email,
            name: input.name,
            emailVerified: input.emailVerified,
          });
          return { id: created.id, email: created.email };
        },
      },
      async onSamlUser(_result, context) {
        const mode = new URL(context.request.url).searchParams.get("mode") || "success";
        const ctx = await auth.$context;
        if (mode === "no-session") return context.user.id;
        if (mode === "takeover") {
          let other = db.user.find((user) => user.email === "other@acme.com");
          if (!other) {
            other = await ctx.internalAdapter.createUser({
              email: "other@acme.com",
              name: "Other User",
              emailVerified: true,
            });
          }
          const session = await ctx.internalAdapter.createSession(other.id);
          createdThisCallback.push(session);
          return other.id;
        }
        const session = await ctx.internalAdapter.createSession(context.user.id);
        createdThisCallback.push(session);
        return context.user.id;
      },
      async onScimEvent() {},
    }),
  ],
});

async function handleCallback(req, res, url) {
  createdThisCallback.length = 0;
  const request = new Request(url, {
    method: "GET",
    headers: { cookie: req.headers.cookie || "" },
  });
  const pluginResponse = await auth.handler(request);
  const pluginText = await pluginResponse.text();
  let pluginBody = null;
  try {
    pluginBody = JSON.parse(pluginText);
  } catch {
    pluginBody = { raw: pluginText };
  }

  const pluginFailed =
    pluginResponse.status !== 200 ||
    Boolean(pluginBody?.error) ||
    typeof pluginBody?.linkedUserId !== "string";
  if (pluginFailed) {
    revokeCreatedSessions();
    const status =
      pluginBody?.error === "email_only_takeover_refused"
        ? 403
        : pluginResponse.status === 200
          ? 400
          : pluginResponse.status;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({
      error: pluginBody?.error || "callback_failed",
      pluginStatus: pluginResponse.status,
      sessionSet: false,
    }));
    return;
  }

  const created = createdThisCallback.at(-1);
  if (!created) {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({
      error: "session_missing",
      linkedUserId: pluginBody?.linkedUserId || null,
      sessionSet: false,
    }));
    return;
  }

  const signed = await signToken(created.token);
  const cookie = `better-auth.session_token=${signed}`;
  const verified = await readSession(cookie);
  const sessionUserId = verified.body?.user?.id || null;
  if (sessionUserId !== pluginBody.linkedUserId) {
    revokeCreatedSessions();
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({
      error: "session_identity_mismatch",
      linkedUserId: pluginBody.linkedUserId,
      sessionUserId,
      sessionSet: false,
    }));
    return;
  }

  createdThisCallback.length = 0;
  res.writeHead(200, {
    "content-type": "application/json",
    "set-cookie": `${cookie}; HttpOnly; Path=/; SameSite=Lax`,
  });
  res.end(JSON.stringify({
    linkedUserId: pluginBody.linkedUserId,
    sessionUserId,
    email: verified.body.user.email,
    sessionVerified: true,
  }));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1:3014");
  if (url.pathname === "/api/auth/regionauth/callback" && req.method === "GET") {
    await handleCallback(req, res, url);
    return;
  }
  if (url.pathname === "/session") {
    const verified = await readSession(req.headers.cookie || "");
    res.writeHead(verified.status, { "content-type": "application/json" });
    res.end(JSON.stringify(verified.body));
    return;
  }
  if (url.pathname === "/debug") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      sessions: db.session.map((session) => ({ userId: session.userId })),
    }));
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });
  const response = await auth.handler(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});

server.listen(3014, "127.0.0.1", () => {
  console.log("better-auth reference listening on 3014");
});
