# RegionAuth SDKs

Region-pinned enterprise SAML and SCIM for TypeScript applications. The SDKs
use the platform Fetch API and Web Crypto API, so they work in modern Node.js,
Next.js route handlers, and edge-compatible runtimes without Node crypto
polyfills.

## Packages

| Package | Version | Use it for |
| --- | --- | --- |
| `@regionauth/nextjs` | `0.1.0` | Regional client, App Router handlers, and verified SCIM webhooks |
| `@regionauth/better-auth` | `0.1.0` | Better Auth authorize, callback, and webhook endpoints |

## 15-minute Next.js setup

Install the SDK:

```bash
pnpm add @regionauth/nextjs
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
  async onSamlUser({ user, enterpriseOrgId }) {
    // Upsert user by user.email and attach enterpriseOrgId in your database.
    console.info("SAML user", user.email, enterpriseOrgId);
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

## 15-minute Better Auth setup

Install the plugin beside Better Auth:

```bash
pnpm add better-auth @regionauth/better-auth
```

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
        region: "eu-central-1",
      },
      async onSamlUser({ user, enterpriseOrgId }) {
        // Link/upsert the profile using your Better Auth adapter and establish
        // the application session according to your account-linking policy.
        console.info(user.email, enterpriseOrgId);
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

`onSamlUser` deliberately owns user linking and session policy: the plugin
does not guess how your Better Auth schema maps enterprise identities.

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
data-plane hostname.

| Region | Data location | Compliance alignment | Host |
| --- | --- | --- | --- |
| `ap-southeast-1` | Singapore | MAS TRM, PDPA | `sg.regionauth.com` |
| `ap-south-1` | Mumbai | DPDP Act | `in.regionauth.com` |
| `eu-central-1` | Frankfurt | GDPR | `eu.regionauth.com` |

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
```

Both packages build ESM, CommonJS, source maps, and TypeScript declarations
with tsup.

## License

MIT
