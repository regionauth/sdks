# Identity linking migration

SSO users are linked by organization, connection, and the immutable subject id returned as `user.id`. Email is a display attribute and is not a linking key.

## From 0.1.0

`0.1.0` called `onSamlUser` and left persistence to the application. An application that looked up or merged accounts by email alone must stop doing that.

`identityAdapter` is required in `0.2.0`. Without `findUserByIdentity` and `linkIdentity`, the callback fails closed with `identity_link_required`.

## Existing users

Accounts created by the previous email-only link stay in place. They are not attached to a new login merely because the email matches.

On the first login after this change:

1. If a link already exists for the same `enterpriseOrgId`, `connectionId`, and subject id, that application user is reused, including when the email has changed.
2. If no link exists, the adapter may return one legacy candidate from `findLegacyMigrationCandidate`. Return a candidate only when that account was created by RegionAuth SSO for the same organization and connection. The SDK then stores the identity link.
3. If there is no safe legacy candidate, a new application user is created and linked to the immutable identity. The older email-matched account stays unlinked.
4. The same email in a different organization or connection does not resolve to the existing account.

Store each identity link with a unique constraint on `enterpriseOrgId`, `connectionId`, and the immutable subject id. If a concurrent first login already linked that identity, the later login uses the user already bound to it.

## Sign-in

`onSamlUser` must create the application session for `context.user` and return that user's id. Returning nothing, or returning a user found only by email, is refused.

The plugin binds sign-in to the returned user id. It does not read the session cookie. The application remains responsible for creating that session before it returns the linked id.

This package is unpublished until FD-010 is approved.
