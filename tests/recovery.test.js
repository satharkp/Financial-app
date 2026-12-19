// No .env or database. Bind the test client to loopback and capture all mail.
const { test, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { setImmediate: nextTurn } = require("node:timers/promises");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const User = require("../models/User");
const recoveryLimit = require("../middleware/recoveryLimit");
const app = require("../server");

const localFetch = globalThis.fetch;
const secret = "local-test-only";
const id = "0123456789abcdef01234567";
const email = "test@example.org";
const forgot = "/auth/forgot-password";
const reset = "/auth/reset-password";
const origin = "https://finance.example.org";
const password = "test passphrase";
const hash = value => createHash("sha256").update(value).digest("hex");
const linkToken = message => message.text.match(/#token=([0-9a-f]{64})/)[1];

let server, base, account, mail;
before(async () => {
  process.env.JWT_SECRET = secret;
  await new Promise((resolve, reject) => {
    server = app.listen(0, "127.0.0.1", err => err ? reject(err) : resolve());
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

async function request(path, body, token) {
  const response = await localFetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000)
  });
  const data = await response.json();
  await nextTurn();
  return { status: response.status, data };
}

function matchingLink(filter) {
  return filter.resetTokenHash === account.resetTokenHash && account.resetExpiresAt > filter.resetExpiresAt.$gt;
}

beforeEach(t => {
  process.env.FRONTEND_URL = origin;
  process.env.RESEND_API_KEY = "mock-only";
  process.env.EMAIL_FROM = "FinTrack <test@example.org>";
  account = { _id: id, email };
  mail = [];
  t.mock.method(globalThis, "fetch", async (url, config) => {
    mail.push({ url, config, ...JSON.parse(config.body) });
    return { ok: true };
  });
  t.mock.method(User, "findById", async userId => userId === id ? account : null);
  t.mock.method(User, "findOne", async filter => filter.email === email ? account : null);
  t.mock.method(User, "exists", async filter => matchingLink(filter) ? { _id: id } : null);
  t.mock.method(User, "findOneAndUpdate", async (filter, update) => {
    if (filter.email) {
      if (filter.email !== email || account.resetRequestedAt > filter.$or[1].resetRequestedAt.$lte) return null;
    } else {
      if (!matchingLink(filter)) return null;
      account.sessionVersion = (account.sessionVersion || 0) + update.$inc.sessionVersion;
    }
    Object.assign(account, update.$set);
    for (const field in update.$unset) delete account[field];
    return { email, _id: id };
  });
  t.mock.method(User, "updateOne", async (filter, update) => {
    if (filter._id === id && filter.resetTokenHash === account.resetTokenHash) {
      for (const field in update.$unset) delete account[field];
    }
  });
});

test("missing mail configuration and untrusted frontend URLs fail equally for every address", async () => {
  for (const frontend of ["", "http://external.example.org", "https://user@external.example.org"]) {
    process.env.FRONTEND_URL = frontend;
    const known = await request(forgot, { email });
    const unknown = await request(forgot, { email: "unknown@example.org" });
    assert.equal(known.status, 503);
    assert.deepEqual(known, unknown);
  }
  process.env.FRONTEND_URL = origin;
  delete process.env.RESEND_API_KEY;
  assert.equal((await request(forgot, { email })).status, 503);
  assert.equal(User.findOneAndUpdate.mock.callCount(), 0);
  assert.equal(mail.length, 0);
});

test("generic response does not wait on account lookup or expose delivery details", async () => {
  const unknown = await request(forgot, { email: "unknown@example.org" });
  assert.equal(mail.length, 0);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  User.findOneAndUpdate.mock.mockImplementationOnce(() => gate);
  try {
    const known = await request(forgot, { email });
    assert.equal(known.status, 200);
    assert.deepEqual(known, unknown);
    assert.deepEqual(Object.keys(known.data), ["message"]);
    assert.ok(!known.data.message.includes(email));
  } finally {
    release(null);
    await nextTurn();
  }
});

test("only a digest is persisted for 15 minutes and repeat requests have a cooldown", async () => {
  const start = Date.now();
  const response = await request(forgot, { email: " TEST@EXAMPLE.ORG " });
  const first = mail[0];
  assert.equal(first.url, "https://api.resend.com/emails");
  assert.equal(first.config.method, "POST");
  assert.equal(first.config.headers.Authorization, "Bearer mock-only");
  assert.deepEqual(first.to, [email]);
  assert.ok(first.text.includes(origin + "/reset-password#token="));
  const token = linkToken(first);
  assert.ok(!JSON.stringify([account, response]).includes(token));
  assert.equal(account.resetTokenHash, hash(token));
  const expires = account.resetExpiresAt.getTime();
  assert.ok(expires >= start + 900000 && expires <= Date.now() + 900000);
  assert.deepEqual(await request(forgot, { email }), response);
  assert.equal(mail.length, 1);
  account.resetRequestedAt = new Date(Date.now() - 61000);
  await request(forgot, { email });
  assert.equal(mail.length, 2);
  assert.ok(linkToken(mail[1]) !== token);
  assert.equal((await request(reset, { token, password })).data.code, "INVALID_RESET_TOKEN");
});

test("malformed, unknown and expired reset tokens share a client error", async () => {
  await request(forgot, { email });
  const token = linkToken(mail[0]);
  account.resetExpiresAt = new Date(Date.now() - 1);
  for (const value of [undefined, {}, "bad", "a".repeat(64), token]) {
    const response = await request(reset, { token: value, password });
    assert.equal(response.status, 400);
    assert.equal(response.data.code, "INVALID_RESET_TOKEN");
  }
  assert.equal(account.password, undefined);
});

test("concurrent resets permit one write, revoke existing JWTs and require a fresh login", async () => {
  const legacy = jwt.sign({ userId: id }, secret);
  const versionZero = jwt.sign({ userId: id, sessionVersion: 0 }, secret);
  const profile = token => request("/protected/profile", undefined, token);
  assert.equal((await profile(legacy)).status, 200);
  await request(forgot, { email });
  const token = linkToken(mail[0]);
  assert.equal((await profile(versionZero)).status, 200);
  assert.equal((await request(reset, { token, password: "short" })).status, 400);
  const results = await Promise.all([request(reset, { token, password }), request(reset, { token, password })]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal(results.find(r => r.status === 400).data.code, "INVALID_RESET_TOKEN");
  assert.equal((await request(reset, { token, password })).data.code, "INVALID_RESET_TOKEN");
  assert.equal(account.sessionVersion, 1);
  assert.ok(await bcrypt.compare(password, account.password));
  assert.ok(!account.resetTokenHash && !account.resetExpiresAt);
  assert.equal(mail.length, 2);
  assert.ok(!mail[1].text.includes(token) && !mail[1].text.includes(password));
  assert.equal((await profile(legacy)).status, 401);
  assert.equal((await profile(versionZero)).status, 401);
  const login = await request("/auth/login", { email, password });
  assert.equal(jwt.verify(login.data.token, secret).sessionVersion, 1);
  assert.equal((await profile(login.data.token)).status, 200);
});

test("delivery failure invalidates only the pending digest and reveals no account details", async t => {
  const error = t.mock.method(console, "error", () => {});
  globalThis.fetch.mock.mockImplementationOnce(async () => ({ ok: false }));
  const result = await request(forgot, { email });
  assert.equal(result.status, 200);
  assert.ok(!account.resetTokenHash && !account.resetExpiresAt);
  assert.equal(User.updateOne.mock.callCount(), 1);
  assert.deepEqual(error.mock.calls[0].arguments, ["Password recovery request failed"]);
});

test("IP throttling limits bursts independently and includes retry instructions", () => {
  const limit = recoveryLimit();
  let passed = 0;
  const headers = {};
  const res = {
    set: (name, value) => { headers[name] = value; },
    status(value) { this.statusCode = value; return this; },
    json() {}
  };
  for (let i = 0; i < 21; i++) limit({ ip: "127.0.0.1" }, res, () => passed++);
  assert.equal(passed, 20);
  assert.equal(res.statusCode, 429);
  assert.ok(Number(headers["Retry-After"]) > 0);
  assert.equal(headers["Cache-Control"], "no-store");
  limit({ ip: "127.0.0.2" }, res, () => passed++);
  assert.equal(passed, 21);
});
