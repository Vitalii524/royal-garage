const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const { parseHTML } = require("linkedom");
test("eye counter counts only visible posts, serialized requests and no duplicate on reattach", async () => {
  const { window, document } = parseHTML(
    "<html><body><article><p>Post</p><div></div></article><article><p>Other</p><div></div></article></body></html>",
  );
  let observe;
  const timers = new Map(),
    calls = [];
  let n = 0;
  const ctx = {
    window,
    document,
    Map,
    Set,
    WeakSet,
    Promise,
    queueMicrotask,
    encodeURIComponent,
    localStorage: { getItem: () => "" },
    setTimeout: (fn) => {
      timers.set(++n, fn);
      return n;
    },
    clearTimeout: (id) => timers.delete(id),
    IntersectionObserver: class {
      constructor(fn) {
        observe = fn;
      }
      observe() {}
      unobserve() {}
    },
    fetch: async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        json: async () =>
          opts
            ? { views: 1 }
            : {
                posts: [
                  { id: "first", views: 0 },
                  { id: "second", views: 0 },
                ],
              },
      };
    },
  };
  vm.runInNewContext(fs.readFileSync("public/js/post-views.js", "utf8"), ctx);
  const cards = [...document.querySelectorAll("article")];
  for (const [i, c] of cards.entries())
    window.RGPostViews.attach(c, i ? "second" : "first", c.lastElementChild);
  await new Promise(setImmediate);
  assert.equal(calls.length, 1);
  assert.equal(
    cards[0].querySelector(".post-view-count span").textContent,
    "0",
  );
  window.RGPostViews.attach(cards[0], "first", cards[0].lastElementChild);
  assert.equal(document.querySelectorAll(".post-view-count").length, 2);
  observe([
    {
      target: cards[0].firstElementChild,
      isIntersecting: true,
      intersectionRatio: 1,
    },
  ]);
  assert.equal(calls.length, 1);
  for (const fn of timers.values()) fn();
  timers.clear();
  await new Promise(setImmediate);
  assert.equal(calls.filter((c) => c.opts).length, 1);
  assert.equal(
    cards[0].querySelector(".post-view-count span").textContent,
    "1",
  );
  observe([
    {
      target: cards[0].firstElementChild,
      isIntersecting: true,
      intersectionRatio: 1,
    },
  ]);
  for (const fn of timers.values()) fn();
  await new Promise(setImmediate);
  assert.equal(calls.filter((c) => c.opts).length, 1);
});
