# Changelog

## 0.2.2

- Correct the published README so it no longer describes this package as unpublished.
- Name `0.2.2` in the version wording and installation instructions.
- Record Singapore as the only live production data plane.
- State that installing the package is not a finished integration.
- Documentation only. This patch does not change exports, runtime behavior, or dependencies.

## 0.2.1

- Resolve success redirects against the current request and redirect to the absolute URL.
- Keep safe same-origin relative redirects working.
- Reject protocol-relative, backslash, and control-character redirects, including `/\\evil.com` and `/<tab>/evil.com`.
- Reject an absolute success redirect whose origin is not the application origin, including a foreign HTTPS URL.
- This public package is distinct from the monorepo `@regionauth/nextjs` `0.1.0` package, which does not implement success redirects.

## 0.2.0

- Validate authorize `ssoUrl` as HTTPS before returning it.
- Export `assertHttpsSsoUrl` and `serverRedirectToIdp`.
- Reject callback success redirects that are not HTTPS or a same-origin relative path.

## 0.1.0

- Initial region-aware SAML and SCIM helpers.
