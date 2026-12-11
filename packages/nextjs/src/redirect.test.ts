import { describe, expect, it } from "vitest";
import {
  assertHttpsSsoUrl,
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
