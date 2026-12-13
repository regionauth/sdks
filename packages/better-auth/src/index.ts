import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { z } from "zod";
import {
  assertHttpsSsoUrl,
  constructScimWebhookEvent,
  createRegionAuthClient,
  type RegionAuthClient,
  type RegionAuthClientOptions,
  type SamlExchangeResult,
  type ScimWebhookEvent,
} from "@regionauth/nextjs";

export type IdentityLinkKey = {
  enterpriseOrgId: string;
  connectionId: string;
  subjectId: string;
};

export type IdentityAdapter = {
  findUserByEmail?: (email: string) => Promise<{ id: string; email: string } | null>;
  findUserByIdentity: (
    key: IdentityLinkKey,
  ) => Promise<{ id: string; email: string } | null>;
  linkIdentity: (userId: string, key: IdentityLinkKey) => Promise<void>;
  findLegacyMigrationCandidate?: (
    key: IdentityLinkKey,
    email: string,
  ) => Promise<{ id: string; email: string } | null>;
  createUser: (input: {
    email: string;
    name: string;
    emailVerified: boolean;
  }) => Promise<{ id: string; email: string }>;
};

export class IdentityLinkRequiredError extends Error {
  readonly code = "identity_link_required" as const;
  constructor() {
    super("SSO users must be linked by organization, connection, and immutable subject");
    this.name = "IdentityLinkRequiredError";
  }
}

export class EmailOnlyTakeoverError extends Error {
  readonly code = "email_only_takeover_refused" as const;
  constructor() {
    super("SSO sign-in must use the user linked by organization, connection, and immutable subject");
    this.name = "EmailOnlyTakeoverError";
  }
}

export type LinkedApplicationUser = { id: string; email: string };

export type SamlSignInResult =
  | void
  | string
  | { id?: string; userId?: string; user?: { id?: string } };

function signedInUserId(value: SamlSignInResult): string | null {
  if (typeof value === "string" && value) return value;
  if (!value || typeof value !== "object") return null;
  if (typeof value.id === "string" && value.id) return value.id;
  if (typeof value.userId === "string" && value.userId) return value.userId;
  if (typeof value.user?.id === "string" && value.user.id) return value.user.id;
  return null;
}

/**
 * The plugin signs in the linked application user. An email-only lookup that
 * returns a different user is refused.
 */
export function assertSignedInLinkedUser(
  linked: LinkedApplicationUser,
  handlerResult: SamlSignInResult,
): void {
  const signedIn = signedInUserId(handlerResult);
  if (!signedIn || signedIn !== linked.id) {
    throw new EmailOnlyTakeoverError();
  }
}

/**
 * Link an SSO login by organization, connection, and immutable subject.
 * Email is not a linking key. A legacy candidate is used only when the adapter
 * returns one for the same organization and connection.
 */
export async function linkSamlIdentity(
  adapter: IdentityAdapter | undefined,
  result: SamlExchangeResult,
): Promise<{ id: string; email: string }> {
  if (!adapter?.findUserByIdentity || !adapter.linkIdentity) {
    throw new IdentityLinkRequiredError();
  }
  if (!result.enterpriseOrgId || !result.connectionId || !result.user.id) {
    throw new IdentityLinkRequiredError();
  }
  const key: IdentityLinkKey = {
    enterpriseOrgId: result.enterpriseOrgId,
    connectionId: result.connectionId,
    subjectId: result.user.id,
  };
  const existing = await adapter.findUserByIdentity(key);
  if (existing) return existing;

  if (adapter.findLegacyMigrationCandidate) {
    const legacy = await adapter.findLegacyMigrationCandidate(key, result.user.email);
    if (legacy) {
      await adapter.linkIdentity(legacy.id, key);
      return legacy;
    }
  }

  const name =
    [result.user.firstName, result.user.lastName].filter(Boolean).join(" ") ||
    result.user.email;
  const created = await adapter.createUser({
    email: result.user.email,
    name,
    emailVerified: true,
  });
  try {
    await adapter.linkIdentity(created.id, key);
    return created;
  } catch (err) {
    const winner = await adapter.findUserByIdentity(key);
    if (!winner) throw err;
    return winner;
  }
}

export type RegionAuthPluginOptions = {
  /**
   * A preconfigured client. Use this or `clientOptions`, but not both.
   */
  client?: RegionAuthClient;
  clientOptions?: RegionAuthClientOptions;
  /** Absolute URL registered as RegionAuth's SAML callback. */
  callbackUrl: string;
  webhookSecret: string;
  /**
   * Persist/link the enterprise identity and establish a session using your
   * application's Better Auth user model.
   */
  /**
   * Application-owned identity store. Email lookup must not link SSO accounts.
   * When omitted, the callback fails closed with identity_link_required.
   */
  identityAdapter?: IdentityAdapter;
  /**
   * Establish the application session for `context.user`, the user linked by
   * organization, connection, and immutable subject. Return that user's id.
   * Looking the account up by email and signing in a different user is refused.
   */
  onSamlUser(
    result: SamlExchangeResult,
    context: {
      state: string | undefined;
      request: Request;
      user: LinkedApplicationUser;
    },
  ): SamlSignInResult | Promise<SamlSignInResult>;
  onScimEvent(
    event: ScimWebhookEvent,
    context: { request: Request },
  ): void | Promise<void>;
};

function getClient(options: RegionAuthPluginOptions): RegionAuthClient {
  if (options.client && options.clientOptions) {
    throw new TypeError("Provide either client or clientOptions, not both");
  }
  if (options.client) return options.client;
  if (options.clientOptions) return createRegionAuthClient(options.clientOptions);
  throw new TypeError("RegionAuth requires client or clientOptions");
}

const authorizeBody = z.object({
  domain: z.string().min(1),
  state: z.string().min(1).optional(),
});

const callbackQuery = z.object({
  code: z.string().min(1),
  state: z.string().optional(),
});

/**
 * Adds RegionAuth endpoints to Better Auth:
 * - `POST /regionauth/authorize`
 * - `GET /regionauth/callback`
 * - `POST /regionauth/webhook`
 */
export function regionAuth(
  options: RegionAuthPluginOptions,
) {
  const client = getClient(options);

  return {
    id: "regionauth",
    version: "0.2.1",
    endpoints: {
      regionAuthAuthorize: createAuthEndpoint(
        "/regionauth/authorize",
        {
          method: "POST",
          body: authorizeBody,
        },
        async (ctx) => {
          const state = ctx.body.state ?? crypto.randomUUID();
          const authorization = await client.authorize({
            domain: ctx.body.domain,
            redirectUri: options.callbackUrl,
            state,
          });
          try {
            return ctx.json({
              ...authorization,
              ssoUrl: assertHttpsSsoUrl(authorization.ssoUrl),
              state,
            });
          } catch {
            return ctx.json({ error: "unsafe_sso_url" }, { status: 502 });
          }
        },
      ),
      regionAuthCallback: createAuthEndpoint(
        "/regionauth/callback",
        {
          method: "GET",
          query: callbackQuery,
          requireRequest: true,
          metadata: {
            scope: "http",
            noStore: true,
          },
        },
        async (ctx) => {
          const result = await client.exchange(ctx.query.code);
          let linked: LinkedApplicationUser;
          try {
            linked = await linkSamlIdentity(options.identityAdapter, result);
          } catch (err) {
            if (err instanceof IdentityLinkRequiredError) {
              return ctx.json({ error: "identity_link_required" }, { status: 400 });
            }
            throw err;
          }
          try {
            const signedIn = await options.onSamlUser(result, {
              state: ctx.query.state,
              request: ctx.request,
              user: linked,
            });
            assertSignedInLinkedUser(linked, signedIn);
          } catch (err) {
            if (err instanceof EmailOnlyTakeoverError) {
              return ctx.json(
                { error: "email_only_takeover_refused" },
                { status: 403 },
              );
            }
            throw err;
          }
          return ctx.json({ ...result, linkedUserId: linked.id });
        },
      ),
      regionAuthWebhook: createAuthEndpoint(
        "/regionauth/webhook",
        {
          method: "POST",
          requireRequest: true,
          disableBody: true,
          metadata: {
            scope: "http",
            noStore: true,
            allowedMediaTypes: ["application/json"],
          },
        },
        async (ctx) => {
          const event = await constructScimWebhookEvent(
            ctx.request,
            options.webhookSecret,
          );
          await options.onScimEvent(event, { request: ctx.request });
          return ctx.json({ received: true });
        },
      ),
    },
    options,
  } satisfies BetterAuthPlugin;
}

export type {
  RegionAuthClient,
  RegionAuthClientOptions,
  RegionAuthUser,
  SamlExchangeResult,
  ScimWebhookEvent,
} from "@regionauth/nextjs";
