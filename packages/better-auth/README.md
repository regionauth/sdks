# `@regionauth/better-auth`

Better Auth plugin that brokers enterprise SSO through a region-pinned RegionAuth API.

## Install

```bash
pnpm add @regionauth/better-auth@0.2.1 @regionauth/nextjs@0.2.1 better-auth@1.7.28
```

This reconciliation branch is not published.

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

`onSamlUser` receives the linked application user as `context.user`. Sign in that user and return its id. A handler that looks the account up by email and signs in a different user is refused with `email_only_takeover_refused`.

This public package is `0.2.1`. The monorepo `@regionauth/better-auth` package is a separate `0.2.0` implementation that creates the session for the linked user itself. The monorepo `@regionauth/nextjs` package remains `0.1.0` and does not implement success redirects.

`POST /regionauth/authorize` returns an HTTPS `ssoUrl`. Prefer a server-side redirect after that validation.
