// End-to-end check of the extension on the X stand-in (dev/): filter before
// render, end of feed, the period, read marking, reload, both switches, two copies.
// Run it with node test/run.mjs, which starts a browser and the stand-in.
// SHOTS=1 also saves the screenshots in docs/.
import { openPage, sleep } from "./cdp.mjs";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const VERSION = fs.readFileSync(path.join(root, "extension/src/page.js"), "utf8").match(/VERSION = "([^"]+)"/)[1];
const BASE = process.env.BASE || "http://127.0.0.1:3491";
const URL_ = BASE + "/home";
const SHOTS = !!process.env.SHOTS;
const page = await openPage("about:blank");
await page.viewport(1200, 900, 2);
await page.send("Page.bringToFront");
await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });

const results = [];
const check = (name, ok, info = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  " + info : ""}`);
};
const state = () =>
  page.eval(`JSON.stringify((() => {
    const M = window.__mock;
    const ids = [...document.querySelectorAll("article a[href*='/status/'] time")].map((t) => t.closest("a").getAttribute("href").split("/").pop());
    const ages = ids.map((id) => (Date.now() - (Number(BigInt(id) >> 22n) + 1288834974657)) / 3600e3);
    const host = document.querySelector("subfeed-switch");
    const ads = [...document.querySelectorAll(".ctx")].filter((c) => c.textContent === "Ad").length;
    const inModule = M.entries.filter((e) => e.content.items).flatMap((e) => e.content.items.map((i) => { const t = i.item.itemContent.tweet_results?.result; return t && (t.legacy.retweeted_status_result?.result?.tweet?.rest_id || t.rest_id); })).filter(Boolean);
    const reposted = M.entries.flatMap((e) => (e.content.itemContent ? [e.content.itemContent] : (e.content.items || []).map((i) => i.item.itemContent)))
      .map((ic) => ic?.tweet_results?.result?.legacy?.retweeted_status_result?.result?.tweet?.rest_id).filter(Boolean);
    const adIds = M.entries.filter((e) => e.entryId.startsWith("promoted")).map((e) => e.content.itemContent.tweet_results.result.rest_id);
    const suggested = document.querySelectorAll(".suggest").length;
    return { ids, ages, ads, suggested, inModule, reposted, adIds, requests: M.requests, atBottom: M.atBottom, inserted: M.inserted, removed: M.removed,
      card: host ? { checked: host.shadowRoot.querySelector("button").getAttribute("aria-checked"), sub: host.shadowRoot.querySelector(".sub").textContent,
        prev: host.previousElementSibling?.querySelector("form[role=search]") ? "search" : host.previousElementSibling?.previousElementSibling?.querySelector("form[role=search]") ? "search+spacer" : host.previousElementSibling?.tagName,
        next: host.nextElementSibling?.textContent.trim().slice(0, 12), y: Math.round(host.getBoundingClientRect().y) } : null,
      empty: document.querySelector('[data-testid="emptyState"]') ? { header: document.querySelector('[data-testid="empty_state_header_text"]').textContent, button: getComputedStyle(document.querySelector('[data-testid="empty_state_button_text"]')).display } : null,
      store: JSON.parse(localStorage.getItem("subfeed") || "null"), log: JSON.parse(localStorage.getItem("subfeed.log") || "null"), seen: JSON.parse(localStorage.getItem("subfeed.layout") || "null") };
  })())`).then(JSON.parse);
const dev = (path) => fetch(BASE + path).then((r) => r.json());
const setStore = (on, seen = {}, min = false) => page.eval(`localStorage.clear(); localStorage.setItem("subfeed", ${JSON.stringify(JSON.stringify({ on, min, seen }))}); 1`);
// The right column as drawn: X's blocks shown now, and any ever drawn in a frame.
const BLOCKS = `section, aside, nav, #news`;
// X's left menu: logo, items, Post, account button.
const MENU = `header[role=banner] :is(h1, nav a, nav button, [data-testid=SideNav_NewTweet_Button], [data-testid=SideNav_AccountSwitcher_Button])`;
const MENU_KEPT = "Home,Notifications,Post,Profile";
const sideState = () =>
  page.eval(`JSON.stringify((() => {
    const sc = document.querySelector('[data-testid="sidebarColumn"]');
    const host = document.querySelector("subfeed-switch");
    const shown = (el) => !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== "hidden";
    return { menuSeen: [...(window.__menuSeen || [])].sort().join(), menuNow: [...document.querySelectorAll("${MENU}")].filter(shown).map((el) => el.getAttribute("aria-label") || el.tagName).sort().join(),
      seen: [...(window.__sideSeen || [])], visible: [...sc.querySelectorAll("${BLOCKS}")].filter(shown).length,
      search: shown(sc.querySelector("form[role=search]")), card: shown(host), min: host?.shadowRoot.querySelectorAll("[role=switch]")[1].getAttribute("aria-checked"),
      sub: host?.shadowRoot.querySelectorAll("[role=switch] .sub")[1].textContent, noReload: window.__noReload === 1, store: JSON.parse(localStorage.getItem("subfeed")) };
  })())`).then(JSON.parse);
const clickMin = () => page.eval(`window.__noReload = 1; document.querySelector("subfeed-switch").shadowRoot.querySelectorAll("[role=switch]")[1].click(); 1`);
const load = async (ms = 1500) => {
  await page.goto(URL_ + (process.env.THEME ? "?theme=" + process.env.THEME : ""), ms);
};
const scrollToEnd = async (rounds = 30) => {
  for (let i = 0; i < rounds; i++) {
    await page.eval("window.scrollTo(0, document.body.scrollHeight); 1");
    await sleep(350);
  }
};
const setDays = (n) => page.eval(`localStorage.setItem("subfeed.days", "${n}"); 1`);
const step = (i, times = 1) => page.eval(`window.__noReload = 1; { const b = document.querySelector("subfeed-switch").shadowRoot.querySelectorAll("[role=group] button")[${i}]; for (let n = 0; n < ${times}; n++) b.click(); } 1`);
const tabState = () =>
  page.eval(`JSON.stringify({ tabsSeen: window.__tabsSeen, forYouSeen: window.__forYouSeen, ops: window.__mock.ops.join(","),
    open: [...document.querySelectorAll("[role=tab]")].findIndex((t) => t.getAttribute("aria-selected") === "true"),
    bar: Math.round(document.querySelector("[role=tablist]")?.getBoundingClientRect().height ?? -1),
    top: Math.round(document.querySelector(".head .top")?.getBoundingClientRect().height ?? -1),
    posts: document.querySelectorAll("[data-tab=following] article").length, remembered: localStorage.getItem("mock.tab"),
    noReload: window.__noReload === 1, log: JSON.parse(localStorage.getItem("subfeed.layout") || "null")?.tabs })`).then(JSON.parse);
const openHome = async (tab, min, query = "") => {
  await page.goto(URL_, 300);
  await setStore(false, {}, min);
  await page.eval(`localStorage.setItem("mock.tab", "${tab}"); 1`);
  await page.goto(URL_ + query, 2500);
  return tabState();
};
// Notes each frame that draws X's tab bar or a For you post.
const recordTabs = () => page.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `window.__tabsSeen = 0;
    window.__forYouSeen = 0;
    (function frame() {
      const list = document.querySelector("[role=tablist]");
      if (list && list.getBoundingClientRect().height > 0) window.__tabsSeen++;
      if (document.querySelector('[data-tab="for-you"] article')) window.__forYouSeen++;
      requestAnimationFrame(frame);
    })();`,
});
let s, t;

// The checks come in parts that share nothing but the helpers above, so
// test/run.mjs runs them side by side, each with its own browser and stand-in.
// PART=name runs one of them.
const part = (name) => !process.env.PART || process.env.PART === name;

if (part("feed")) {
  // 1. Off: X untouched.
  await page.goto(URL_, 300);
  await setStore(false);
  await load();
  s = await state();
  check("off: first page rendered untouched", s.ids.length === 20 && s.ads === 0, `posts=${s.ids.length} ads=${s.ads}`);
  check("off: card says Off, under the search bar, above Today's News, after X reorders", s.card?.checked === "false" && s.card?.sub === "Off" && s.card?.prev === "search+spacer" && s.card?.next === "Today’s News", JSON.stringify(s.card));

  // 2. On, nothing read: only the last 72 h, and the feed ends there.
  await setStore(true);
  await load();
  await scrollToEnd();
  s = await state();
  // Reposts show the original's (older) id: their age is when they were reposted.
  const organicAges = s.ages.filter((a, i) => !s.adIds.includes(s.ids[i]) && !s.reposted.includes(s.ids[i]));
  check("on: nothing older than 72 h rendered (ads aside)", Math.max(...organicAges) < 72, `oldest=${Math.max(...organicAges).toFixed(1)} h, posts=${s.ids.length}`);
  check("on: feed ended at 72 h (TerminateTimeline)", s.atBottom === true, `requests=${s.requests}`);
  const reqAtEnd = s.requests;
  await scrollToEnd(8);
  s = await state();
  check("on: no more requests after the end", s.requests === reqAtEnd, `requests ${reqAtEnd} -> ${s.requests}`);
  check("on: ads untouched", s.ads >= 1, `ads=${s.ads}`);
  check("on: card counts old posts", /older than 3 days$/.test(s.card?.sub || ""), s.card?.sub);

  // 3. Read some posts, reload: they're gone, and nothing was removed on screen.
  await setStore(true);
  await load();
  for (let i = 0; i < 8; i++) {
    await page.eval("window.scrollBy(0, 420); 1");
    await sleep(1300);
  }
  await sleep(2600); // debounced save
  s = await state();
  const readIds = Object.keys(s.store?.seen || {});
  check("reading marks posts", readIds.length >= 8, `read=${readIds.length}`);
  await load();
  s = await state();
  const shownAgain = s.ids.filter((id) => readIds.includes(id));
  // A conversation is kept whole while one of its posts is unread (context).
  const shownAlone = shownAgain.filter((id) => !s.inModule.includes(id) && !s.adIds.includes(id));
  console.log("shown again:", shownAgain.map((id) => `${id}${s.adIds.includes(id) ? " (ad)" : ""}${s.inModule.includes(id) ? " (conversation)" : ""}`).join(", "));
  check("reload: read posts not shown again (outside half-read conversations)", shownAlone.length === 0, `shown again=${shownAgain.length} (ads or half-read conversations: ${shownAgain.length - shownAlone.length}), first page posts=${s.ids.length}`);
  check("reload: no post inserted then removed (no flash)", s.removed === 0, `inserted=${s.inserted} removed=${s.removed}`);
  check("reload: card counts read posts", /\d+ read/.test(s.card?.sub || ""), s.card?.sub);
  console.log("log:", JSON.stringify(s.log?.recent?.slice(-3)));

  // 4. The switch: click turns it off and reloads into plain X.
  await setStore(true);
  await load();
  await page.eval(`document.querySelector("subfeed-switch").shadowRoot.querySelector("button").click(); 1`);
  await sleep(1800);
  s = await state();
  check("switch: off after click, page reloaded unfiltered", s.store?.on === false && s.card?.sub === "Off" && s.ids.some((id) => readIds.includes(id)), `on=${s.store?.on} sub=${s.card?.sub}`);
  await page.eval(`document.querySelector("subfeed-switch").shadowRoot.querySelector("button").click(); 1`);
  await sleep(1800);
  s = await state();
  check("switch: back on after click", s.store?.on === true && s.card?.checked === "true", `on=${s.store?.on} sub=${s.card?.sub}`);
}

if (part("all read")) {
  await page.goto(URL_, 300);
  // 3b. The first four pages are all read (what X showed: "Welcome to X!" and no
  // posts). The extension fetches ahead before X draws: X gets unread posts at once.
  const read80 = await dev("/__ids?upto=81");
  const firstUnread = read80.pop();
  await page.goto(URL_, 300);
  await setStore(true, Object.fromEntries(read80.map((id) => [id, Date.now()])));
  await sleep(600); // the page just left can still be loading one more
  await dev("/__reset");
  await load(2500);
  s = await state();
  let served = await dev("/__log");
  const organic = s.ids.filter((id) => !s.adIds.includes(id));
  check("all-read first pages: X draws unread posts, not its empty state", organic.length >= 10 && !s.empty, `posts=${organic.length} empty=${JSON.stringify(s.empty)}`);
  check("all-read first pages: newest unread post first, no read post", organic[0] === firstUnread && !organic.some((id) => read80.includes(id)), `first=${organic[0] === firstUnread} read shown=${organic.filter((id) => read80.includes(id)).length}`);
  check("all-read first pages: pages fetched ahead with X's request, X asked once", s.requests === 1 && served.slice(0, 5).join() === "0,1,2,3,4", `X requests=${s.requests} served=${served.join(",")}`);
  check("all-read first pages: nothing drawn then removed", s.removed === 0, `inserted=${s.inserted} removed=${s.removed}`);
  const firstRows = (s.log?.recent || []).filter((r) => r.cursor === "first");
  check("all-read first pages: counted once, though X's monitor read it first", firstRows.length === 1 && s.card?.sub === `Hid ${firstRows[0].read} read`, `rows=${firstRows.length} sub=${s.card?.sub}`);
  await scrollToEnd(6);
  served = await dev("/__log");
  check("all-read first pages: X's own paging continues after the fetched pages", s.requests >= 1 && new Set(served).size === served.length && served.length > 5, `served=${served.join(",")}`);
  console.log("log:", JSON.stringify((await state()).log?.recent?.slice(-2)));

  // 3c. Everything from the last 72 h read: X's empty state says so.
  const all = await dev("/__ids?upto=400");
  await setStore(true, Object.fromEntries(all.map((id) => [id, Date.now()])));
  await dev("/__reset");
  await load(5000);
  s = await state();
  served = await dev("/__log");
  check("caught up: empty state relabeled, button hidden", s.empty?.header === "You’re all caught up" && s.empty?.button === "none", JSON.stringify(s.empty));
  check("caught up: feed ended at 72 h, X asked once", s.atBottom === true && s.requests === 1, `atBottom=${s.atBottom} X requests=${s.requests} served=${served.length}`);
  console.log("log:", JSON.stringify(s.log?.recent?.slice(-1)));

  // 3d. Read all the way to the oldest post X will serve: X's pages are then empty
  // but for cursors, for ever. That is caught up too, and the paging stops there.
  await dev("/__endless?on=1");
  const every = await dev("/__ids?upto=452");
  const readAll = Object.fromEntries(every.map((id) => [id, Date.now()]));
  await setStore(true, readAll);
  await setDays(30);
  await dev("/__reset");
  await load(7000);
  s = await state();
  served = await dev("/__log");
  check("30 days, all X serves is read: caught up, no endless paging", s.empty?.header === "You’re all caught up" && Math.max(...served) <= 25, `${s.empty?.header} pages=${served.length}`);
  await dev("/__endless?on=0");
  // X too slow to get past everything read: it says so instead of "caught up".
  await dev("/__slow?s=2.5");
  await setStore(true, readAll);
  await dev("/__reset");
  await page.goto(URL_, 8000);
  const during = (await state()).card?.sub;
  await sleep(6500);
  s = await state();
  check("out of time among read posts: counts them while it looks", /^Skipping posts you’ve read: \d+$/.test(during || ""), during);
  check("out of time among read posts: not called caught up", s.empty?.header === "Nothing unread yet" && s.empty?.button === "none" && s.log?.recent?.at(-1)?.short === true, JSON.stringify(s.empty));
  await dev("/__slow?s=0.15");
}

if (part("period")) {
  await page.goto(URL_, 300);
  // 3e. The period. On its own the feed goes back 98 h: 3 days end it, 4 show more
  // and end it at 96 h, 1 ends it at 24 h, 7 show all of it.
  const period = () =>
    page.eval(`JSON.stringify((() => {
      const row = document.querySelector("subfeed-switch").shadowRoot.querySelector("[role=group]");
      const [less, more] = row.querySelectorAll("button");
      return { shown: row.getBoundingClientRect().height > 0, sub: row.querySelector(".sub").textContent, value: row.querySelector("input").value,
        less: !less.disabled, more: !more.disabled, stored: localStorage.getItem("subfeed.days"), noReload: window.__noReload === 1 };
    })())`).then(JSON.parse);
  const oldest = (s) => Math.max(...s.ages.filter((a, i) => !s.adIds.includes(s.ids[i]) && !s.reposted.includes(s.ids[i])));
  await setStore(false);
  await load();
  let p = await period();
  check("period: not shown while Never twice is off", !p.shown, JSON.stringify(p));
  await setStore(true);
  await load();
  p = await period();
  check("period: 3 days at first", p.shown && p.value === "3" && p.sub === "Posts from the last 3 days" && p.less && p.more && p.stored === null, JSON.stringify(p));
  await step(1);
  p = await period();
  check("period: one more day, saved at once, Home reloads a moment later", p.value === "4" && p.stored === "4" && p.noReload, JSON.stringify(p));
  await sleep(2500);
  p = await period();
  await scrollToEnd();
  s = await state();
  check("period 4 days: Home reloaded, posts up to 96 h, and the feed ends there", !p.noReload && p.value === "4" && oldest(s) > 94 && oldest(s) < 96 && s.atBottom === true, `oldest=${oldest(s).toFixed(1)} h atBottom=${s.atBottom}`);
  check("period 4 days: the count says so, and the log", /older than 4 days$/.test(s.card?.sub || "") && s.log?.days === 4, s.card?.sub);
  await page.eval("window.scrollTo(0, 0); 1");
  await step(1);
  await step(0);
  await sleep(1500);
  p = await period();
  check("period: back to where it was, no reload", p.noReload && p.value === "4", JSON.stringify(p));
  await step(0, 8);
  p = await period();
  check("period: 1 day is the least", p.value === "1" && p.stored === "1" && !p.less && p.more && p.sub === "Posts from the last day", JSON.stringify(p));
  await sleep(2500);
  await scrollToEnd(12);
  s = await state();
  check("period 1 day: nothing older than 24 h, and the feed ends there", oldest(s) < 24 && oldest(s) > 22 && s.atBottom === true, `oldest=${oldest(s).toFixed(1)} h`);
  await page.eval("window.scrollTo(0, 0); 1");
  // Typed in, like a person: X's keyboard shortcuts must not hear it.
  const type = async (text, key = "Enter") => {
    await page.eval(`window.__heard = 0; document.addEventListener("keydown", () => window.__heard++); document.querySelector("subfeed-switch").shadowRoot.querySelector("input").focus(); 1`);
    if (text) await page.send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { Enter: 13, ArrowUp: 38, ArrowDown: 40 }[key] });
    return Number(await page.eval("window.__heard"));
  };
  await page.eval("window.__noReload = 1; 1");
  let heard = await type("x7");
  p = await period();
  check("period: 7 typed in, letters dropped, X's shortcuts hear nothing", p.value === "7" && p.stored === "7" && heard === 0 && p.sub === "Posts from the last 7 days", `${JSON.stringify(p)} heard=${heard}`);
  await sleep(2500);
  p = await period();
  await scrollToEnd();
  s = await state();
  check("period 7 days: Home reloaded with every post X has", !p.noReload && oldest(s) > 97 && s.ids.length > 400, `oldest=${oldest(s).toFixed(1)} h posts=${s.ids.length}`);
  await page.eval("window.scrollTo(0, 0); 1");
  await type("99");
  p = await period();
  check("period: 30 days is the most", p.value === "30" && p.stored === "30" && !p.more && p.less, JSON.stringify(p));
  await type("", "ArrowDown");
  p = await period();
  check("period: the down arrow takes a day off", p.value === "29" && p.stored === "29", JSON.stringify(p));
  await sleep(2500);
  // What an older copy of the script, still in an open tab, writes: no period in it.
  await page.eval(`localStorage.setItem("subfeed", JSON.stringify({ on: true, min: false, seen: {} })); 1`);
  await load();
  p = await period();
  check("period: survives what an older copy writes", p.value === "29" && p.shown, JSON.stringify(p));
  await setDays("a lot");
  await load();
  p = await period();
  check("period: a value that makes no sense is 3 days", p.value === "3", JSON.stringify(p));
  // Posts read 20 days ago are remembered: a longer period must not bring them back.
  const readLongAgo = (await dev("/__ids?upto=3")).slice(0, 3);
  await setStore(true, { ...Object.fromEntries(readLongAgo.map((id) => [id, Date.now() - 20 * 86400e3])), 1: Date.now() - 31 * 86400e3 });
  await load();
  for (let i = 0; i < 2; i++) {
    await page.eval("window.scrollBy(0, 420); 1");
    await sleep(1300);
  }
  await sleep(2600);
  s = await state();
  check("read posts are remembered 30 days", readLongAgo.every((id) => id in s.store.seen) && !("1" in s.store.seen), `kept=${readLongAgo.filter((id) => id in s.store.seen).length}/3 forgotten=${!("1" in s.store.seen)}`);
}

if (part("read per day")) {
  await page.goto(URL_, 300);
  // 3f. Read, per day: a ring for each day of the period, today last, closing as
  // that day's posts are read. A day is the posts X's Following served for it.
  const rings = () =>
    page.eval(`JSON.stringify((() => {
      const row = document.querySelector("subfeed-switch").shadowRoot.querySelector(".seen");
      const days = [...row.querySelectorAll(".day")];
      return { shown: row.getBoundingClientRect().height > 0, days: days.length, cells: row.querySelector(".rings").children.length,
        label: row.querySelector(".rings").getAttribute("aria-label"), readout: row.querySelector(".readout").textContent,
        full: days.map((d) => d.classList.contains("full")), names: days.map((d) => d.textContent),
        feed: JSON.parse(localStorage.getItem("subfeed.feed") || "null"), seen: JSON.parse(localStorage.getItem("subfeed") || "{}").seen || {} };
    })())`).then(JSON.parse);
  const byDay = (label) => Object.fromEntries((label || "").split(", ").map((x) => x.split(": ")));
  const midnight = (back) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime(); };
  const nameOf = (back) => (back === 0 ? "Today" : back === 1 ? "Yesterday" : new Date(midnight(back)).toLocaleDateString("en-US", { weekday: "long" }));
  const snow = (ms, seq) => String(((BigInt(ms) - 1288834974657n) << 22n) | BigInt(seq));
  {
    // The stand-in's posts: one every 13 minutes from its start, a conversation
    // (two posts, counted when its newer one came in) at every 20th from the 5th.
    const ids = await dev("/__ids?upto=452");
    const t0 = Number(BigInt(ids[0]) >> 22n) + 1288834974657;
    const when = ids.map((_, i) => t0 - (i % 20 === 6 ? i - 1 : i) * 13 * 60e3);
    await page.goto(URL_, 300);
    await setStore(true, Object.fromEntries(ids.slice(0, 120).map((id) => [id, Date.now()])));
    // A post noted 31 days ago is forgotten with the next save.
    await page.eval(`localStorage.setItem("subfeed.feed", ${JSON.stringify(JSON.stringify({ posts: { 1: Math.round((Date.now() - 31 * 86400e3) / 1000) }, cover: [[Date.now() - 31 * 86400e3, Date.now() - 30.5 * 86400e3]] }))}); 1`);
    await load(2500);
    await scrollToEnd();
    await sleep(2800);
    let r = await rings();
    const want = {};
    for (let back = 2; back >= 0; back--) {
      const [from, to] = [midnight(back), midnight(back - 1)];
      const day = ids.filter((_, i) => when[i] >= from && when[i] < to);
      const read = day.filter((id) => id in r.seen).length;
      want[nameOf(back)] = `${read === day.length ? 100 : Math.floor((100 * read) / day.length)}%`;
    }
    const got = byDay(r.label);
    check("read per day: a ring for each of the 3 days, today last", r.shown && r.days === 3 && r.cells === 3 && Object.keys(got).join() === Object.keys(want).join(), r.label);
    check("read per day: each day is the share of its posts read, every page X served counted once", JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
    check("read per day: today's share shows next to the title", r.readout === `Today${want.Today}`, r.readout);
    check("read per day: noted posts kept in subfeed.feed, nothing past 30 days", Object.keys(r.feed?.posts || {}).length >= 300 && !("1" in r.feed.posts) && r.feed.cover.every((c) => c[0] > Date.now() - 30.1 * 86400e3), `posts=${Object.keys(r.feed?.posts || {}).length} cover=${r.feed?.cover?.length}`);

    // The bar under a ring: the day of the post a third of the way down.
    const here = async () => {
      await sleep(700);
      const h = JSON.parse(await page.eval(`JSON.stringify((() => {
        const line = innerHeight / 3;
        const post = [...document.querySelectorAll('article[data-testid="tweet"], [role="article"][data-href]')].find((el) => { const b = el.getBoundingClientRect(); return b.top <= line && b.bottom >= line; });
        const href = post && (post.dataset.href || post.querySelector("a[href*='/status/'] time").closest("a").getAttribute("href"));
        const days = [...document.querySelector("subfeed-switch").shadowRoot.querySelectorAll(".day")];
        return { id: href?.split("/").pop(), marked: days.flatMap((d, i) => (d.classList.contains("here") ? [days.length - 1 - i] : [])) };
      })())`));
      const t = when[ids.indexOf(h.id)];
      return { ...h, want: t ? [0, 1, 2, 3].find((back) => t >= midnight(back)) : null };
    };
    const spots = [];
    for (const part of [0.05, 0.3, 0.5, 0.7, 0.9]) {
      await page.eval(`window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * ${part}); 1`);
      let h = await here();
      if (!h.id) { await page.eval("window.scrollBy(0, 60); 1"); h = await here(); } // between two posts
      spots.push(h);
    }
    check("where you are: one day marked, the one of the post on screen, as you scroll", spots.every((h) => h.id && h.marked.join() === String(h.want <= 2 ? h.want : "")) && new Set(spots.map((h) => h.want)).size >= 2, JSON.stringify(spots.map((h) => [h.marked.join(), h.want])));
    const away = await page.eval(`(async () => { history.pushState(null, "", "/explore"); await new Promise((r) => setTimeout(r, 1500)); const n = document.querySelector("subfeed-switch").shadowRoot.querySelectorAll(".here").length; history.pushState(null, "", "/home"); return n; })()`);
    check("where you are: nothing marked away from Home", away === 0, String(away));

    // A day X served only part of can't show 100%, even with every post read;
    // a day X served nothing of shows no number. Seeded, on a page with no timeline.
    const y = [midnight(1), midnight(0)];
    const posts = {};
    const seen = {};
    for (let k = 0; k < 10; k++) {
      const id = snow(y[0] + (k + 1) * 3600e3, k);
      posts[id] = Math.round((y[0] + (k + 1) * 3600e3) / 1000);
      seen[id] = Date.now();
    }
    const seed = (cover) => page.eval(`localStorage.setItem("subfeed", ${JSON.stringify(JSON.stringify({ on: true, min: false, seen }))}); localStorage.setItem("subfeed.days", "3"); localStorage.setItem("subfeed.feed", ${JSON.stringify(JSON.stringify({ posts, cover }))}); 1`);
    await seed([[y[0], y[0] + 20 * 3600e3]]);
    await page.goto(BASE + "/explore", 2000);
    r = await rings();
    const part = `${Math.floor((100 * 20 * 3600e3) / (y[1] - y[0]))}%`;
    check("read per day: everything read, but 4 hours never loaded: not 100%", byDay(r.label).Yesterday === part && !r.full[1], r.label);
    check("read per day: days X served nothing of show no number", byDay(r.label).Today === "not loaded" && r.readout === "Today" && byDay(r.label)[nameOf(2)] === "not loaded", `${r.label} | ${r.readout}`);
    await seed([[y[0], y[1]]]);
    await page.goto(BASE + "/explore", 2000);
    r = await rings();
    check("read per day: the whole day loaded and read: 100%, a full dot", byDay(r.label).Yesterday === "100%" && r.full[1] && !r.full[0], r.label);
    const hover = await page.eval(`(() => {
      const plot = document.querySelector("subfeed-switch").shadowRoot.querySelector(".rings");
      const ring = plot.querySelectorAll(".day")[1];
      ring.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      const on = plot.parentElement.querySelector(".readout").textContent;
      plot.dispatchEvent(new PointerEvent("pointerleave"));
      return on + "|" + plot.parentElement.querySelector(".readout").textContent;
    })()`);
    check("read per day: pointing at a day shows its share, then today again", hover === "Yesterday100%|Today", hover);

    // The period sets how many days; past a week they are rows of a calendar,
    // each column a day of the week. Never twice off: no rings.
    await page.eval(`window.__noReload = 1; 1`);
    await step(1, 7);
    await sleep(1300);
    r = await rings();
    check("read per day: 10 days, 10 rings, the first row padded so today ends the last", r.days === 10 && r.cells === 14 && r.names.at(-1) === String(new Date().getDate()), `days=${r.days} cells=${r.cells} last=${r.names.at(-1)}`);
    await step(0, 3);
    await sleep(1300);
    r = await rings();
    check("read per day: a week, one row of initials", r.days === 7 && r.cells === 7 && r.names.every((n) => /^[A-Z]$/.test(n)), r.names.join());
    await setStore(false);
    await load();
    r = await rings();
    check("read per day: not shown while Never twice is off", !r.shown, JSON.stringify(r.shown));
    await setStore(true);
    await load();
  }

  // 5. Card screenshots in each X theme, with a made-up week of reading (the
  // stand-in's own posts only go back four days), on a page with no timeline.
  const sampleWeek = () =>
    page.eval(`(() => {
      const posts = {}, seen = {}, now = new Date();
      [1, 1, 0.88, 1, 0.94, 0.71, 0.34].forEach((v, i) => {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i).getTime();
        const end = Math.min(start + 864e5, Date.now() - 60e3);
        for (let k = 0; k < 100; k++) {
          const t = Math.round(start + ((end - start) * (k + 0.5)) / 100);
          const id = String(((BigInt(t) - 1288834974657n) << 22n) | BigInt(i * 100 + k));
          posts[id] = Math.round(t / 1000);
          if (k < v * 100) seen[id] = Date.now();
        }
      });
      localStorage.clear();
      localStorage.setItem("subfeed", JSON.stringify({ on: true, min: false, seen }));
      localStorage.setItem("subfeed.days", "7");
      localStorage.setItem("subfeed.feed", JSON.stringify({ posts, cover: [[new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime() - 36e5, Date.now()]] }));
      return 1;
    })()`);
  for (const theme of SHOTS ? ["", "dim", "dark"] : []) {
    await page.goto(BASE + "/explore", 300);
    await sampleWeek();
    await page.goto(BASE + "/explore" + (theme ? "?theme=" + theme : ""), 2500);
    await page.eval("window.scrollTo(0, 0); 1");
    await sleep(300);
    const b = JSON.parse(await page.eval(`JSON.stringify(document.querySelector('[data-testid="sidebarColumn"]').getBoundingClientRect())`));
    const card = JSON.parse(await page.eval(`JSON.stringify(document.querySelector("subfeed-switch").getBoundingClientRect())`));
    await page.shot(path.join(root, "docs", `switches-${theme || "light"}.png`), { clip: { x: b.x - 16, y: 0, width: b.width + 32, height: Math.ceil(card.bottom) + 16, scale: 1 } });
  }
}

if (part("minimalist")) {
  await page.goto(URL_, 300);
  // 6. Minimalist: the column keeps its search bar and the switches; X's blocks
  // are never drawn, not for a single frame, even as they load and X reorders them.
  await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__sideSeen = new Set();
      window.__menuSeen = new Set();
      (function frame() {
        const shown = (el) => el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== "hidden";
        const sc = document.querySelector('[data-testid="sidebarColumn"]');
        if (sc) for (const el of sc.querySelectorAll("${BLOCKS}")) if (shown(el)) window.__sideSeen.add(el.id || el.tagName);
        for (const el of document.querySelectorAll("${MENU}")) if (shown(el)) window.__menuSeen.add(el.getAttribute("aria-label") || el.tagName);
        requestAnimationFrame(frame);
      })();`,
  });
  await page.goto(URL_, 300);
  await setStore(false);
  await load(2500);
  let side = await sideState();
  check("control: with Minimalist off, the frame recorder sees X's blocks", side.seen.length >= 4 && side.visible >= 4, `drawn=${side.seen.join(",")}`);
  check("control: with Minimalist off, the whole left menu is drawn", side.menuNow.split(",").length === 16 && side.menuSeen === side.menuNow, side.menuSeen);
  await setStore(false, {}, true);
  await load(2500);
  side = await sideState();
  check("minimalist: X's blocks never drawn while loading and after X reorders", side.seen.length === 0 && side.visible === 0, `drawn=${side.seen.join(",")} visible=${side.visible}`);
  check("minimalist: search bar and switches shown", side.search && side.card && side.min === "true" && side.sub === "Hides ads, suggestions, trends, menu extras", JSON.stringify(side));
  check("minimalist: left menu drew only Home, Notifications, Profile and Post, never the rest", side.menuSeen === MENU_KEPT && side.menuNow === MENU_KEPT, `drawn=${side.menuSeen}`);
  check("minimalist: Never twice left off", side.store?.on === false && side.store?.min === true, JSON.stringify(side.store));
  if (SHOTS) await page.shot(path.join(root, "docs", "minimalist.png"), { clip: { x: 0, y: 0, width: 1200, height: 520, scale: 1 } });
  await clickMin();
  await sleep(300);
  side = await sideState();
  check("minimalist off: blocks back at once, no reload", side.visible >= 4 && side.menuNow.split(",").length === 16 && side.noReload && side.min === "false" && side.store?.min === false, `visible=${side.visible} noReload=${side.noReload} min=${side.min}`);
  await clickMin();
  await sleep(300);
  side = await sideState();
  check("minimalist on: blocks hidden at once, no reload", side.visible === 0 && side.menuNow === MENU_KEPT && side.search && side.card && side.noReload && side.store?.min === true, `visible=${side.visible} noReload=${side.noReload}`);
  await setStore(true, {}, true);
  await load(2500);
  side = await sideState();
  s = await state();
  check("minimalist + Never twice: both on, feed filtered, column hidden", s.card?.checked === "true" && side.min === "true" && side.seen.length === 0 && s.log?.min === true && s.log?.v === VERSION, `never=${s.card?.checked} min=${side.min} drawn=${side.seen.join(",")}`);
  await sleep(2500);
  s = await state();
  check("log: the column's layout is recorded", /^search\/\d+ empty\/64 switches\/\d+ .*nav\[Footer\]\/0$/.test(s.seen?.column || ""), s.seen?.column);
  check("log: the left menu is recorded", /^logo\/0 AppTabBar_Home_Link:keep\/[1-9]\d* AppTabBar_Explore_Link:hide\/0 .*AppTabBar_Profile_Link:keep\/[1-9]\d* AppTabBar_More_Menu:hide\/0 post\/[1-9]\d* account\/0$/.test(s.seen?.menu || ""), s.seen?.menu);

  // 6b. Minimalist on Home: X's tab bar is never drawn, and Following is the
  // timeline shown, whatever tab X remembers. X then remembers Following.
  await recordTabs();
  t = await openHome("for-you", false);
  check("tabs control: with Minimalist off, the tab bar is drawn and For you stays open", t.tabsSeen > 0 && t.bar > 0 && t.open === 0 && t.forYouSeen > 0 && t.ops === "HomeTimeline", JSON.stringify(t));
  t = await openHome("for-you", true);
  check("tabs: For you remembered, Minimalist opens Following before any post is drawn", t.open === 1 && t.forYouSeen === 0 && t.posts >= 10 && t.ops === "HomeTimeline,HomeLatestTimeline", `open=${t.open} forYouDrawn=${t.forYouSeen} posts=${t.posts} ops=${t.ops}`);
  check("tabs: the tab bar is never drawn", t.tabsSeen === 0 && t.bar === 0, `frames=${t.tabsSeen} bar=${t.bar}`);
  check("tabs: X now remembers Following", t.remembered === "following", t.remembered);
  await page.goto(URL_, 2500);
  t = await tabState();
  check("tabs: next load asks X for Following only", t.ops === "HomeLatestTimeline" && t.open === 1 && t.tabsSeen === 0, `ops=${t.ops}`);
  t = await openHome("list", true);
  check("tabs: a pinned list remembered, Following opens", t.open === 1 && t.tabsSeen === 0 && t.remembered === "following", `open=${t.open} remembered=${t.remembered}`);
  t = await openHome("for-you", true, "?narrow=1");
  check("tabs, narrow window: X's top bar stays, only the tab row goes", t.top > 0 && t.bar === 0 && t.tabsSeen === 0 && t.open === 1, `top=${t.top} bar=${t.bar} open=${t.open}`);
  t = await openHome("for-you", false);
  await clickMin();
  await sleep(600);
  t = await tabState();
  check("tabs: turning Minimalist on with For you open switches to Following, no reload", t.open === 1 && t.bar === 0 && t.noReload && t.posts >= 10, `open=${t.open} bar=${t.bar} noReload=${t.noReload}`);
  await clickMin();
  await sleep(300);
  t = await tabState();
  check("tabs: turning Minimalist off shows the tab bar again, on Following", t.bar > 0 && t.open === 1 && t.noReload, `bar=${t.bar} open=${t.open}`);
  await openHome("following", true);
  await sleep(2000);
  t = await tabState();
  check("log: Home's tabs are recorded", /^tabs\/3 open\/1 bar\/\d+\/0$/.test(t.log || ""), t.log);
}

if (part("sync and copies")) {
  await page.goto(URL_, 300);
  // 7. Sync: posts read on another browser or device, merged in by sync.js
  // before X's first timeline arrives, are left out here too; posts read here
  // go to the server. The server is a stand-in kept in sessionStorage.
  const SYNC_SRC = fs.readFileSync(path.join(root, "extension/src/sync.js"), "utf8");
  const FAKE_SERVER = `globalThis.__subfeedSyncTransport = async (msg) => {
    const srv = JSON.parse(sessionStorage.getItem("fakeServer") || '{"seq":0,"rows":[]}');
    const seen = {};
    for (const r of srv.rows) if (r.seq > msg.since) seen[r.id] = r.t;
    const fresh = Object.entries(msg.seen).filter(([id]) => !srv.rows.some((r) => r.id === id));
    if (fresh.length) srv.seq++;
    for (const [id, t] of fresh) srv.rows.push({ id, t, seq: srv.seq });
    srv.calls = (srv.calls || 0) + 1;
    sessionStorage.setItem("fakeServer", JSON.stringify(srv));
    return { ok: true, seq: srv.seq, seen };
  };`;
  {
    const elsewhere = (await dev("/__ids?upto=6")).slice(0, 5);
    await page.goto(URL_, 300);
    await setStore(true);
    await page.eval(`sessionStorage.setItem("fakeServer", ${JSON.stringify(JSON.stringify({ seq: 1, rows: elsewhere.map((id) => ({ id, t: Date.now() - 60e3, seq: 1 })) }))}); 1`);
    await dev("/__reset");
    const { identifier } = await page.send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE_SERVER + "\n" + SYNC_SRC });
    await load(2500);
    s = await state();
    const sync = () => page.eval(`localStorage.getItem("subfeed.sync") + "|" + sessionStorage.getItem("fakeServer")`).then((v) => v.split("|").map((x) => JSON.parse(x)));
    let [cursor, srv] = await sync();
    const shownAlone = s.ids.filter((id) => elsewhere.includes(id) && !s.inModule.includes(id));
    check("sync: posts read elsewhere merged in before X draws", elsewhere.every((id) => id in (s.store?.seen || {})) && cursor?.since === 1 && cursor?.got === 5, JSON.stringify(cursor));
    check("sync: posts read elsewhere not shown here", shownAlone.length === 0 && s.ids.length >= 10, `shown=${shownAlone.length} posts=${s.ids.length}`);
    for (let i = 0; i < 6; i++) {
      await page.eval("window.scrollBy(0, 420); 1");
      await sleep(1300);
    }
    await sleep(2600); // page.js saves
    await page.eval(`document.dispatchEvent(new Event("visibilitychange")); 1`);
    await sleep(500);
    [cursor, srv] = await sync();
    const readHere = Object.keys((await state()).store?.seen || {}).filter((id) => !elsewhere.includes(id));
    const sent = srv.rows.filter((r) => r.seq > 1).map((r) => r.id);
    check("sync: posts read here sent to the server", readHere.length >= 5 && readHere.every((id) => sent.includes(id)), `read here=${readHere.length} sent=${sent.length}`);
    check("sync: posts read elsewhere not sent back", !sent.some((id) => elsewhere.includes(id)), sent.filter((id) => elsewhere.includes(id)).join(","));
    check("sync: cursor follows the server", cursor?.since === srv.seq && cursor?.pushed > 0, `since=${cursor?.since} seq=${srv.seq}`);
    const calls = srv.calls;
    await page.eval(`document.dispatchEvent(new Event("visibilitychange")); 1`);
    await sleep(300);
    [cursor, srv] = await sync();
    check("sync: nothing new, nothing sent twice", srv.rows.length === elsewhere.length + sent.length && srv.calls === calls + 1, `rows=${srv.rows.length} calls=${srv.calls}`);
    await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    // No server set up: one call, then it stops asking.
    const { identifier: offId } = await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `globalThis.__subfeedSyncTransport = async () => { window.__offCalls = (window.__offCalls || 0) + 1; return { ok: false, off: true }; };\n` + SYNC_SRC,
    });
    await load(800);
    await page.eval(`document.dispatchEvent(new Event("visibilitychange")); 1`);
    await sleep(200);
    check("sync off: asks once, then stops", Number(await page.eval("window.__offCalls")) === 1, String(await page.eval("window.__offCalls")));
    await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: offId });
  }

  // 8. Another copy already in the page: after the extension reloads, Chromium
  // can keep injecting its previous copy into X tabs that were open, ahead of the
  // new one. The tab must not freeze, filter twice or show two cards.
  const OLD = fs.readFileSync(path.join(root, "test/fixtures/page-0.4.js"), "utf8"); // v0.4, as shipped
  const withCopy = async (source, min) => {
    const { identifier } = await page.send("Page.addScriptToEvaluateOnNewDocument", {
      // Like a content script at document_start: once <html> exists.
      source: `(() => {
        const run = () => (0, eval)(${JSON.stringify(source)});
        if (document.documentElement) return run();
        const mo = new MutationObserver(() => document.documentElement && (mo.disconnect(), run()));
        mo.observe(document, { childList: true });
      })();`,
    });
    const readFirst = (await dev("/__ids?upto=6")).slice(0, 5);
    await page.goto(URL_, 300);
    await setStore(true, Object.fromEntries(readFirst.map((id) => [id, Date.now()])), min);
    await dev("/__reset");
    await page.goto(URL_, 3000);
    const out = await Promise.race([
      sideState().then(async (side) => ({ side, s: await state(), dup: JSON.parse((await page.eval(`localStorage.getItem("subfeed.dup")`)) || "null"), hosts: Number(await page.eval(`document.querySelectorAll("subfeed-switch").length`)) })),
      sleep(8000).then(() => null),
    ]);
    await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    return out;
  };
  let two = await withCopy(OLD, true);
  check("older copy first: the tab answers (no freeze)", !!two);
  if (two) {
    const row = two.s.log?.recent?.find((r) => r.cursor === "first");
    check("older copy first: it runs alone, filters once, one card", two.s.log?.v === "0.4" && row?.read >= 5 && two.hosts === 1 && two.side.card, `log v=${two.s.log?.v} read=${row?.read} cards=${two.hosts}`);
    check("older copy first: this copy steps aside and says so", two.dup?.running === "older" && two.dup?.skipped === VERSION, JSON.stringify(two.dup));
    check("older copy first: the left menu is still trimmed", two.side.menuNow === MENU_KEPT, two.side.menuNow);
  }
  // An older copy this one can't recognise: the two cards must still settle.
  two = await withCopy(OLD.replaceAll("rewritten(this, raw)", "rewritten(this,raw)"), true);
  check("unrecognised copy first: the tab answers (no freeze)", !!two, two ? `cards=${two.hosts}` : "");
  await page.goto("about:blank", 300);
}

if (part("across X")) {
  await recordTabs();
  await page.goto(URL_, 300);
  // 9. Minimalist across X: no ads or suggestions in any timeline, Following
  // newest first, For you empty, a phone's bars trimmed, Explore only a search box.
  {
    // A call to X's API made by the page, so it goes through the extension.
    const call = (op, method = "GET") =>
      page.eval(`new Promise((resolve) => {
        const x = new XMLHttpRequest();
        x.open("${method}", location.origin + "/i/api/graphql/MOCKqid/${op}");
        x.setRequestHeader("x-client-transaction-id", "t");
        x.onload = () => resolve(x.responseText);
        x.send(${method === "POST" ? `JSON.stringify({ variables: { count: 20 } })` : ""});
      })`);
    const ids = (text, path) => path(JSON.parse(text)).flatMap((i) => (i.entries || []).map((e) => e.entryId.replace(/-\d{6,}$/, "")));
    const detail = (j) => j.data.threaded_conversation_with_injections_v2.instructions;
    const profile = (j) => j.data.user.result.timeline.timeline.instructions;

    // Home, Minimalist alone and with Never twice.
    for (const on of [false, true]) {
      await page.goto(URL_, 300);
      await setStore(on, {}, true);
      await load(2000);
      await scrollToEnd(4);
      s = await state();
      const cut = (s.log?.recent || []).reduce((n, r) => n + (r.cut || 0), 0);
      check(`minimalist${on ? " + Never twice" : ""}: no ad, "Who to follow" or Premium prompt on Home`, s.ads === 0 && s.suggested === 0 && s.ids.length >= 30 && cut >= 3, `ads=${s.ads} suggested=${s.suggested} posts=${s.ids.length} cut=${cut}`);
    }
    await page.goto(URL_, 300);
    await setStore(false);
    await load(2000);
    await scrollToEnd(4);
    s = await state();
    check("control: without Minimalist, X's ads and suggestions are drawn", s.ads >= 1 && s.suggested >= 4, `ads=${s.ads} suggested=${s.suggested}`);

    // Following sorted by "Popular": Minimalist asks for newest first.
    await page.goto(URL_, 300);
    await setStore(true, {}, true);
    await dev("/__reset");
    await page.goto(URL_ + "?ranked=1", 2000);
    await scrollToEnd(3);
    let ranked = await dev("/__ranked");
    s = await state();
    check("minimalist: Following asked newest first, never Popular", ranked.length >= 2 && ranked.every((r) => r === false) && s.ids.length >= 20, `server saw enableRanking=${ranked.join(",")}`);
    await dev("/__reset");
    await setStore(true);
    await page.goto(URL_ + "?ranked=1", 1500);
    ranked = await dev("/__ranked");
    check("control: without Minimalist, Popular stays Popular", ranked[0] === true, ranked.join(","));

    // For you, should X load it: empty, and ended.
    await page.goto(URL_, 300);
    await setStore(false, {}, true);
    await load(1500);
    let text = await call("HomeTimeline", "POST");
    let list = JSON.parse(text).data.home.home_timeline_urt.instructions;
    const forYouLeft = list.flatMap((i) => i.entries || []).filter((e) => !e.content?.cursorType).length;
    check("minimalist: For you comes back empty and ended", forYouLeft === 0 && list.some((i) => i.type === "TimelineTerminateTimeline"), `entries left=${forYouLeft}`);

    // A post's replies and a profile.
    check("minimalist: a post's replies lose the ads and Discover more", ids(await call("TweetDetail"), detail).join() === "tweet,conversationthread-1,cursor-bottom-1"
      && JSON.parse(await call("TweetDetail")).data.threaded_conversation_with_injections_v2.instructions[0].entries[1].content.items.length === 1, ids(await call("TweetDetail"), detail).join());
    text = await call("UserTweets");
    check("minimalist: a profile loses its ads, Who to follow and an ad added to a thread", ids(text, profile).join() === "tweet,tweet,cursor-bottom-1" && profile(JSON.parse(text))[2].moduleItems.length === 1, ids(text, profile).join());
    const rawUser = await fetch(BASE + "/i/api/graphql/MOCKqid/UserByScreenName").then((r) => r.text());
    check("minimalist: a call with no timeline is passed on as it came", (await call("UserByScreenName")) === rawUser);
    await setStore(false);
    await load(800);
    check("control: without Minimalist, replies keep what X sent", ids(await call("TweetDetail"), detail).join() === "tweet,conversationthread-1,promoted-tweet,tweetdetailrelatedtweets-1,cursor-bottom-1", ids(await call("TweetDetail"), detail).join());

    // A phone: Home's tabs are in X's top bar. Only Following shows there, For you
    // never, and the bottom bar and drawer keep what Minimalist keeps.
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__forYouTabSeen = 0;
        (function frame() {
          const tab = document.querySelector("[role=tablist] [role=tab]");
          if (tab && tab.getBoundingClientRect().height > 0 && /For you/.test(tab.textContent)) window.__forYouTabSeen++;
          requestAnimationFrame(frame);
        })();`,
    });
    const shownLinks = (sel) => page.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((a) => a.getBoundingClientRect().height > 0).map((a) => a.textContent.trim()).join()`);
    t = await openHome("for-you", true, "?phone=1");
    await sleep(1500);
    t = await tabState();
    const phoneTabs = await page.eval(`[...document.querySelectorAll("[data-testid=TopNavBar] [role=tab]")].filter((a) => a.getBoundingClientRect().height > 0).map((a) => a.textContent).join()`);
    check("phone: For you remembered, Following opens, For you's posts never drawn", t.open === 1 && t.forYouSeen === 0 && t.posts >= 10 && t.remembered === "following", `open=${t.open} forYouDrawn=${t.forYouSeen} posts=${t.posts}`);
    check("phone: the top bar shows Following alone, For you never drawn", phoneTabs === "Following" && Number(await page.eval("window.__forYouTabSeen")) === 0, `tabs shown=${phoneTabs} forYouFrames=${await page.eval("window.__forYouTabSeen")}`);
    check("phone: bottom bar keeps Home, Search and Notifications", (await shownLinks("#layers nav a")) === "Home,Search,Notifications", await shownLinks("#layers nav a"));
    check("phone: drawer keeps Profile, Bookmarks and Settings", (await shownLinks("#drawer a")) === "Profile,Bookmarks,Settings and privacy", await shownLinks("#drawer a"));
    check("phone: no Upgrade button in the top bar", (await shownLinks("[data-testid=TopNavBar] a")).split(",").every((x) => x !== "Upgrade"), await shownLinks("[data-testid=TopNavBar] a"));
    check("log: a phone's tabs are recorded", / phone shown\/1$/.test(t.log || ""), t.log);
    const bar = JSON.parse(await page.eval(`localStorage.getItem("subfeed.layout")`) || "null")?.bar;
    check("log: a phone's bottom bar is recorded", /^\/home\/[1-9]\d* \/explore\/[1-9]\d* \/i\/grok\/0 \/notifications\/[1-9]\d* \/i\/chat\/0$/.test(bar || ""), bar);
    t = await openHome("for-you", false, "?phone=1");
    check("phone control: without Minimalist, For you stays open and every link shows", t.open === 0 && (await shownLinks("#layers nav a")).split(",").length === 5, `open=${t.open}`);

    // Explore: only its search box. And Grok, Premium, "You might like" and an
    // ad drawn without its timeline marks are hidden wherever they are.
    const exploreState = () => page.eval(`JSON.stringify(Object.fromEntries(["xsearch", "xtabs", "xtrends", "xad", "xpost", "xgrok", "xgrok2", "xvideo", "xpremium", "xlike"].map((id) => [id, document.getElementById(id)?.getBoundingClientRect().height > 0])))`).then(JSON.parse);
    await setStore(false, {}, true);
    await page.goto(BASE + "/explore", 800);
    let ex = await exploreState();
    check("explore: only the search box, and the posts' own parts", JSON.stringify(ex) === JSON.stringify({ xsearch: true, xtabs: false, xtrends: false, xad: false, xpost: true, xgrok: false, xgrok2: false, xvideo: true, xpremium: false, xlike: false }), JSON.stringify(ex));
    await setStore(false);
    await page.goto(BASE + "/explore", 800);
    ex = await exploreState();
    check("explore control: without Minimalist, all of it shows", Object.values(ex).every(Boolean), JSON.stringify(ex));
    await setStore(false, {}, true);
    await load(1000);
    const nav = await page.eval(`(() => { const h = document.documentElement; history.pushState(null, "", "/explore"); const a = h.hasAttribute("data-subfeed-explore"); history.pushState(null, "", "/home"); return [a, h.hasAttribute("data-subfeed-explore"), h.hasAttribute("data-subfeed-home")].join(); })()`);
    check("explore: emptied the moment X opens it, back to Home after", nav === "true,false,true", nav);
  }
}

if (part("newer client")) {
  await page.goto(URL_, 300);
  // X's newer client (x-web, December 2026): timelines come through fetch in
  // other names (entry_id, cursor_type, __typename), the page has no test ids,
  // and Home's tab and Following's sort are kept in localStorage.
  {
    const XWEB = BASE + "/home?xweb=1";
    const read8 = await dev("/__ids?upto=8");
    await page.goto(XWEB, 300);
    await page.eval(`localStorage.clear();
      localStorage.setItem("subfeed", ${JSON.stringify(JSON.stringify({ on: true, min: true, seen: {} }))});
      localStorage.setItem("home.selectedTimeline.42", "for-you");
      localStorage.setItem("home.followingSort.42", "popular"); 1`);
    await page.eval(`(() => { const s = JSON.parse(localStorage.getItem("subfeed")); for (const id of ${JSON.stringify(read8)}) s.seen[id] = Date.now(); localStorage.setItem("subfeed", JSON.stringify(s)); return 1; })()`);
    await fetch(BASE + "/__reset");
    await page.goto(XWEB, 2000);
    const xs = () => page.eval(`JSON.stringify((() => {
      const M = window.__mock, shown = (el) => !!el && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== "hidden";
      const host = document.querySelector("subfeed-switch");
      return { urls: M.urls, atBottom: M.atBottom, entries: M.entries.map((e) => e.entry_id),
        ids: [...document.querySelectorAll("[role=article][data-href]")].map((a) => a.dataset.href.split("/").pop()),
        tab: localStorage.getItem("home.selectedTimeline.42"), sort: localStorage.getItem("home.followingSort.42"),
        card: !!host && shown(host) && !!host.closest("aside"), search: shown(document.querySelector("aside form[role=search]")),
        blocks: [...document.querySelectorAll("aside section, aside nav")].filter(shown).length,
        menu: [...document.querySelectorAll("[data-app-frame-nav] :is(nav a, nav button, a[href='/compose/post'], button[aria-label='Account menu'], a[aria-label=X])")].filter(shown).map((el) => el.getAttribute("aria-label")).join(),
        tabs: shown(document.querySelector("main header [role=tablist]")), grok: shown(document.querySelector("[data-slot=xds-dock-window]")),
        seen: Object.keys(JSON.parse(localStorage.getItem("subfeed"))?.seen || {}).length, log: JSON.parse(localStorage.getItem("subfeed.log") || "null") };
    })())`).then(JSON.parse);
    let x = await xs();
    const firstVars = JSON.parse(new URL(x.urls[0], BASE).searchParams.get("variables"));
    check("newer client: Following opens, newest first", x.tab === "following" && x.sort === "recent" && /HomeLatestTimelineQuery/.test(x.urls[0]) && firstVars.enableRanking === false, `${x.tab} ${x.sort} ${x.urls[0].split("?")[0]} enableRanking=${firstVars.enableRanking}`);
    check("newer client: read posts, ads and suggestions never drawn", x.ids.length >= 10 && !x.ids.some((id) => read8.includes(id)) && !x.entries.some((e) => /^(promoted|who-to-follow|messageprompt)/.test(e)), `posts=${x.ids.length} read shown=${x.ids.filter((id) => read8.includes(id)).length} entries=${x.entries.filter((e) => /^(promoted|who|message)/.test(e)).join()}`);
    check("newer client: counted in the log", x.log?.v === VERSION && x.log.recent.at(-1)?.op === "HomeLatestTimeline" && x.log.recent.at(-1).read >= 6 && x.log.recent.at(-1).ranked === false, JSON.stringify(x.log?.recent.at(-1)));
    check("newer client: right column keeps its search bar and the card", x.card && x.search && x.blocks === 0, `card=${x.card} search=${x.search} blocks shown=${x.blocks}`);
    check("newer client: left menu keeps Home, Notifications, Profile and Post", x.menu === "Home,Notifications,Profile,Post", x.menu);
    check("newer client: no tab bar and no Grok button", !x.tabs && !x.grok, `tabs=${x.tabs} grok=${x.grok}`);
    for (let i = 0; i < 6; i++) {
      await page.eval("window.scrollBy(0, 420); 1");
      await sleep(1300);
    }
    await sleep(2300); // read posts are saved two seconds after the last one
    x = await xs();
    check("newer client: posts on screen are marked read", x.seen >= 8 + 6, `seen=${x.seen}`);
    const marked = () => page.eval(`[...document.querySelector("subfeed-switch").shadowRoot.querySelectorAll(".day")].flatMap((d, i, all) => (d.classList.contains("here") ? [all.length - 1 - i] : [])).join()`);
    const near = await marked();
    await scrollToEnd(40);
    await page.eval("window.scrollTo(0, document.documentElement.scrollHeight * 0.6); 1"); // about 43 h back
    await sleep(700);
    const far = await marked();
    check("newer client: the bar moves to an older day down the feed", /^\d$/.test(near) && /^\d$/.test(far) && Number(far) > Number(near), `${near} days back, then ${far}`);
    x = await xs();
    // Age = when it reached the timeline: a repost's own id, in its entry id.
    const oldestX = Math.max(...x.entries.filter((e) => /^tweet-\d+$/.test(e)).map((e) => (Date.now() - (Number(BigInt(e.slice(6)) >> 22n) + 1288834974657)) / 3600e3));
    check("newer client: Following ends at 72 h", x.atBottom === true && oldestX < 72 && oldestX > 60, `atBottom=${x.atBottom} oldest=${oldestX.toFixed(1)} h requests=${x.urls.length}`);
    await page.eval(`localStorage.clear(); localStorage.setItem("home.selectedTimeline.42", "for-you"); localStorage.setItem("home.followingSort.42", "popular"); 1`);
    await page.goto(XWEB, 1500);
    x = await xs();
    check("newer client control: switches off, X's choices and its column stay", x.tab === "for-you" && x.sort === "popular" && x.blocks > 0 && x.tabs && /HomeTimelineQuery/.test(x.urls[0]), `${x.tab} ${x.sort} blocks=${x.blocks}`);
  }
}

const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
