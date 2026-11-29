/* Count a publication only after its card remains visible for one second. */
(() => {
  "use strict";
  const attached = new WeakSet(),
    seen = new Set(),
    waiting = new Map(),
    pending = new Map();
  let scheduled = false,
    chain = Promise.resolve();
  const token = () => localStorage.getItem("royalGarageToken") || "";
  const paint = (node, n) => {
    if (!Number.isInteger(n) || n < 0) return;
    node.querySelector("span").textContent = String(n);
    node.setAttribute("aria-label", "Переглядів: " + n);
    node.title = "Переглядів: " + n;
  };
  async function read() {
    scheduled = false;
    const batch = [...waiting].slice(0, 100);
    batch.forEach(([id]) => waiting.delete(id));
    try {
      const r = await fetch(
        "/api/forum/post-views?ids=" +
          encodeURIComponent(batch.map(([id]) => id).join(",")),
      );
      if (!r.ok) throw Error("views unavailable");
      const data = await r.json();
      for (const post of data.posts || [])
        for (const node of batch.find(([id]) => id === post.id)?.[1] || [])
          paint(node, post.views);
    } catch {}
    if (waiting.size) {
      scheduled = true;
      queueMicrotask(read);
    }
  }
  function count(id, node) {
    if (seen.has(id) || document.visibilityState === "hidden") return;
    seen.add(id);
    chain = chain.then(async () => {
      try {
        const auth = token();
        const r = await fetch(
          "/api/forum/topics/" + encodeURIComponent(id) + "/view",
          {
            method: "POST",
            headers: auth ? { Authorization: "Bearer " + auth } : {},
          },
        );
        if (!r.ok) {
          seen.delete(id);
          return;
        }
        const data = await r.json();
        paint(node, data.views);
      } catch {
        seen.delete(id);
      }
    });
  }
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const item = pending.get(entry.target);
              if (!item) continue;
              clearTimeout(item.timer);
              if (
                entry.isIntersecting &&
                entry.intersectionRatio >= 0.15 &&
                document.visibilityState !== "hidden"
              )
                item.timer = setTimeout(() => {
                  if (
                    entry.target.isConnected &&
                    document.visibilityState !== "hidden"
                  )
                    count(item.id, item.node);
                }, 1000);
            }
          },
          { threshold: [0, 0.15] },
        )
      : null;
  document.addEventListener("visibilitychange", () => {
    for (const [card, item] of pending) {
      clearTimeout(item.timer);
      if (document.visibilityState === "visible" && observer) {
        observer.unobserve(card);
        observer.observe(card);
      }
    }
  });
  window.RGPostViews = {
    attach(card, id, toolbar) {
      if (!card || !toolbar || attached.has(card)) return;
      attached.add(card);
      const node = document.createElement("span");
      node.className = "post-view-count";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "23");
      svg.setAttribute("height", "23");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "1.8");
      svg.setAttribute("aria-hidden", "true");
      const eye = document.createElementNS(svg.namespaceURI, "path");
      eye.setAttribute(
        "d",
        "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
      );
      svg.append(eye);
      const number = document.createElement("span");
      number.textContent = "—";
      node.append(svg, number);
      node.title = "Перегляди";
      node.style.cssText =
        "margin-left:auto;display:inline-flex;align-items:center;gap:5px;color:#d6a445;padding:8px;white-space:nowrap;font:inherit";
      toolbar.append(node);
      if (!waiting.has(id)) waiting.set(id, []);
      waiting.get(id).push(node);
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(read);
      }
      const target = card.firstElementChild || card;
      pending.set(target, { id, node });
      observer?.observe(target);
      for (const [old, item] of pending)
        if (!old.isConnected && old !== card) {
          clearTimeout(item.timer);
          observer?.unobserve(old);
          pending.delete(old);
        }
    },
  };
})();
