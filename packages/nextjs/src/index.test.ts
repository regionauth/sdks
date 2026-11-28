import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  constructScimWebhookEvent,
  createRegionAuthClient,
  parseScimWebhookEvent,
  verifyWebhookSignature,
} from "./index.js";

describe("createRegionAuthClient", () => {
  it("targets the selected region and exchanges SAML codes", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        user: {
          id: "usr_1",
          email: "ada@example.com",
          firstName: "Ada",
          lastName: "Lovelace",
          groups: ["engineering"],
        },
        enterpriseOrgId: "org_1",
        connectionId: "saml_1",
      }),
    );
    const client = createRegionAuthClient({
      apiKey: "ra_live_test",
      region: "ap-southeast-1",
      fetch: fetcher,
    });

    await client.exchange("ra_code_test");

    expect(fetcher).toHaveBeenCalledWith(
      "https://sg.regionauth.com/v1/saml/token",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ code: "ra_code_test" }),
      }),
    );
  });
});

describe("SCIM webhook verification", () => {
  it("verifies the exact raw body and returns a strict event", async () => {
    const body = JSON.stringify({
      type: "user.provisioned",
      userId: "scu_1",
      directoryId: "dir_1",
      active: true,
    });
    const timestamp = 1_800_000_000;
    const digest = createHmac("sha256", "whsec_test")
      .update(`${timestamp}.${body}`)
      .digest("hex");
    const request = new Request("https://example.com/api/regionauth/webhook", {
      method: "POST",
      headers: {
        "X-RegionAuth-Signature": `t=${timestamp},v1=${digest}`,
      },
      body,
    });

    await expect(
      constructScimWebhookEvent(request, "whsec_test", Number.POSITIVE_INFINITY),
    ).resolves.toEqual({
      type: "user.provisioned",
      userId: "scu_1",
      directoryId: "dir_1",
      active: true,
    });
  });

  it("rejects invalid signatures and unknown event shapes", async () => {
    await expect(
      verifyWebhookSignature({
        secret: "whsec_test",
        signature: `t=1800000000,v1=${"0".repeat(64)}`,
        payload: "{}",
        toleranceSeconds: Number.POSITIVE_INFINITY,
      }),
    ).rejects.toThrow("Invalid RegionAuth webhook signature");

    expect(() =>
      parseScimWebhookEvent({
        type: "group.updated",
        groupId: "group_1",
        directoryId: "dir_1",
        memberCount: "2",
      }),
    ).toThrow("memberCount");
  });
});
