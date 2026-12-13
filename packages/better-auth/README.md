# `@regionauth/better-auth`

Better Auth plugin that brokers enterprise SSO through a region-pinned RegionAuth API.

The current published version on npm is `@regionauth/better-auth@0.2.1`.

## Install

```bash
pnpm add @regionauth/better-auth@0.2.1 @regionauth/nextjs@0.2.1 better-auth@1.7.28
```

## Usage

```ts
import { betterAuth } from "better-auth";
import { regionAuth } from "@regionauth/better-auth";

export const auth = betterAuth({
  plugins: [
    regionAuth({
      callbackUrl: "https://app.example.com/api/auth/regionauth/callback",
      webhookSecret: process.env.REGIONAUTH_WEBHOOK_SECRET!,
      clientOptions: {
        apiKey: process.env.REGIONAUTH_API_KEY!,
        region: "ap-southeast-1",
      },
      identityAdapter: {
        findUserByIdentity,
        linkIdentity,
        findLegacyMigrationCandidate,
        createUser,
      },
      onSamlUser,
      onScimEvent,
    }),
  ],
});
```

Users are linked by `enterpriseOrgId`, `connectionId`, and the immutable `user.id`. Email alone does not link or merge accounts. See `MIGRATION.md`.

`onSamlUser` receives the linked application user as `context.user`. Create the application session for that user and return its id. A handler that looks the account up by email and signs in a different user is refused with `email_only_takeover_refused`. Returning the linked id is the plugin's session-binding check. The plugin does not inspect the session cookie. If the handler returns that id without creating the session, the callback can still return success.

This public package documents the published `0.2.1` contract. The private monorepo `@regionauth/better-auth` package is a separate `0.2.0` implementation that creates the session for the linked user itself. The private monorepo `@regionauth/nextjs` package remains `0.1.0` and does not implement success redirects. Publish only from an approved public SDK head.

`POST /regionauth/authorize` returns an HTTPS `ssoUrl`. Prefer a server-side redirect after that validation.
