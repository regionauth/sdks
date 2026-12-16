# RegionAuth SDKs

Region-pinned enterprise SAML and SCIM for TypeScript applications. The SDKs
use the platform Fetch API and Web Crypto API, so they work in modern Node.js,
Next.js route handlers, and edge-compatible runtimes without Node crypto
polyfills.

## Packages

| Package | Version | Use it for |
| --- | --- | --- |
| `@regionauth/nextjs` | `0.2.1` | Regional client, App Router handlers, and verified SCIM webhooks |
| `@regionauth/better-auth` | `0.2.1` | Better Auth authorize, callback, and webhook endpoints |

Install the current npm `latest` (`0.2.1`). Do not pin unpublished versions.
Do not install `0.1.0` and then copy a newer example. `0.1.0` does not provide
`identityAdapter`, and it is not recommended for a new production integration
unless the application implements persistence, session creation, and redirect
checks itself.

Installing a package is not a finished integration. You still need API keys,
identity persistence, session creation, and SCIM handling before SSO is
production-ready.

## Next.js setup

Install the SDK:

```bash
pnpm add @regionauth/nextjs@0.2.1
```

Create a server-only client:

```ts
// lib/regionauth.ts
import { createRegionAuthClient } from "@regionauth/nextjs";

export const regionAuth = createRegionAuthClient({
  apiKey: process.env.REGIONAUTH_API_KEY!,
  region: "ap-southeast-1",
});
```

Add the three App Router handlers:

```ts
// lib/regionauth-handlers.ts
import { createRegionAuthRouteHandlers } from "@regionauth/nextjs";
import { regionAuth } from "./regionauth";

export const handlers = createRegionAuthRouteHandlers({
  client: regionAuth,
  callbackUrl: `${process.env.APP_URL}/api/regionauth/callback`,
  webhookSecret: process.env.REGIONAUTH_WEBHOOK_SECRET!,
  async onSamlUser(result) {
    const key = `${result.enterpriseOrgId}:${result.connectionId}:${result.user.id}`;
    // Persist this identity key in the application database.
    // Create the application session for that linked user.
    // Do not link or sign in an account by email alone.
    return key;
  },
  async onScimEvent(event) {
    // This switch is exhaustive over the verified event union.
    switch (event.type) {
      case "user.provisioned":
      case "user.updated":
      case "user.deactivated":
        console.info(event.userId, event.active);
        break;
      case "group.updated":
        console.info(event.groupId, event.memberCount);
        break;
    }
  },
  successRedirect: "/dashboard",
});
```

`successRedirect` must stay on the application origin. A relative path is resolved against the callback request. An absolute URL on another origin, including HTTPS, is rejected with `unsafe_redirect`.

```ts
// app/api/regionauth/authorize/route.ts
import { handlers } from "@/lib/regionauth-handlers";
export const POST = handlers.authorize;
```

```ts
// app/api/regionauth/callback/route.ts
import { handlers } from "@/lib/regionauth-handlers";
export const GET = handlers.callback;
```

```ts
// app/api/regionauth/webhook/route.ts
import { handlers } from "@/lib/regionauth-handlers";
export const POST = handlers.webhook;
```

Start SSO from your sign-in page:

```ts
const response = await fetch("/api/regionauth/authorize", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ domain: "acme.com" }),
});
const { ssoUrl } = await response.json();
window.location.assign(ssoUrl);
```

The callback exchanges the single-use `ra_code_…` code in the selected
RegionAuth region. The webhook handler verifies the exact raw request body
against `X-RegionAuth-Signature`, enforces a five-minute timestamp tolerance,
and only then parses the strict SCIM event union.

## Better Auth setup

Install the plugin beside Better Auth:

```bash
pnpm add better-auth@1.7.28 @regionauth/better-auth@0.2.1 @regionauth/nextjs@0.2.1
```

The example below is the published `0.2.1` plugin contract.

```ts
// auth.ts
import { betterAuth } from "better-auth";
import { regionAuth } from "@regionauth/better-auth";

export const auth = betterAuth({
  database: /* your Better Auth adapter */,
  plugins: [
    regionAuth({
      callbackUrl: `${process.env.APP_URL}/api/auth/regionauth/callback`,
      webhookSecret: process.env.REGIONAUTH_WEBHOOK_SECRET!,
      clientOptions: {
        apiKey: process.env.REGIONAUTH_API_KEY!,
        region: "ap-southeast-1",
      },
      identityAdapter: {
        async findUserByIdentity(key) {
          // Look up the application user by organization, connection, and subject.
          void key;
          return null;
        },
        async linkIdentity(userId, key) {
          // Store the identity key on that application user. Do not link by email.
          void userId;
          void key;
        },
        async createUser(input) {
          // Create the application user after the identity lookup misses.
          return { id: "usr_example", email: input.email };
        },
      },
      async onSamlUser(_result, context) {
        // Create the application session for context.user.id, then return that id.
        // The plugin checks the returned id. It does not inspect the session cookie.
        return { userId: context.user.id };
      },
      async onScimEvent(event) {
        // Provision, update, or deactivate your application's users/groups.
        console.info(event.type);
      },
    }),
  ],
});
```

The plugin uses Better Auth's public `BetterAuthPlugin` and
`createAuthEndpoint` APIs and contributes:

- `POST /api/auth/regionauth/authorize`
- `GET /api/auth/regionauth/callback`
- `POST /api/auth/regionauth/webhook`

`identityAdapter` links the SSO user by organization, connection, and immutable
subject. `onSamlUser` creates the application session for `context.user` and
returns that user's id. The plugin refuses a missing or different id. It does
not inspect the session cookie, and it does not guess how the Better Auth
schema stores that session.

## Use the regional client directly

```ts
const authorization = await regionAuth.authorize({
  domain: "acme.com",
  redirectUri: "https://app.example.com/api/regionauth/callback",
  state: crypto.randomUUID(),
});

// Redirect the browser to authorization.ssoUrl.
const identity = await regionAuth.exchange("ra_code_...");
```

`apiKey` remains server-side. Never put it in a client component or a
`NEXT_PUBLIC_` environment variable.

## Data residency and compliance

Selecting a region fixes every SAML authorize/exchange call to that regional
data-plane hostname. Singapore (`ap-southeast-1`) is the only live production
data plane. Additional regions are not available to provision.

| Region | Data location | Status | Compliance alignment | Host |
| --- | --- | --- | --- | --- |
| `ap-southeast-1` | Singapore | Live | MAS TRM, PDPA | `sg.regionauth.com` |
| `ap-south-1` | Mumbai | Not available to provision | DPDP Act | `in.regionauth.com` |
| `eu-central-1` | Frankfurt | Not available to provision | GDPR | `eu.regionauth.com` |

Compliance alignment is not legal advice. Your application remains
responsible for retention, access controls, and downstream data handling.

## Webhook security

RegionAuth signs `timestamp + "." + rawBody` with HMAC-SHA256 and sends:

```text
X-RegionAuth-Signature: t=1800000000,v1=<64 lowercase hex characters>
```

If you use a custom handler, call `constructScimWebhookEvent(request, secret)`
before reading or parsing the body. Do not re-serialize JSON before verifying
it.

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm pack:candidate
pnpm test:reference
```

`pnpm pack:candidate` packs both packages with pnpm and rejects a tarball that still contains `workspace:`. `pnpm test:reference` installs those tarballs into the Better Auth reference and checks session identity after a successful callback and after a failed callback. The repository workflow `sdk-candidate` runs the same checks.

Both packages build ESM, CommonJS, source maps, and TypeScript declarations
with tsup.

## License

MIT
