import { describe, expect, it } from "vitest";
import {
  assertHttpsSsoUrl,
  createRegionAuthRouteHandlers,
  resolveSafeSuccessRedirect,
  serverRedirectToIdp,
  UnsafeSsoUrlError,
} from "./index.js";

describe("HTTPS SSO redirect validation", () => {
  it("accepts HTTPS and rejects script or plain HTTP redirects", () => {
    expect(assertHttpsSsoUrl("https://idp.example/sso?SAMLRequest=abc")).toContain(
      "https://idp.example/sso",
    );
    expect(() => assertHttpsSsoUrl("javascript:alert(1)")).toThrow(UnsafeSsoUrlError);
    expect(() => assertHttpsSsoUrl("http://idp.example/sso")).toThrow(UnsafeSsoUrlError);
    expect(() => assertHttpsSsoUrl("https://user:secret@idp.example/sso")).toThrow(
      UnsafeSsoUrlError,
    );
  });

  it("returns a server-side redirect only for a validated URL", () => {
    const response = serverRedirectToIdp("https://idp.example/sso");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://idp.example/sso");
    expect(() => serverRedirectToIdp("http://evil.example/sso")).toThrow(UnsafeSsoUrlError);
  });
});

describe("success redirect validation", () => {
  const requestUrl = "https://app.example.com/api/auth/callback?code=abc";

  it("keeps a safe relative redirect on the same origin as an absolute URL", () => {
    expect(resolveSafeSuccessRedirect("/ok", requestUrl)).toBe(
      "https://app.example.com/ok",
    );
    expect(resolveSafeSuccessRedirect("/dashboard?next=1", requestUrl)).toBe(
      "https://app.example.com/dashboard?next=1",
    );
  });

  it("rejects protocol-relative, backslash, and control-character redirects", () => {
    expect(() => resolveSafeSuccessRedirect("//evil.com", requestUrl)).toThrow(
      UnsafeSsoUrlError,
    );
    expect(() => resolveSafeSuccessRedirect("/\\evil.com", requestUrl)).toThrow(
      UnsafeSsoUrlError,
    );
    expect(() => resolveSafeSuccessRedirect("/\t/evil.com", requestUrl)).toThrow(
      UnsafeSsoUrlError,
    );
    expect(() => resolveSafeSuccessRedirect("/\n/evil.com", requestUrl)).toThrow(
      UnsafeSsoUrlError,
    );
    expect(() => resolveSafeSuccessRedirect("https://evil.example/ok", requestUrl)).toThrow(
      UnsafeSsoUrlError,
    );
    expect(() => resolveSafeSuccessRedirect("http://evil.example/ok", requestUrl)).toThrow(
      UnsafeSsoUrlError,
    );
  });

  it("accepts an absolute same-origin HTTPS redirect and rejects a foreign HTTPS origin", () => {
    expect(
      resolveSafeSuccessRedirect("https://app.example.com/dashboard", requestUrl),
    ).toBe("https://app.example.com/dashboard");
    expect(() =>
      resolveSafeSuccessRedirect("https://other.example.com/dashboard", requestUrl),
    ).toThrow(UnsafeSsoUrlError);
  });

  it("accepts a same-origin loopback HTTP redirect for local development", () => {
    expect(
      resolveSafeSuccessRedirect(
        "http://127.0.0.1:3000/dashboard",
        "http://127.0.0.1:3000/api/auth/callback?code=abc",
      ),
    ).toBe("http://127.0.0.1:3000/dashboard");
  });

  it("redirects a safe relative path to an absolute same-origin URL", async () => {
    const handlers = createRegionAuthRouteHandlers({
      client: {
        region: "ap-southeast-1",
        baseUrl: "https://sg.regionauth.com",
        authorize: async () => ({
          ssoUrl: "https://idp.example/sso",
          requestId: "req_1",
        }),
        exchange: async () => ({
          user: {
            id: "usr_1",
            email: "ada@example.com",
            firstName: "Ada",
            lastName: "Lovelace",
            groups: [],
          },
          enterpriseOrgId: "org_1",
          connectionId: "saml_1",
        }),
      },
      webhookSecret: "whsec_test",
      callbackUrl: "https://app.example.com/api/auth/callback",
      onSamlUser: async () => undefined,
      onScimEvent: async () => undefined,
      successRedirect: "/ok",
    });
    const response = await handlers.callback(
      new Request("https://app.example.com/api/auth/callback?code=abc&state=s"),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://app.example.com/ok");
  });

  it("rejects unsafe callback redirects", async () => {
    const handlers = createRegionAuthRouteHandlers({
      client: {
        region: "ap-southeast-1",
        baseUrl: "https://sg.regionauth.com",
        authorize: async () => ({
          ssoUrl: "https://idp.example/sso",
          requestId: "req_1",
        }),
        exchange: async () => ({
          user: {
            id: "usr_1",
            email: "ada@example.com",
            firstName: "Ada",
            lastName: "Lovelace",
            groups: [],
          },
          enterpriseOrgId: "org_1",
          connectionId: "saml_1",
        }),
      },
      webhookSecret: "whsec_test",
      callbackUrl: "https://app.example.com/api/auth/callback",
      onSamlUser: async () => undefined,
      onScimEvent: async () => undefined,
      successRedirect: "/\\evil.com",
    });
    const response = await handlers.callback(
      new Request("https://app.example.com/api/auth/callback?code=abc&state=s"),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "unsafe_redirect" });
  });

  it("rejects a foreign HTTPS success redirect on the callback", async () => {
    const handlers = createRegionAuthRouteHandlers({
      client: {
        region: "ap-southeast-1",
        baseUrl: "https://sg.regionauth.com",
        authorize: async () => ({
          ssoUrl: "https://idp.example/sso",
          requestId: "req_1",
        }),
        exchange: async () => ({
          user: {
            id: "usr_1",
            email: "ada@example.com",
            firstName: "Ada",
            lastName: "Lovelace",
            groups: [],
          },
          enterpriseOrgId: "org_1",
          connectionId: "saml_1",
        }),
      },
      webhookSecret: "whsec_test",
      callbackUrl: "https://app.example.com/api/auth/callback",
      onSamlUser: async () => undefined,
      onScimEvent: async () => undefined,
      successRedirect: "https://evil.example/steal",
    });
    const response = await handlers.callback(
      new Request("https://app.example.com/api/auth/callback?code=abc&state=s"),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "unsafe_redirect" });
  });
});
