export const REGION_CODES = [
  "ap-southeast-1",
  "ap-south-1",
  "eu-central-1",
] as const;

export type RegionCode = (typeof REGION_CODES)[number];

const REGION_HOSTS: Record<RegionCode, string> = {
  "ap-southeast-1": "sg.regionauth.com",
  "ap-south-1": "in.regionauth.com",
  "eu-central-1": "eu.regionauth.com",
};

export const REGION_COMPLIANCE = {
  "ap-southeast-1": {
    city: "Singapore",
    frameworks: ["MAS TRM", "PDPA"],
  },
  "ap-south-1": {
    city: "Mumbai",
    frameworks: ["DPDP Act"],
  },
  "eu-central-1": {
    city: "Frankfurt",
    frameworks: ["GDPR"],
  },
} as const satisfies Record<
  RegionCode,
  { city: string; frameworks: readonly string[] }
>;

export type RegionAuthUser = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  groups: string[];
};

export type SamlAuthorizeInput = {
  domain: string;
  redirectUri: string;
  state: string;
};

export type SamlAuthorizeResult = {
  ssoUrl: string;
  requestId: string;
};

export type SamlExchangeResult = {
  user: RegionAuthUser;
  enterpriseOrgId: string;
  connectionId: string;
};

export type RegionAuthClientOptions = {
  apiKey: string;
  region: RegionCode;
  /**
   * Override only for local development or a private RegionAuth deployment.
   * Defaults to the selected region's data-plane origin.
   */
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
};

export class RegionAuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly response: unknown;

  constructor(status: number, code: string, response: unknown) {
    super(`RegionAuth request failed (${status}): ${code}`);
    this.name = "RegionAuthError";
    this.status = status;
    this.code = code;
    this.response = response;
  }
}

export type RegionAuthClient = {
  readonly region: RegionCode;
  readonly baseUrl: string;
  authorize(input: SamlAuthorizeInput): Promise<SamlAuthorizeResult>;
  exchange(code: string): Promise<SamlExchangeResult>;
};

function regionalBaseUrl(region: RegionCode): string {
  return `https://${REGION_HOSTS[region]}`;
}

function assertNonEmpty(value: string, name: string): void {
  if (!value.trim()) throw new TypeError(`${name} must not be empty`);
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function request<T>(
  fetcher: typeof globalThis.fetch,
  baseUrl: string,
  apiKey: string,
  path: string,
  body: unknown,
): Promise<T> {
  const response = await fetcher(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = await readJson(response);
  if (!response.ok) {
    const code =
      isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : "request_failed";
    throw new RegionAuthError(response.status, code, payload);
  }
  return payload as T;
}

export class UnsafeSsoUrlError extends Error {
  constructor(message = "SSO redirect must be an absolute HTTPS URL") {
    super(message);
    this.name = "UnsafeSsoUrlError";
  }
}

/** Reject SSO redirects that are not HTTPS, except loopback HTTP for local development. */
export function assertHttpsSsoUrl(ssoUrl: string): string {
  let url: URL;
  try {
    url = new URL(ssoUrl);
  } catch {
    throw new UnsafeSsoUrlError();
  }
  if (url.username || url.password || ssoUrl.length > 4096) {
    throw new UnsafeSsoUrlError();
  }
  const host = url.hostname.toLowerCase();
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (url.protocol === "https:") return url.toString();
  if (url.protocol === "http:" && loopback) return url.toString();
  throw new UnsafeSsoUrlError();
}

/** Prefer a server-side redirect after the SSO URL has been validated. */
export function serverRedirectToIdp(ssoUrl: string): Response {
  return Response.redirect(assertHttpsSsoUrl(ssoUrl), 302);
}

function hasUnsafeRedirectCharacters(value: string): boolean {
  if (value.includes("\\")) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function assertSuccessRedirectProtocol(url: URL): void {
  if (url.protocol === "https:") return;
  if (url.protocol === "http:" && isLoopbackHost(url.hostname)) return;
  throw new UnsafeSsoUrlError("Redirect target is not allowed");
}

/**
 * Resolve a post-login redirect against the current request.
 * The resolved target must stay on the application origin. Relative paths
 * and absolute same-origin URLs are accepted. Absolute targets on another
 * origin are rejected, including HTTPS. Protocol-relative, backslash, and
 * control-character targets are rejected. HTTPS is required except for
 * loopback HTTP in local development. The returned value is absolute so
 * runtimes that reject relative Location values can issue the redirect.
 */
export function resolveSafeSuccessRedirect(
  location: string,
  requestUrl: string,
): string {
  if (!location || location.length > 4096 || hasUnsafeRedirectCharacters(location)) {
    throw new UnsafeSsoUrlError("Redirect target is not allowed");
  }
  let decoded = location;
  try {
    decoded = decodeURIComponent(location);
  } catch {
    throw new UnsafeSsoUrlError("Redirect target is not allowed");
  }
  if (hasUnsafeRedirectCharacters(decoded) || decoded.startsWith("//") || location.startsWith("//")) {
    throw new UnsafeSsoUrlError("Redirect target is not allowed");
  }

  const base = new URL(requestUrl);
  let resolved: URL;
  try {
    resolved = location.startsWith("/")
      ? new URL(location, base)
      : new URL(location);
  } catch {
    throw new UnsafeSsoUrlError("Redirect target is not allowed");
  }
  if (
    resolved.origin !== base.origin ||
    resolved.username ||
    resolved.password
  ) {
    throw new UnsafeSsoUrlError("Redirect target is not allowed");
  }
  assertSuccessRedirectProtocol(resolved);
  return resolved.toString();
}

export function createRegionAuthClient(
  options: RegionAuthClientOptions,
): RegionAuthClient {
  assertNonEmpty(options.apiKey, "apiKey");
  const fetcher = options.fetch ?? globalThis.fetch;
  if (!fetcher) throw new TypeError("A Fetch API implementation is required");
  const baseUrl = (
    options.baseUrl ?? regionalBaseUrl(options.region)
  ).replace(/\/+$/, "");

  return {
    region: options.region,
    baseUrl,
    async authorize(input) {
      assertNonEmpty(input.domain, "domain");
      assertNonEmpty(input.redirectUri, "redirectUri");
      assertNonEmpty(input.state, "state");
      const result = await request<SamlAuthorizeResult>(
        fetcher,
        baseUrl,
        options.apiKey,
        "/v1/saml/authorize",
        input,
      );
      return { ...result, ssoUrl: assertHttpsSsoUrl(result.ssoUrl) };
    },
    exchange(code) {
      assertNonEmpty(code, "code");
      return request<SamlExchangeResult>(
        fetcher,
        baseUrl,
        options.apiKey,
        "/v1/saml/token",
        { code },
      );
    },
  };
}

export type ScimUserEventType =
  | "user.provisioned"
  | "user.updated"
  | "user.deactivated";

export type ScimUserEvent = {
  type: ScimUserEventType;
  userId: string;
  directoryId: string;
  active: boolean;
};

export type ScimGroupEvent = {
  type: "group.updated";
  groupId: string;
  directoryId: string;
  memberCount: number;
};

export type ScimWebhookEvent = ScimUserEvent | ScimGroupEvent;

export type VerifyWebhookOptions = {
  secret: string;
  signature: string;
  payload: string | Uint8Array;
  toleranceSeconds?: number;
  now?: Date;
};

function parseSignature(signature: string): { timestamp: number; digest: string } {
  const fields = new Map(
    signature.split(",").map((part) => {
      const [key, ...value] = part.trim().split("=");
      return [key, value.join("=")];
    }),
  );
  const timestamp = Number(fields.get("t"));
  const digest = fields.get("v1");
  if (!Number.isSafeInteger(timestamp) || !digest?.match(/^[a-f0-9]{64}$/i)) {
    throw new Error("Invalid RegionAuth webhook signature format");
  }
  return { timestamp, digest: digest.toLowerCase() };
}

function decodeHex(value: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export async function verifyWebhookSignature(
  options: VerifyWebhookOptions,
): Promise<void> {
  assertNonEmpty(options.secret, "secret");
  const { timestamp, digest } = parseSignature(options.signature);
  const tolerance = options.toleranceSeconds ?? 300;
  const now = Math.floor((options.now ?? new Date()).getTime() / 1000);
  if (tolerance >= 0 && Math.abs(now - timestamp) > tolerance) {
    throw new Error("RegionAuth webhook timestamp is outside the tolerance");
  }

  const encoder = new TextEncoder();
  const payload =
    typeof options.payload === "string"
      ? encoder.encode(options.payload)
      : options.payload;
  const prefix = encoder.encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.length + payload.length);
  signed.set(prefix);
  signed.set(payload, prefix.length);

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(options.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    decodeHex(digest),
    signed,
  );
  if (!valid) throw new Error("Invalid RegionAuth webhook signature");
}

function stringField(
  value: Record<string, unknown>,
  key: string,
): string {
  const field = value[key];
  if (typeof field !== "string" || !field) {
    throw new TypeError(`Invalid SCIM webhook: ${key} must be a string`);
  }
  return field;
}

export function parseScimWebhookEvent(payload: unknown): ScimWebhookEvent {
  if (!isRecord(payload)) throw new TypeError("Invalid SCIM webhook payload");
  const type = stringField(payload, "type");
  const directoryId = stringField(payload, "directoryId");
  if (
    type === "user.provisioned" ||
    type === "user.updated" ||
    type === "user.deactivated"
  ) {
    if (typeof payload.active !== "boolean") {
      throw new TypeError("Invalid SCIM webhook: active must be a boolean");
    }
    return {
      type,
      userId: stringField(payload, "userId"),
      directoryId,
      active: payload.active,
    };
  }
  if (type === "group.updated") {
    if (
      typeof payload.memberCount !== "number" ||
      !Number.isSafeInteger(payload.memberCount) ||
      payload.memberCount < 0
    ) {
      throw new TypeError(
        "Invalid SCIM webhook: memberCount must be a non-negative integer",
      );
    }
    return {
      type,
      groupId: stringField(payload, "groupId"),
      directoryId,
      memberCount: payload.memberCount,
    };
  }
  throw new TypeError(`Unsupported SCIM webhook event: ${type}`);
}

export async function constructScimWebhookEvent(
  request: Request,
  secret: string,
  toleranceSeconds = 300,
): Promise<ScimWebhookEvent> {
  const signature = request.headers.get("x-regionauth-signature");
  if (!signature) throw new Error("Missing X-RegionAuth-Signature header");
  const payload = await request.text();
  await verifyWebhookSignature({
    secret,
    signature,
    payload,
    toleranceSeconds,
  });
  return parseScimWebhookEvent(JSON.parse(payload) as unknown);
}

export type RegionAuthRouteHandlersOptions = {
  client: RegionAuthClient;
  webhookSecret: string;
  callbackUrl: string;
  onSamlUser(
    result: SamlExchangeResult,
    context: { state: string | null; request: Request },
  ): void | Promise<void>;
  onScimEvent(
    event: ScimWebhookEvent,
    request: Request,
  ): void | Promise<void>;
  successRedirect?:
    | string
    | ((
        result: SamlExchangeResult,
        context: { state: string | null; request: Request },
      ) => string | Promise<string>);
};

export function createRegionAuthRouteHandlers(
  options: RegionAuthRouteHandlersOptions,
) {
  return {
    authorize: async (request: Request): Promise<Response> => {
      const body = (await request.json()) as {
        domain?: unknown;
        state?: unknown;
      };
      if (typeof body.domain !== "string" || !body.domain) {
        return Response.json({ error: "domain_required" }, { status: 400 });
      }
      const state =
        typeof body.state === "string" && body.state
          ? body.state
          : crypto.randomUUID();
      const result = await options.client.authorize({
        domain: body.domain,
        redirectUri: options.callbackUrl,
        state,
      });
      return Response.json({ ...result, state });
    },
    callback: async (request: Request): Promise<Response> => {
      const url = new URL(request.url);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      if (!code) {
        return Response.json({ error: "code_required" }, { status: 400 });
      }
      const result = await options.client.exchange(code);
      await options.onSamlUser(result, { state, request });
      if (!options.successRedirect) return Response.json(result);
      const location =
        typeof options.successRedirect === "string"
          ? options.successRedirect
          : await options.successRedirect(result, { state, request });
      let safeLocation: string;
      try {
        safeLocation = resolveSafeSuccessRedirect(location, request.url);
      } catch {
        return Response.json({ error: "unsafe_redirect" }, { status: 400 });
      }
      return Response.redirect(safeLocation, 303);
    },
    webhook: async (request: Request): Promise<Response> => {
      const event = await constructScimWebhookEvent(
        request,
        options.webhookSecret,
      );
      await options.onScimEvent(event, request);
      return Response.json({ received: true });
    },
  };
}
