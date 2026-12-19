// Exercise Express routing and validation with mocked models. No .env or database.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const app = require("../server");
const Transaction = require("../models/Transaction");
const Category = require("../models/Category");
const User = require("../models/User");

const userId = "0123456789abcdef01234567";
const categoryId = "fedcba9876543210fedcba98";
const entryId = "abcdefabcdefabcdefabcdef";
const secret = "local-test-only";
const token = jwt.sign({ userId }, secret, { expiresIn: "5m" });

let server;
let base;
before(async () => {
  process.env.JWT_SECRET = secret;
  // Unexpected model calls fail immediately instead of waiting for a connection.
  mongoose.set("bufferCommands", false);
  await new Promise((resolve, reject) => {
    server = app.listen(0, "127.0.0.1", err => err ? reject(err) : resolve());
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());
beforeEach(t => {
  t.mock.method(User, "findById", async id => id === userId ? { sessionVersion: 0 } : null);
});

async function request(path, method = "GET", payload, status = 200) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  assert.equal(res.status, status, `${method} ${path} returned ${res.status} ${JSON.stringify(data)}`);
  return data;
}

test("protected routes require login and support local Vite origins", async () => {
  for (const origin of ["http://127.0.0.1:5173", "http://localhost:4173"]) {
    const res = await fetch(base + "/transactions", { headers: { Origin: origin } });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    await res.json();
  }
});

test("malformed registration and login are client errors", async () => {
  for (const body of [{}, { email: ["a@example.com"] }, { email: "a@example.com", password: {} }]) {
    await request("/auth/login", "POST", body, 400);
    await request("/auth/register", "POST", body, 400);
  }
  const profile = { name: "Test", password: "passphrase", email: "test@example.org" };
  await request("/auth/register", "POST", { ...profile, name: " " }, 400);
  await request("/auth/register", "POST", { ...profile, email: "bad" }, 400);
  await request("/auth/register", "POST", { ...profile, password: "a".repeat(73) }, 400);
});

test("registration and login use the same normalized address and keep passwords private", async t => {
  const body = { name: " Sample ", email: " FIN@example.org ", password: "passphrase" };
  let account;
  t.mock.method(User, "exists", async () => null);
  t.mock.method(User, "create", async data => (account = { ...data, _id: userId }));
  const defaults = t.mock.method(Category, "insertMany", async () => []);
  await request("/auth/register", "POST", body, 201);
  assert.equal(account.email, "fin@example.org");
  assert.equal(account.name, "Sample");
  assert.notEqual(account.password, body.password);
  const starters = defaults.mock.calls[0].arguments[0];
  assert.ok(starters.length && starters.every(category => category.userId === userId));
  t.mock.method(User, "findOne", async ({ email }) => email === account.email ? account : null);
  const { token, user } = await request("/auth/login", "POST", body);
  assert.equal(jwt.verify(token, secret).userId, userId);
  assert.deepEqual(user, { id: userId, name: "Sample", email: "fin@example.org" });
});

test("registration still reports a created account if optional categories fail to initialize", async t => {
  t.mock.method(User, "exists", async () => null);
  t.mock.method(User, "create", async () => ({ _id: userId }));
  t.mock.method(Category, "insertMany", async () => { throw new Error("Unavailable"); });
  const result = await request("/auth/register", "POST", {
    name: "Sample", email: "sample@example.org", password: "passphrase"
  }, 201);
  assert.match(result.message, /missing categories/);
});

const entry = { type: "income", amount: 0.01, categoryId, note: " Pay " };

test("create and edit reject invalid amounts, calendar dates and foreign categories", async t => {
  const exists = t.mock.method(Category, "exists", async () => null);
  const create = t.mock.method(Transaction, "create", async () => null);
  const update = t.mock.method(Transaction, "findOneAndUpdate", async () => null);
  for (const [path, method] of [["/transactions", "POST"], [`/transactions/${entryId}`, "PUT"]]) {
    for (const amount of [0, -10, 1.234, "abc", "Infinity", true, null]) {
      await request(path, method, { ...entry, amount }, 400);
    }
    await request(path, method, { ...entry, date: "2025-02-29" }, 400);
    await request(path, method, { ...entry, type: "other" }, 400);
    await request(path, method, { ...entry, categoryId: {} }, 400);
    await request(path, method, entry, 400);
  }
  assert.equal(exists.mock.callCount(), 2);
  assert.equal(exists.mock.calls[0].arguments[0].userId, userId);
  assert.equal(create.mock.callCount() + update.mock.callCount(), 0);
});

test("creation supplies a missing date and ignores userId passed in JSON", async t => {
  t.mock.method(Category, "exists", async () => ({ _id: categoryId }));
  t.mock.method(Transaction, "create", async data => data);
  const start = Date.now();
  const { transaction } = await request("/transactions", "POST", { ...entry, date: "", userId: entryId }, 201);
  assert.ok(Date.parse(transaction.date) >= start);
  assert.equal(transaction.note, "Pay");
  assert.equal(transaction.userId, userId);
  assert.equal(transaction.amount, 0.01);
});

test("partial edits and deletion scope writes to the authenticated owner", async t => {
  const update = t.mock.method(Transaction, "findOneAndUpdate", async () => null);
  const remove = t.mock.method(Transaction, "findOneAndDelete", async () => null);
  await request(`/transactions/${entryId}`, "PUT", { note: "New", userId: entryId }, 404);
  await request(`/transactions/${entryId}`, "DELETE", undefined, 404);
  for (const method of [update, remove]) {
    const filter = method.mock.calls[0].arguments[0];
    assert.equal(filter.userId, userId);
    assert.equal(String(filter._id), entryId);
  }
  assert.deepEqual(update.mock.calls[0].arguments[1], { $set: { note: "New" } });
});

test("duplicate category names and nonempty categories are handled explicitly", async t => {
  t.mock.method(Category, "create", async () => { throw Object.assign(new Error(), { code: 11000 }); });
  t.mock.method(Transaction, "exists", async () => ({ _id: entryId }));
  const remove = t.mock.method(Category, "findOneAndDelete", async () => null);
  await request("/categories", "POST", { name: "   " }, 400);
  await request("/categories", "POST", { name: "Food" }, 409);
  await request(`/categories/${categoryId}`, "DELETE", undefined, 400);
  assert.equal(remove.mock.callCount(), 0);
});

test("literal note/category search, stable amount sorting and page count use the same scope", async t => {
  const distinct = t.mock.method(Category, "distinct", async () => [categoryId]);
  const aggregate = t.mock.method(Transaction, "aggregate", async () => [{ count: [{ total: 21 }], expenses: [] }]);
  const result = await request("/transactions?q=Fee.%2B&type=expense&sortBy=amount&order=asc&page=2&limit=10");
  assert.equal(result.totalPages, 3);
  assert.equal(result.total, 21);
  const { userId: owner, name } = distinct.mock.calls[0].arguments[1];
  assert.equal(owner, userId);
  assert.equal(name.test("fee.+"), true);
  assert.equal(name.test("fees"), false);
  const pipeline = aggregate.mock.calls[0].arguments[0];
  const match = pipeline[0].$match;
  assert.equal(String(match.userId), userId);
  assert.equal(match.type, "expense");
  assert.deepEqual(match.$or, [{ note: name }, { categoryId: { $in: [categoryId] } }]);
  const page = pipeline.at(-1).$facet.expenses;
  assert.deepEqual(page.slice(0, 3), [{ $sort: { amount: 1, _id: 1 } }, { $skip: 10 }, { $limit: 10 }]);
  assert.equal(String(page[3].$lookup.pipeline[0].$match.userId), userId);
});

test("empty transaction list and invalid pagination are safe", async t => {
  t.mock.method(Transaction, "aggregate", async () => [{ count: [], expenses: [] }]);
  for (const query of ["page=-1", "limit=0", "page=x", "q=a&q=b", "from=2026-01-02&to=2026-01-01"]) {
    await request("/transactions?" + query, "GET", undefined, 400);
  }
  const result = await request("/transactions?limit=10000");
  assert.equal(result.total, 0);
  assert.equal(result.totalPages, 0);
  assert.equal(result.limit, 100);
});

test("all lists and reports share UTC boundaries and the legacy date fallback", async t => {
  const aggregate = t.mock.method(Transaction, "aggregate", async stages =>
    stages.at(-1).$facet ? [{ count: [], expenses: [] }] : []);
  for (const path of ["/transactions", "/analytics/category", "/analytics/range", "/analytics/monthly", "/analytics/net-balance"]) {
    await request(path + "?from=2024-02-29&to=2024-02-29");
    const stages = aggregate.mock.calls.at(-1).arguments[0];
    assert.equal(String(stages[0].$match.userId), userId);
    assert.deepEqual(stages[1].$addFields.date, { $ifNull: ["$date", "$createdAt"] });
    assert.equal(stages[2].$match.date.$gte.toISOString(), "2024-02-29T00:00:00.000Z");
    assert.equal(stages[2].$match.date.$lte.toISOString(), "2024-02-29T23:59:59.999Z");
    if (path === "/analytics/category") {
      assert.equal(stages[0].$match.type, "expense");
      assert.ok(stages.some(stage => stage.$group?._id?.$ifNull?.[1] === "Uncategorized"));
    }
  }
});

test("net balance subtracts whole paise before converting to rupees", async t => {
  t.mock.method(Transaction, "aggregate", async () => [{ _id: "income", paise: 30 }, { _id: "expense", paise: 10 }]);
  const result = await request("/analytics/net-balance");
  assert.deepEqual(result, { income: 0.3, expense: 0.1, netBalance: 0.2 });
});
