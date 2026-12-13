# `@regionauth/nextjs`

Region-aware SAML and SCIM helpers for Next.js App Router handlers.

This package is candidate `0.2.1`. It is unpublished. npm currently serves `@regionauth/nextjs@0.1.0`. Do not mix a `0.2.1` example with a `0.1.0` install.

This public package is distinct from the private monorepo `@regionauth/nextjs` `0.1.0` source in `regionauth/regionauth`. Publish only from an approved public SDK head in `regionauth/sdks`.

## Install

```bash
pnpm add @regionauth/nextjs@0.2.1
```

`0.2.1` is not on npm until publication is approved.

## Usage

```ts
import {
  createRegionAuthClient,
  createRegionAuthRouteHandlers,
} from "@regionauth/nextjs";

const client = createRegionAuthClient({
  apiKey: process.env.REGIONAUTH_API_KEY!,
  region: "ap-southeast-1",
});

export const handlers = createRegionAuthRouteHandlers({
  client,
  callbackUrl: `${process.env.APP_URL}/api/regionauth/callback`,
  webhookSecret: process.env.REGIONAUTH_WEBHOOK_SECRET!,
  async onSamlUser(result) {
    // Persist enterpriseOrgId, connectionId, and user.id.
    // Create the application session for that linked user.
    // Do not link or sign in an account by email alone.
  },
  async onScimEvent(event) {
    // Apply the verified SCIM event to the application user store.
    void event;
  },
  successRedirect: "/dashboard",
});
```

`authorize` returns an HTTPS `ssoUrl`. Prefer `serverRedirectToIdp(ssoUrl)` so the browser is redirected by the server after validation.

## Success redirects

`successRedirect` must resolve to the same origin as the callback request. A relative path such as `/dashboard` is rewritten to that origin. An absolute HTTPS URL is accepted only when its origin matches the request. A foreign HTTPS origin is rejected with `unsafe_redirect`. Protocol-relative, backslash, and control-character targets are also rejected.

The handler does not create the application session. After the code exchange, `onSamlUser` must persist the identity and establish the session the application will trust.

## License

MIT
