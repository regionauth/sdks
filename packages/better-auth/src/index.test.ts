import { describe, expect, it, vi } from "vitest";
import { regionAuth } from "./index.js";

describe("regionAuth", () => {
  it("contributes Better Auth authorize, callback, and webhook endpoints", () => {
    const plugin = regionAuth({
      callbackUrl: "https://app.example.com/api/auth/regionauth/callback",
      webhookSecret: "whsec_test",
      client: {
        region: "eu-central-1",
        baseUrl: "https://eu.regionauth.com",
        authorize: vi.fn(),
        exchange: vi.fn(),
      },
      onSamlUser: vi.fn(),
      onScimEvent: vi.fn(),
    });

    expect(plugin.id).toBe("regionauth");
    expect(Object.keys(plugin.endpoints ?? {})).toEqual([
      "regionAuthAuthorize",
      "regionAuthCallback",
      "regionAuthWebhook",
    ]);
    expect(plugin.endpoints?.regionAuthAuthorize.path).toBe(
      "/regionauth/authorize",
    );
    expect(plugin.endpoints?.regionAuthCallback.path).toBe(
      "/regionauth/callback",
    );
    expect(plugin.endpoints?.regionAuthWebhook.path).toBe(
      "/regionauth/webhook",
    );
  });
});
