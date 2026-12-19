# Changelog

## 0.2.2

- Correct the published README so it no longer describes this package as unpublished.
- Name `0.2.2` in the version wording and installation instructions.
- Remove the stale unpublished notice from `MIGRATION.md`.
- Record Singapore as the only live production data plane.
- State that installing the package is not a finished integration.
- Documentation only. This patch does not change exports, runtime behavior, or the `0.2.1` integration contract. The Better Auth plugin `version` field remains `0.2.1`.

## 0.2.1

- Pass the linked application user to `onSamlUser` as `context.user`.
- Require the handler to sign in that user and return its id.
- Refuse email-only takeover in the plugin callback with `email_only_takeover_refused`.
- Document that the plugin checks the returned user id and does not inspect the application session cookie. The application must create that session for `context.user`.
- This public package is distinct from the monorepo `@regionauth/better-auth` `0.2.0` implementation, which creates the session for the linked user itself.

## 0.2.0

- Link SSO users by `enterpriseOrgId`, `connectionId`, and the immutable subject id.
- Do not attach a login to an existing account solely because the email matches.
- Require `identityAdapter.findUserByIdentity` and `identityAdapter.linkIdentity`.
- Migrate legacy email-linked users only through `findLegacyMigrationCandidate` for the same organization and connection.
- When a concurrent first login already linked the same identity, use the user already bound to that identity.
- Reject authorize `ssoUrl` values that are not HTTPS, except loopback HTTP for local development.

## 0.1.0

- Initial Better Auth plugin for RegionAuth SAML and SCIM.
