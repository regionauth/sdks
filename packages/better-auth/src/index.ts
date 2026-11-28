import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { z } from "zod";
import {
  constructScimWebhookEvent,
  createRegionAuthClient,
  type RegionAuthClient,
  type RegionAuthClientOptions,
  type SamlExchangeResult,
  type ScimWebhookEvent,
} from "@regionauth/nextjs";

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
  onSamlUser(
    result: SamlExchangeResult,
    context: { state: string | undefined; request: Request },
  ): void | Promise<void>;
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

function requireRequest(request: Request | undefined): Request {
  if (!request) {
    throw new TypeError("RegionAuth endpoints require an HTTP request");
  }
  return request;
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
          return ctx.json({ ...authorization, state });
        },
      ),
      regionAuthCallback: createAuthEndpoint(
        "/regionauth/callback",
        {
          method: "GET",
          query: callbackQuery,
        },
        async (ctx) => {
          const request = requireRequest(ctx.request);
          const result = await client.exchange(ctx.query.code);
          await options.onSamlUser(result, {
            state: ctx.query.state,
            request,
          });
          return ctx.json(result);
        },
      ),
      regionAuthWebhook: createAuthEndpoint(
        "/regionauth/webhook",
        {
          method: "POST",
        },
        async (ctx) => {
          const request = requireRequest(ctx.request);
          const event = await constructScimWebhookEvent(
            request,
            options.webhookSecret,
          );
          await options.onScimEvent(event, { request });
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
