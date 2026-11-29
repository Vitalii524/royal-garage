"use strict";
const ORIGIN = "https://royalgarage.com.ua";
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function authorUrl(topic) {
  if (!UUID.test(String(topic.user_id || topic.author_id || ""))) return null;
  const id = encodeURIComponent(topic.user_id || topic.author_id);
  if (topic.has_public_business)
    return (
      ORIGIN +
      (topic.category === "Royal Auto Atelier"
        ? "/handmade.html"
        : "/business-profile.html?id=" + id)
    );
  return ORIGIN + "/forum.html?authorId=" + id;
}
function authorArchive(html, author, topics) {
  const url = ORIGIN + "/forum.html?authorId=" + encodeURIComponent(author.id);
  const title = "Публікації " + author.name + " | Royal Garage";
  const description =
    "Загальнодоступні дописи автора " +
    author.name +
    " на автофорумі Royal Garage.";
  html = html
    .replace(
      /<title\b[^>]*>[\s\S]*?<\/title>/i,
      "<title>" + escapeHtml(title) + "</title>",
    )
    .replace(
      /<meta\b[^>]*(?:name|property)=["'](?:description|robots|og:title|og:description|og:url)["'][^>]*>/gi,
      "",
    )
    .replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, "")
    .replace(
      /<h1\b[^>]*>[\s\S]*?<\/h1>/i,
      "<h1>" + escapeHtml("Публікації " + author.name) + "</h1>",
    );
  const tags = `<meta name="description" content="${escapeHtml(description)}"><meta name="robots" content="index, follow"><link rel="canonical" href="${escapeHtml(url)}"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(url)}">`;
  html = html.replace("</head>", tags + "</head>");
  const posts = topics
    .map(
      (t) =>
        `<article class="forum-topic-card"><h2><a href="/forum.html?topicId=${encodeURIComponent(t.id)}">${escapeHtml(t.title)}</a></h2><p>${escapeHtml(String(t.content || "").slice(0, 300))}</p></article>`,
    )
    .join("");
  return html.replace(
    "</main>",
    `<section id="forumSeoTopic" aria-label="Публікації автора">${posts}</section></main>`,
  );
}
module.exports = { authorUrl, authorArchive };
