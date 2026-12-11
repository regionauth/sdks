# Changelog

## 0.2.0

- Validate authorize `ssoUrl` as HTTPS before returning it.
- Export `assertHttpsSsoUrl` and `serverRedirectToIdp`.
- Reject callback success redirects that are not HTTPS or a same-origin relative path.

## 0.1.0

- Initial region-aware SAML and SCIM helpers.
