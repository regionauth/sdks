# Better Auth reference integration

This directory is the acceptance reference for the unpublished `0.2.1`
candidate. It installs the packed candidate tarballs and `better-auth@1.7.28`,
then checks session identity against a local RegionAuth mock.

The plugin still creates no session and does not read the session cookie.
`onSamlUser` creates the application session for the linked user and returns
that user's id. After the callback, this reference calls Better Auth
`get-session` and sets the cookie only when that session user id matches the
returned `linkedUserId`.

A callback that fails, including an `email_only_takeover_refused` error body,
revokes any session created during that callback and sets no cookie. A handler
that returns the linked id without creating a session is refused with
`session_missing`.

Run from the repository root after `pnpm install` and `pnpm build`:

```bash
pnpm test:reference
```

The local test secret in `server.mjs` is a fixture, not a production credential.
This reference does not publish packages or call a production identity provider.
