import { describe, expect, it, vi } from "vitest";
import {
  regionAuth,
  type IdentityAdapter,
  type LinkedApplicationUser,
} from "./index.js";

const exchange = {
  user: {
    id: "usr_subject_new",
    email: "ceo@victim.example",
    firstName: "New",
    lastName: "Subject",
    groups: [],
  },
  enterpriseOrgId: "org_other",
  connectionId: "saml_other",
};

type CallbackEndpoint = {
  (input: unknown): Promise<Response | unknown>;
  handler?: (ctx: unknown) => Promise<unknown>;
};

async function invokeCallback(
  endpoint: CallbackEndpoint,
  ctx: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  if (typeof endpoint.handler === "function") {
    const result = await endpoint.handler(ctx);
    if (result instanceof Response) {
      return { status: result.status, body: await result.json() };
    }
    if (result && typeof result === "object" && "status" in result && "body" in result) {
      const shaped = result as { status: number; body: unknown };
      return shaped;
    }
    return { status: 200, body: result };
  }
  const result = await endpoint({
    ...ctx,
    request: ctx.request,
  });
  if (result instanceof Response) {
    return { status: result.status, body: await result.clone().json() };
  }
  if (result && typeof result === "object" && "error" in result) {
    const error = (result as { error?: string }).error;
    return {
      status: error === "email_only_takeover_refused" ? 403 : 400,
      body: result,
    };
  }
  return { status: 200, body: result };
}

function jsonContext() {
  return {
    query: { code: "ra_code_takeover", state: "state_1" },
    request: new Request(
      "https://app.example.com/api/auth/regionauth/callback?code=ra_code_takeover&state=state_1",
    ),
    json: (body: unknown, init?: { status?: number }) =>
      Response.json(body, { status: init?.status ?? 200 }),
  };
}

describe("regionAuth callback identity binding", () => {
  it("refuses an email-only callback that would sign in a different user", async () => {
    const users = new Map<string, LinkedApplicationUser>([
      ["usr_victim", { id: "usr_victim", email: "ceo@victim.example" }],
    ]);
    let created = 0;
    const adapter: IdentityAdapter = {
      findUserByEmail: async (email) => {
        for (const user of users.values()) {
          if (user.email === email) return user;
        }
        return null;
      },
      findUserByIdentity: async () => null,
      linkIdentity: async () => undefined,
      createUser: async (input) => {
        created += 1;
        const user = { id: `usr_${created + 1}`, email: input.email };
        users.set(user.id, user);
        return user;
      },
    };

    let signedIn: string | null = null;
    const plugin = regionAuth({
      callbackUrl: "https://app.example.com/api/auth/regionauth/callback",
      webhookSecret: "whsec_test",
      client: {
        region: "eu-central-1",
        baseUrl: "https://eu.regionauth.com",
        authorize: vi.fn(),
        exchange: vi.fn().mockResolvedValue(exchange),
      },
      identityAdapter: adapter,
      onSamlUser: async (result) => {
        const byEmail = await adapter.findUserByEmail?.(result.user.email);
        signedIn = byEmail?.id ?? null;
        return byEmail?.id;
      },
      onScimEvent: vi.fn(),
    });

    const endpoint = plugin.endpoints.regionAuthCallback as unknown as CallbackEndpoint;
    const outcome = await invokeCallback(endpoint, jsonContext());
    expect(signedIn).toBe("usr_victim");
    expect(outcome.status).toBe(403);
    expect(outcome.body).toEqual({ error: "email_only_takeover_refused" });
  });

  it("signs in the linked user and returns that identity", async () => {
    const adapter: IdentityAdapter = {
      findUserByIdentity: async () => null,
      linkIdentity: async () => undefined,
      createUser: async (input) => ({ id: "usr_linked", email: input.email }),
    };
    let received: LinkedApplicationUser | undefined;
    const plugin = regionAuth({
      callbackUrl: "https://app.example.com/api/auth/regionauth/callback",
      webhookSecret: "whsec_test",
      client: {
        region: "eu-central-1",
        baseUrl: "https://eu.regionauth.com",
        authorize: vi.fn(),
        exchange: vi.fn().mockResolvedValue(exchange),
      },
      identityAdapter: adapter,
      onSamlUser: async (_result, context) => {
        received = context.user;
        return context.user.id;
      },
      onScimEvent: vi.fn(),
    });

    const endpoint = plugin.endpoints.regionAuthCallback as unknown as CallbackEndpoint;
    const outcome = await invokeCallback(endpoint, jsonContext());
    expect(received?.id).toBe("usr_linked");
    expect(outcome.status).toBe(200);
    expect(outcome.body).toMatchObject({ linkedUserId: "usr_linked" });
  });

  it("accepts a returned linked user id even when the handler sets no session cookie", async () => {
    const adapter: IdentityAdapter = {
      findUserByIdentity: async () => ({ id: "usr_linked", email: "ceo@victim.example" }),
      linkIdentity: async () => undefined,
      createUser: async (input) => ({ id: "usr_linked", email: input.email }),
    };
    const plugin = regionAuth({
      callbackUrl: "https://app.example.com/api/auth/regionauth/callback",
      webhookSecret: "whsec_test",
      client: {
        region: "eu-central-1",
        baseUrl: "https://eu.regionauth.com",
        authorize: vi.fn(),
        exchange: vi.fn().mockResolvedValue(exchange),
      },
      identityAdapter: adapter,
      onSamlUser: async (_result, context) => context.user.id,
      onScimEvent: vi.fn(),
    });

    const endpoint = plugin.endpoints.regionAuthCallback as unknown as CallbackEndpoint;
    const outcome = await invokeCallback(endpoint, jsonContext());
    expect(outcome.status).toBe(200);
    expect(outcome.body).toMatchObject({ linkedUserId: "usr_linked" });
  });
});
