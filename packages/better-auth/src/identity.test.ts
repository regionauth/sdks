import { describe, expect, it } from "vitest";
import {
  IdentityLinkRequiredError,
  linkSamlIdentity,
  type IdentityAdapter,
} from "./index.js";

const exchange = {
  user: {
    id: "usr_ra",
    email: "ada@acme.com",
    firstName: "Ada",
    lastName: "Lovelace",
    groups: [],
  },
  enterpriseOrgId: "org_acme",
  connectionId: "saml_acme",
};

describe("linkSamlIdentity", () => {
  it("fails closed when the adapter cannot look up by identity", async () => {
    await expect(linkSamlIdentity(undefined, exchange)).rejects.toBeInstanceOf(
      IdentityLinkRequiredError,
    );
  });

  it("does not attach a login to an existing account that only shares the email", async () => {
    let created = 0;
    const adapter: IdentityAdapter = {
      findUserByEmail: async () => ({ id: "usr_existing", email: "ada@acme.com" }),
      findUserByIdentity: async () => null,
      linkIdentity: async () => undefined,
      createUser: async (input) => {
        created += 1;
        return { id: "usr_new", email: input.email };
      },
    };
    const user = await linkSamlIdentity(adapter, exchange);
    expect(created).toBe(1);
    expect(user.id).toBe("usr_new");
  });

  it("links a legacy account only through the same-organization migration hook", async () => {
    let linked = "";
    const adapter: IdentityAdapter = {
      findUserByIdentity: async () => null,
      findLegacyMigrationCandidate: async (key, email) => {
        expect(key.enterpriseOrgId).toBe("org_acme");
        expect(key.connectionId).toBe("saml_acme");
        return { id: "usr_legacy", email };
      },
      linkIdentity: async (userId, key) => {
        linked = `${userId}:${key.subjectId}`;
      },
      createUser: async () => {
        throw new Error("legacy candidate must not create a second user");
      },
    };
    const user = await linkSamlIdentity(adapter, exchange);
    expect(linked).toBe("usr_legacy:usr_ra");
    expect(user.id).toBe("usr_legacy");
  });

  it("uses the identity already linked when a concurrent first login wins", async () => {
    let lookups = 0;
    const adapter: IdentityAdapter = {
      findUserByIdentity: async () => {
        lookups += 1;
        if (lookups === 1) return null;
        return { id: "usr_winner", email: "ada@acme.com" };
      },
      linkIdentity: async () => {
        throw new Error("identity_link_conflict");
      },
      createUser: async (input) => ({ id: "usr_loser", email: input.email }),
    };
    const user = await linkSamlIdentity(adapter, exchange);
    expect(user.id).toBe("usr_winner");
  });

  it("reuses the user already bound to the same organization, connection, and subject", async () => {
    const adapter: IdentityAdapter = {
      findUserByIdentity: async (key) => {
        expect(key).toEqual({
          enterpriseOrgId: "org_acme",
          connectionId: "saml_acme",
          subjectId: "usr_ra",
        });
        return { id: "usr_ba", email: "ada@acme.com" };
      },
      linkIdentity: async () => {
        throw new Error("existing identity must not be relinked");
      },
      createUser: async () => {
        throw new Error("existing identity must not create a second user");
      },
    };
    const user = await linkSamlIdentity(adapter, {
      ...exchange,
      user: { ...exchange.user, email: "renamed@acme.com" },
    });
    expect(user.id).toBe("usr_ba");
  });
});
