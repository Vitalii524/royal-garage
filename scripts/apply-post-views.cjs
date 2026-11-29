"use strict";
// Explicit deployment action; this is never imported by the web startup.
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
async function main() {
  if (!process.argv.includes("--apply"))
    throw Error("Use --apply after backup and isolated restore verification.");
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is required.");
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      fs.readFileSync(
        path.join(__dirname, "../migrations/20261129-post-views.sql"),
        "utf8",
      ),
    );
    const result = await client.query(
      "SELECT count(*)::int AS total FROM forum_topic_views",
    );
    console.log(
      JSON.stringify({
        ok: true,
        migration: "20261129-post-views",
        recordedViews: result.rows[0].total,
      }),
    );
  } finally {
    await client.end();
  }
}
main().catch(() => {
  console.error("Post view migration failed. No credentials logged.");
  process.exitCode = 1;
});
