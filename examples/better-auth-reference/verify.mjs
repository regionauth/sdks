const base = "http://127.0.0.1:3014";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function authorize() {
  const response = await fetch(`${base}/api/auth/regionauth/authorize`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ domain: "acme.com" }),
  });
  assert(response.status === 200, `authorize status ${response.status}`);
  return response.json();
}

async function followIdp(ssoUrl) {
  const response = await fetch(ssoUrl, { redirect: "manual" });
  const location = response.headers.get("location");
  assert(location, "identity provider did not redirect");
  return location;
}

async function callback(location, cookie) {
  const response = await fetch(location, {
    redirect: "manual",
    headers: cookie ? { cookie } : {},
  });
  return {
    status: response.status,
    setCookie: response.headers.get("set-cookie"),
    body: await response.json(),
  };
}

async function session(cookie) {
  const response = await fetch(`${base}/session`, {
    headers: cookie ? { cookie } : {},
  });
  return response.json();
}

async function sessionCount() {
  const response = await fetch(`${base}/debug`);
  const body = await response.json();
  return body.sessions.length;
}

function cookieHeader(setCookie) {
  return setCookie ? setCookie.split(";")[0] : "";
}

const started = await authorize();
const success = await callback(await followIdp(started.ssoUrl));
const successCookie = cookieHeader(success.setCookie);
const successSession = await session(successCookie);
assert(success.status === 200, `success status ${success.status}`);
assert(success.body.sessionVerified === true, "success session was not verified");
assert(success.body.linkedUserId === success.body.sessionUserId, "callback ids differ");
assert(successSession?.user?.id === success.body.linkedUserId, "get-session id differs");
assert(successSession?.user?.email === "demo@acme.com", "get-session email differs");
assert((await session("")) === null, "unsigned request returned a session");

const failedStart = await authorize();
const failedLocation = (await followIdp(failedStart.ssoUrl)).replace(
  /code=[^&]+/,
  "code=ra_code_invalid",
);
const sessionsBeforeFailure = await sessionCount();
const failed = await callback(failedLocation, successCookie);
assert(failed.status === 500, `failed callback status ${failed.status}`);
assert(failed.body.error === "callback_failed", "failed callback error");
assert(!failed.setCookie, "failed callback set a cookie");
assert((await sessionCount()) === sessionsBeforeFailure, "failed callback left a new session");
assert(
  (await session(successCookie))?.user?.id === success.body.linkedUserId,
  "failed callback changed the prior session",
);

const takeoverStart = await authorize();
const takeover = await callback(
  `${await followIdp(takeoverStart.ssoUrl)}&mode=takeover`,
  successCookie,
);
assert(takeover.status === 403, `takeover status ${takeover.status}`);
assert(takeover.body.error === "email_only_takeover_refused", "takeover error");
assert(!takeover.setCookie, "takeover set a cookie");
assert((await sessionCount()) === sessionsBeforeFailure, "takeover left a new session");
assert(
  (await session(successCookie))?.user?.id === success.body.linkedUserId,
  "takeover changed the prior session",
);

const missingStart = await authorize();
const missing = await callback(`${await followIdp(missingStart.ssoUrl)}&mode=no-session`);
assert(missing.status === 401, `missing session status ${missing.status}`);
assert(missing.body.error === "session_missing", "missing session error");
assert(!missing.setCookie, "missing session set a cookie");
assert((await sessionCount()) === sessionsBeforeFailure, "missing session changed session count");

console.log(JSON.stringify({
  successUserId: success.body.linkedUserId,
  successEmail: successSession.user.email,
  failedStatus: failed.status,
  takeoverStatus: takeover.status,
  missingStatus: missing.status,
  sessionCount: await sessionCount(),
}));
