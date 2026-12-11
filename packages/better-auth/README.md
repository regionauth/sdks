# `@regionauth/better-auth`

Better Auth plugin that brokers enterprise SSO through a region-pinned RegionAuth API.

## Install

```bash
pnpm add @regionauth/better-auth better-auth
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

`POST /regionauth/authorize` returns an HTTPS `ssoUrl`. Prefer a server-side redirect after that validation.
