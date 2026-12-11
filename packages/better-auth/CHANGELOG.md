# Changelog

## 0.2.0

- Link SSO users by `enterpriseOrgId`, `connectionId`, and the immutable subject id.
- Do not attach a login to an existing account solely because the email matches.
- Require `identityAdapter.findUserByIdentity` and `identityAdapter.linkIdentity`.
- Migrate legacy email-linked users only through `findLegacyMigrationCandidate` for the same organization and connection.
- When a concurrent first login already linked the same identity, use the user already bound to that identity.
- Reject authorize `ssoUrl` values that are not HTTPS, except loopback HTTP for local development.

## 0.1.0

- Initial Better Auth plugin for RegionAuth SAML and SCIM.
