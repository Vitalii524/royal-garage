const { test } = require("node:test");
const assert = require("node:assert/strict");
const { installPostViews } = require("../post-views");
const TOPIC = "00000000-0000-4000-8000-000000000001";
function harness() {
  const routes = {},
    keys = new Set(),
    calls = [];
  let current = null;
  const pool = {
    async query(sql, args) {
      calls.push(sql);
      if (sql.startsWith("SELECT id,role"))
        return { rowCount: current ? 1 : 0, rows: current ? [current] : [] };
      if (sql.startsWith("SELECT t.id,t.user_id"))
        return { rowCount: 1, rows: [{ id: TOPIC, user_id: "owner" }] };
      if (sql.startsWith("INSERT")) {
        const exists = keys.has(args[1]);
        keys.add(args[1]);
        return { rowCount: exists ? 0 : 1, rows: [] };
      }
      if (sql.startsWith("SELECT COUNT"))
        return { rows: [{ views: keys.size }] };
      return { rows: [{ id: TOPIC, views: keys.size }] };
    },
  };
  installPostViews({
    app: {
      get: (p, h) => (routes["GET " + p] = h),
      post: (p, h) => (routes["POST " + p] = h),
    },
    pool,
    jwt: {
      verify: (t) => {
        if (t === "bad") throw Error();
        return { userId: t };
      },
    },
    secret: () => "isolated-test-key",
    guestId: () => "same-browser",
  });
  return {
    keys,
    calls,
    setUser: (u) => (current = u),
    async request(method = "POST", headers = {}, query = {}) {
      const res = {
        statusCode: 200,
        set() {},
        status(c) {
          this.statusCode = c;
          return this;
        },
        json(body) {
          this.body = body;
          return this;
        },
      };
      await routes[
        method === "POST"
          ? "POST /api/forum/topics/:topicId/view"
          : "GET /api/forum/post-views"
      ]({ headers, query, params: { topicId: TOPIC } }, res);
      return res;
    },
  };
}
test("unique account views; owner and administrator excluded", async () => {
  const h = harness();
  for (const user of [
    { id: "owner", role: "user" },
    { id: "admin", role: "admin" },
  ]) {
    h.setUser(user);
    assert.equal(
      (await h.request("POST", { authorization: "Bearer token" })).body.views,
      0,
    );
  }
  h.setUser({ id: "reader", role: "user" });
  assert.equal(
    (await h.request("POST", { authorization: "Bearer token" })).body.views,
    1,
  );
  assert.equal(
    (await h.request("POST", { authorization: "Bearer token" })).body.counted,
    false,
  );
  assert.equal([...h.keys][0].length, 64);
  assert.ok(![...h.keys][0].includes("reader"));
});
test("anonymous browser counted once; invalid token rejected", async () => {
  const h = harness();
  assert.equal((await h.request()).body.views, 1);
  assert.equal((await h.request()).body.views, 1);
  assert.equal(
    (await h.request("POST", { authorization: "Bearer bad" })).statusCode,
    401,
  );
});
test("batch count validation and public topic scope", async () => {
  const h = harness();
  assert.equal((await h.request("GET", {}, { ids: TOPIC })).statusCode, 200);
  assert.match(h.calls[0], /category NOT LIKE 'club:%'/);
  assert.equal(
    (await h.request("GET", {}, { ids: "invalid" })).statusCode,
    400,
  );
});
