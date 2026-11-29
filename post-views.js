"use strict";
const { createHmac } = require("node:crypto");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function installPostViews({ app, pool, jwt, secret, guestId }) {
  const visible = `FROM forum_topics t JOIN users u ON u.id=t.user_id WHERE NOT u.account_disabled AND t.category NOT LIKE 'club:%'`;
  const totals = `SELECT COUNT(*)::int AS views FROM forum_topic_views WHERE topic_id=$1`;
  async function identity(req) {
    const auth = String(req.headers.authorization || "");
    if (!auth) return null;
    if (!auth.startsWith("Bearer ")) throw Error("auth");
    let decoded;
    try {
      decoded = jwt.verify(auth.slice(7), secret());
    } catch {
      throw Error("auth");
    }
    const found = await pool.query(
      "SELECT id,role FROM users WHERE id=$1 AND NOT account_disabled",
      [decoded.userId],
    );
    if (!found.rowCount) throw Error("auth");
    return found.rows[0];
  }
  app.get("/api/forum/post-views", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const ids = [...new Set(String(req.query.ids || "").split(","))];
    if (!ids.length || ids.length > 100 || ids.some((id) => !UUID.test(id)))
      return res.status(400).json({ message: "Некоректні публікації." });
    try {
      const result = await pool.query(
        `SELECT t.id,(SELECT COUNT(*)::int FROM forum_topic_views v WHERE v.topic_id=t.id) AS views ${visible} AND t.id=ANY($1::uuid[])`,
        [ids],
      );
      res.json({ ok: true, posts: result.rows });
    } catch (e) {
      res
        .status(e.code === "42P01" ? 503 : 500)
        .json({ message: "Перегляди тимчасово недоступні." });
    }
  });
  app.post("/api/forum/topics/:topicId/view", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const id = req.params.topicId;
    if (!UUID.test(id))
      return res.status(400).json({ message: "Некоректна публікація." });
    try {
      const user = await identity(req);
      const target = await pool.query(
        `SELECT t.id,t.user_id ${visible} AND t.id=$1`,
        [id],
      );
      if (!target.rowCount)
        return res.status(404).json({ message: "Публікацію не знайдено." });
      let counted = false;
      if (
        !user ||
        (user.role !== "admin" &&
          String(user.id) !== String(target.rows[0].user_id))
      ) {
        const viewerKey = createHmac("sha256", secret())
          .update(user ? "user:" + user.id : "guest:" + guestId(req, res))
          .digest("hex");
        const inserted = await pool.query(
          "INSERT INTO forum_topic_views(topic_id,viewer_key) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING topic_id",
          [id, viewerKey],
        );
        counted = inserted.rowCount > 0;
      }
      const result = await pool.query(totals, [id]);
      res.json({ ok: true, counted, views: result.rows[0].views });
    } catch (e) {
      res
        .status(e.message === "auth" ? 401 : e.code === "42P01" ? 503 : 500)
        .json({
          message:
            e.message === "auth"
              ? "Сесія недійсна."
              : "Перегляди тимчасово недоступні.",
        });
    }
  });
}
module.exports = { installPostViews };
