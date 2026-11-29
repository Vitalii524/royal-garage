const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const express = require("express"),
  { Pool } = require("pg");
const { authorUrl, authorArchive } = require("../forum-seo");
const ID = "00000000-0000-4000-8000-000000000001";
test("author links resolve to canonical business page or public author archive", () => {
  assert.equal(
    authorUrl({ user_id: ID, has_public_business: true }),
    "https://royalgarage.com.ua/business-profile.html?id=" + ID,
  );
  assert.equal(
    authorUrl({
      author_id: ID,
      category: "Royal Auto Atelier",
      has_public_business: true,
    }),
    "https://royalgarage.com.ua/handmade.html",
  );
  assert.equal(
    authorUrl({ user_id: ID }),
    "https://royalgarage.com.ua/forum.html?authorId=" + ID,
  );
  assert.equal(authorUrl({ user_id: "bad" }), null);
  const html = authorArchive(
    fs.readFileSync("public/forum.html", "utf8"),
    { id: ID, name: "A <B>" },
    [{ id: ID, title: "<unsafe>", content: "& Text" }],
  );
  assert.ok(!html.includes("A <B>"));
  assert.ok(html.includes("A &lt;B&gt;"));
  assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
});
test("forum server returns unique title, author URL and required text; invalid URLs are 404", async (t) => {
  const routes = {},
    statements = [];
  const original = express.application.get;
  t.mock.method(express.application, "get", function (path, ...args) {
    if (args.length && typeof args[0] === "function") routes[path] = args[0];
    return original.call(this, path, ...args);
  });
  t.mock.method(Pool.prototype, "query", async (sql) => {
    statements.push(sql);
    if (sql.includes("AS author_id"))
      return {
        rowCount: 1,
        rows: [
          {
            id: ID,
            author_id: ID,
            author_name: "Author",
            has_public_business: true,
            title: "Unique topic",
            content: "Plain text",
            category: "Загальне",
            created_at: new Date(),
            updated_at: new Date(),
          },
        ],
      };
    return { rowCount: 0, rows: [] };
  });
  const started = new Promise((resolve) =>
    t.mock.method(express.application, "listen", resolve),
  );
  require("../server");
  await started;
  const response = () => ({
    code: 200,
    type() {
      return this;
    },
    status(n) {
      this.code = n;
      return this;
    },
    set() {
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
    sendFile() {
      throw Error("Unexpected fallback");
    },
  });
  let res = response();
  await routes["/forum.html"]({ query: { topicId: ID } }, res);
  assert.ok(
    res.body.includes("<title>Unique topic | Автофорум Royal Garage</title>"),
  );
  const schemas = [
    ...res.body.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    ),
  ].map((x) => JSON.parse(x[1]));
  const schema = schemas.find((s) => s["@type"] === "DiscussionForumPosting");
  assert.equal(
    schema.author.url,
    authorUrl({ user_id: ID, has_public_business: true }),
  );
  assert.equal(schema.text, "Plain text");
  assert.equal(
    (res.body.match(/<meta\b[^>]*name="description"/g) || []).length,
    1,
  );
  res = response();
  await routes["/forum.html"]({ query: { topicId: "invalid" } }, res);
  assert.equal(res.code, 404);
  await routes["/sitemap.xml"]({ query: {} }, response());
  await routes["/api/forum/topics"](
    {},
    {
      json() {},
      status() {
        return this;
      },
    },
  );
  fs.writeFileSync(
    "/tmp/rg-seo-queries.json",
    JSON.stringify(statements.filter((q) => !q.includes("LIMIT 0"))),
  );
});
