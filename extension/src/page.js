/* SubFeed for X: two switches and a period.

   "Minimalist" hides X's right column (news, trends, who to follow, footer)
   except its search bar and these switches, leaves only Home,
   Notifications, Profile and Post in the left menu, and drops Home's tab
   bar (For you, Following) to keep you on Following, before X draws them.
   Following stays newest first, and For you stays empty. Ads, "Who to
   follow", "Discover more" and other suggested posts or people are taken out
   of every timeline X loads (Home, a post's replies, profiles, search), and
   Explore is only a search box. Grok and Premium prompts go too. On a phone
   (or a narrow window) the bottom bar keeps Home, Search and Notifications.

   "Never twice": when it is on, X's home
   timeline (For you and Following) leaves out
   - posts you have already read (on screen for about a second, anywhere on X),
   - posts older than the period you choose on the card, in days (3 until you
     change it); the Following feed simply ends there.

   Posts are removed from X's own timeline responses before X renders them,
   so a reload paints only what is left: nothing flashes, collapses or jumps,
   and X never pages back through days of hidden posts. When a page has
   (almost) nothing unread left, older pages are fetched with X's own request
   and merged in before X sees it.

   "Read": under the period, a ring for each of its days closes as you read
   the posts Following had for that day. X's client loads timelines with
   XMLHttpRequest and reads responseText, which is what this wraps; that is
   why it runs in the page's world, at document_start. */
(() => {
  "use strict";
  const VERSION = "0.12.0";
  const HOUR = 3600e3;
  const DAY = 24 * HOUR;
  const DAYS = 3; // the period, until you choose another
  const MAX_DAYS = 30;
  const FORGET = MAX_DAYS * DAY; // read posts are remembered as long as the longest period
  const KEY = "subfeed";
  // The period has a key of its own: a copy of this script from before 0.9, still
  // running in a tab that was open, rewrites KEY with only what it knows.
  const DAYS_KEY = KEY + ".days";
  // X's older client names its calls HomeTimeline, its newer one (x-web, since
  // December 2026) HomeTimelineQuery.
  const TIMELINE = /\/graphql\/[\w-]+\/(HomeTimeline|HomeLatestTimeline)(?:Query)?(?:[?/]|$)/;
  const GRAPHQL = /\/graphql\/[\w-]+\/(\w+)(?:[?/]|$)/;
  const STATUS = /\/status\/(\d+)/;
  const EPOCH = 1288834974657; // X's snowflake ids carry their creation time

  // ---------- state: X's localStorage, so the filter can read it synchronously
  function read() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s === "object") return { on: !!s.on, min: !!s.min, seen: s.seen || {} };
    } catch {}
    return { on: false, min: false, seen: {} };
  }
  const S = read();
  // Left by a diagnostic build used to port this to X's newer app.
  try {
    for (const k of ["subfeed.probe", "subfeed.probe4"]) localStorage.removeItem(k);
  } catch {}
  let saveTimer = 0;
  // Writes what this tab read; the switches are taken from storage unless
  // this tab is the one flipping them, so a stale tab never undoes a toggle.
  function save(change = {}) {
    clearTimeout(saveTimer);
    saveTimer = 0;
    const disk = read(); // other X tabs may have read posts since
    S.on = "on" in change ? change.on : disk.on;
    S.min = "min" in change ? change.min : disk.min;
    for (const [id, t] of Object.entries(disk.seen)) if (!(id in S.seen)) S.seen[id] = t;
    const min = Date.now() - FORGET;
    for (const [id, t] of Object.entries(S.seen)) if (typeof t !== "number" || t < min) delete S.seen[id];
    const text = JSON.stringify(S);
    try {
      localStorage.setItem(KEY, text);
    } catch {
      // Storage is full: the counts per day give way to the posts you read.
      try {
        localStorage.removeItem(KEY + ".feed");
        localStorage.setItem(KEY, text);
      } catch {}
    }
  }
  function readDays() {
    let n = NaN;
    try {
      n = parseInt(localStorage.getItem(DAYS_KEY), 10);
    } catch {}
    return n >= 1 && n <= MAX_DAYS ? n : DAYS;
  }
  let days = readDays();
  const inDays = (n) => (n === 1 ? "1 day" : `${n} days`);
  let running = false; // false in a copy that steps aside (see below)
  function adopt() {
    const disk = read();
    S.on = disk.on;
    S.min = disk.min;
    days = readDays();
    Object.assign(S.seen, disk.seen);
    minimal();
    if (!running) return;
    chartDirty = true;
    paint();
    homeTabs();
  }
  addEventListener("storage", (e) => (e.key === KEY || e.key === DAYS_KEY) && adopt()); // another tab
  // sync.js merged in posts read on another browser or device
  addEventListener("message", (e) => e.source === window && e.data?.subfeed === "adopt" && adopt());
  addEventListener("pagehide", () => saveTimer && save());

  // ---------- Minimalist: the right column keeps its search bar and the
  // switches; whatever X puts after the switches is hidden. Until they are in
  // place the column stays invisible, so news and trends never show, even for
  // a frame. The left menu loses X's logo, its account button and every item
  // but these (by test id, else by link, as X renames things):
  const KEEP = [
    '[data-testid="AppTabBar_Home_Link"]', '[href="/home"]',
    '[data-testid="AppTabBar_Notifications_Link"]', '[href="/notifications"]',
    '[data-testid="AppTabBar_Profile_Link"]', '[aria-label="Profile"]',
    '[data-testid="SideNav_NewTweet_Button"]', '[href="/compose/post"]',
  ].join(", ");
  // X has two web clients: the older one marks its parts with test ids, the
  // newer one (x-web, which X moves accounts to since December 2026) has none,
  // so its parts are found by their place in its frame.
  const MENU = ':is(header[role="banner"] nav[role="navigation"], [data-app-frame-nav] nav)';
  const COLUMN = ':is([data-testid="sidebarColumn"], [data-app-frame] > div > div > aside)';
  // On a phone the menu is a bottom bar and a drawer (behind your picture):
  // these go from both, and from the desktop menu's "More".
  const EXTRAS = [
    '[href="/i/grok"]', '[href^="/i/chat"]', '[href="/messages"]', '[href$="/communities"]', '[href^="/i/communities"]',
    '[href^="/i/premium"]', '[href^="/i/verified"]', '[href="/jobs"]', '[href^="/i/jf/"]', '[href^="/i/spaces"]',
    '[href="/i/connect_people"]', '[href^="/i/topics"]', '[href^="/i/monetization"]', '[href="/i/calls"]',
    '[href*="ads.x.com"]', '[href*="ads.twitter.com"]', '[href^="/compose/articles"]',
  ].join(", ");
  const pageSheet = new CSSStyleSheet();
  pageSheet.replaceSync(`
    html[data-subfeed-min] ${COLUMN}:not(:has(subfeed-switch)) { visibility: hidden !important; }
    html[data-subfeed-min] subfeed-switch ~ *,
    html[data-subfeed-min] header[role="banner"] h1,
    html[data-subfeed-min] [data-app-frame-nav] > div > div:has(> a[aria-label="X"]),
    html[data-subfeed-min] [data-testid="SideNav_AccountSwitcher_Button"],
    html[data-subfeed-min] [data-app-frame-nav] button[aria-label="Account menu"],
    html[data-subfeed-min] [data-slot="xds-dock-window"]:has([data-icon="icon-logo-grok"]),
    html[data-subfeed-min] [data-subfeed-tabs],
    html[data-subfeed-home] [data-testid="TopNavBar"] [role="tablist"] > :not(:nth-child(2)),
    html[data-subfeed-min] ${MENU} :is(a, button):not(${KEEP}),
    html[data-subfeed-min] :is(nav, #layers, [role="dialog"], [role="menu"]) a:is(${EXTRAS}),
    html[data-subfeed-min] [data-testid="TopNavBar"] a[href^="/i/premium"],
    html[data-subfeed-min] [data-testid="GrokDrawer"],
    html[data-subfeed-min] button[aria-label*="Grok"],
    html[data-subfeed-min] button[data-testid="grokImgGen"],
    html[data-subfeed-min] [data-testid="tweet"] a[href="/i/grok"],
    html[data-subfeed-min] [data-testid^="followups_"],
    html[data-subfeed-min] a[href^="/i/premium_sign_up"],
    html[data-subfeed-min] [data-testid="verified_profile_upsell"],
    html[data-subfeed-min] [data-testid="verified_profile_visitor_upsell"],
    html[data-subfeed-min] [data-testid="super-upsell-UpsellCardRenderProperties"],
    html[data-subfeed-min] [data-testid="primaryColumn"] aside[role="complementary"],
    html[data-subfeed-min] [data-app-frame] main [data-who-to-follow],
    html[data-subfeed-min] [data-testid="cellInnerDiv"]:has([data-testid="placementTracking"] article[data-testid="tweet"]),
    html[data-subfeed-explore] :is([data-testid="primaryColumn"], [data-testid="TopNavBar"]) nav:has([role="tablist"]),
    html[data-subfeed-explore] [data-testid="primaryColumn"] section,
    html[data-subfeed-explore] [data-app-frame] main header [role="tablist"],
    html[data-subfeed-explore] [data-app-frame] main section { display: none !important; }
  `);
  // Explore without what X picks for you: only its search box stays.
  const EXPLORE = /^\/explore(\/|$)/;
  function minimal() {
    if (!document.adoptedStyleSheets.includes(pageSheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, pageSheet];
    const html = document.documentElement;
    if (html.hasAttribute("data-subfeed-min") !== S.min) html.toggleAttribute("data-subfeed-min", S.min);
    const explore = S.min && EXPLORE.test(location.pathname);
    if (html.hasAttribute("data-subfeed-explore") !== explore) html.toggleAttribute("data-subfeed-explore", explore);
    const home = S.min && location.pathname === "/home";
    if (html.hasAttribute("data-subfeed-home") !== home) html.toggleAttribute("data-subfeed-home", home);
  }
  // X's newer client keeps Home's tab and Following's sort in localStorage,
  // per account, and reads them as Home opens: Following, newest first.
  function following() {
    if (!S.min) return;
    try {
      const keys = Object.keys(localStorage);
      let user = keys.map((k) => /^home\.(?:selectedTimeline|followingSort(?:InUse)?)\.(\d+)$/.exec(k)?.[1]).find(Boolean);
      user ||= /(?:^|;\s*)twid=u(?:%3D|=)(\d+)/.exec(document.cookie)?.[1];
      if (!user) return;
      const want = { [`home.selectedTimeline.${user}`]: "following", [`home.followingSort.${user}`]: "recent", [`home.followingSortInUse.${user}`]: "recent" };
      for (const [k, v] of Object.entries(want)) if (localStorage.getItem(k) !== v) localStorage.setItem(k, v);
    } catch {}
  }
  minimal();
  following();
  // X changes pages without loading one: Explore is emptied before it draws.
  for (const name of ["pushState", "replaceState"]) {
    const native = history[name];
    history[name] = function () {
      if (location.pathname !== "/home") following();
      const out = native.apply(this, arguments);
      minimal();
      return out;
    };
  }
  addEventListener("popstate", () => (following(), minimal()));

  // ---------- one copy per page. After the extension reloads, Chromium can
  // keep injecting the copy it had before into X tabs that were already open,
  // ahead of this one. Two copies would filter twice and fight over the switches, so
  // the first one in runs, and a later one only adds the stylesheet above (for
  // the left menu, which older copies don't hide). Every copy since v0.3 reads
  // XHR responses through rewritten(); v0.4.7 and later also mark the window.
  const reader = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText")?.get;
  const older = !!reader && /rewritten\(this, raw\)/.test(Function.prototype.toString.call(reader));
  if (window.__subfeed || older) {
    try {
      localStorage.setItem(KEY + ".dup", JSON.stringify({ t: Date.now(), running: window.__subfeed || "older", skipped: VERSION, path: location.pathname }));
    } catch {}
    return;
  }
  Object.defineProperty(window, "__subfeed", { value: VERSION });
  running = true;

  // ---------- the filter
  const stats = { responses: 0, read: 0, old: 0, cut: 0 };
  let forYouShown = false; // Home's last timeline was For you, emptied by Minimalist
  let stoppedShort = false; // ...or ran out of time before the end of the period
  let skipping = 0; // read posts passed so far, while looking for an unread one
  const idTime = (id) => {
    try {
      return Number(BigInt(id) >> 22n) + EPOCH;
    } catch {
      return 0;
    }
  };
  const unwrap = (r) => (r && r.__typename === "TweetWithVisibilityResults" ? r.tweet : r);
  // The two clients get the same timelines with other names: entryId or
  // entry_id, cursorType or cursor_type, an instruction's type or __typename.
  const entryId = (e) => e?.entryId ?? e?.entry_id ?? "";
  const cursorType = (e) => e?.content?.cursorType ?? e?.content?.cursor_type;
  const kind = (ins) => ins?.type ?? ins?.__typename;
  const isAd = (ic) => !!(ic?.promotedMetadata || ic?.promoted_metadata);
  // A new instruction, named the way the response names its own.
  const instruction = (list, type, fields) => (list.some((i) => "__typename" in i && !("type" in i)) ? { __typename: type, ...fields } : { type, ...fields });

  function post(ic) {
    if (!ic || (ic.itemType ?? ic.__typename) !== "TimelineTweet" || isAd(ic)) return null;
    const t = unwrap(ic.tweet_results?.result);
    if (!t?.rest_id) return null;
    const original = unwrap((t.legacy?.retweeted_status_result ?? t.legacy?.retweeted_status_results)?.result);
    // Age = when it reached your timeline (a repost's own id); identity = the
    // original post, so the same post reposted by three people shows once.
    return { id: original?.rest_id || t.rest_id, at: idTime(t.rest_id) };
  }

  // The posts in a timeline entry, or null for anything that isn't only
  // organic posts (ads, cursors, who-to-follow...), which is left alone.
  function postsOf(entry) {
    if (/^promoted/i.test(entryId(entry))) return null;
    const c = entry.content || {};
    const ics = c.itemContent ? [c.itemContent] : Array.isArray(c.items) ? c.items.map((i) => i?.item?.itemContent) : [];
    const posts = ics.map(post);
    return posts.length && posts.every(Boolean) ? posts : null;
  }

  const instructionsOf = (json) => {
    const ins = json?.data?.home?.home_timeline_urt?.instructions;
    return Array.isArray(ins) ? ins : null;
  };
  const isEnd = (ins) => kind(ins) === "TimelineTerminateTimeline" && ins.direction === "Bottom";
  const isCursor = (entry) => !!cursorType(entry);
  const end = (list) => instruction(list, "TimelineTerminateTimeline", { direction: "Bottom" });

  // ---------- Minimalist in X's timelines: ads and suggestions, found by the
  // entry ids X gives them, are taken out of every timeline it loads.
  const SUGGESTED = /^(promoted|who-?to-?(follow|subscribe)|(communit(y|ies)|topics?|lists?)-to-(join|follow)|tweetdetailrelatedtweets|messageprompt|relevance-?prompt|pivot)/i;
  // Every list of instructions in a response, wherever X puts it (Home,
  // TweetDetail, UserTweets, SearchTimeline...).
  function instructionLists(obj, out = [], depth = 0) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj) || depth > 7) return out;
    if (Array.isArray(obj.instructions)) out.push(obj.instructions);
    else for (const v of Object.values(obj)) instructionLists(v, out, depth + 1);
    return out;
  }
  // Takes ads and suggestions out, in place; returns how many went.
  function tidy(json) {
    let cut = 0;
    const keepItem = (it) => !SUGGESTED.test(entryId(it)) && !isAd(it?.item?.itemContent);
    const keepEntry = (e) => {
      if (SUGGESTED.test(entryId(e)) || isAd(e?.content?.itemContent)) return false;
      const items = e?.content?.items;
      if (Array.isArray(items)) {
        e.content.items = items.filter(keepItem);
        if (items.length && !e.content.items.length) return false;
      }
      return true;
    };
    for (const list of instructionLists(json)) {
      for (const ins of list) {
        if (Array.isArray(ins.entries)) {
          const n = ins.entries.length;
          ins.entries = ins.entries.filter(keepEntry);
          cut += n - ins.entries.length;
        }
        for (const key of ["moduleItems", "module_items"]) {
          if (!Array.isArray(ins[key])) continue;
          const n = ins[key].length;
          ins[key] = ins[key].filter(keepItem);
          cut += n - ins[key].length;
        }
      }
    }
    return cut;
  }

  // ---------- how much of each day you have read. Following runs newest
  // first, so the pages X serves there say what a day held: each post is noted
  // with the time it reached the timeline, and so is the stretch of time each
  // page spans. A page goes on from the one whose cursor asked for it, so the
  // stretches join up. A day's share is the posts you read out of those X
  // served for it, times how much of the day X has served: a day with an
  // evening X never loaded can't reach 100%.
  const FEED_KEY = KEY + ".feed";
  const MAX_POSTS = 40000; // a month of a busy Following
  function readFeed() {
    try {
      const f = JSON.parse(localStorage.getItem(FEED_KEY));
      if (f?.posts && typeof f.posts === "object" && Array.isArray(f.cover)) return f;
    } catch {}
    return { posts: {}, cover: [] };
  }
  const F = readFeed(); // posts: id -> when it reached the timeline (s); cover: [from, to] (ms)
  const marks = new Map(); // a cursor X gave -> where its page ends, and if it asks for newer posts
  let feedTimer = 0;
  let chartDirty = true;

  // Stretches of time, sorted and joined where they touch.
  function join(list) {
    const out = [];
    for (const [lo, hi] of list.filter((c) => c[1] >= c[0]).sort((a, b) => a[0] - b[0])) {
      const last = out[out.length - 1];
      if (last && lo <= last[1]) last[1] = Math.max(last[1], hi);
      else out.push([lo, hi]);
    }
    return out;
  }

  // One page of Following, as X sent it (before anything is filtered out).
  function tally(json, req, cursor) {
    const sent = req.sent || Date.now();
    const times = [];
    let count = 0;
    for (const ins of instructionsOf(json) || []) {
      if (kind(ins) !== "TimelineAddEntries" || !Array.isArray(ins.entries)) continue;
      for (const entry of ins.entries) {
        const posts = postsOf(entry);
        if (!posts) continue;
        const at = Math.max(...posts.map((p) => p.at));
        if (!at) continue;
        times.push(at);
        count += posts.length;
        // A conversation counts on the day it came in, as a whole.
        for (const p of posts) if (!(p.id in F.posts)) F.posts[p.id] = Math.round(at / 1000);
      }
    }
    const lo = times.length ? Math.min(...times) : null;
    const from = cursor ? marks.get(cursor) : null;
    let stretch = null;
    if (!cursor) stretch = [lo ?? sent, sent]; // the top: everything up to now
    // X asking for what's newer: a full answer (as many posts as X asked for,
    // conversations counted post by post) may stop short of the last top.
    else if (from?.top) stretch = [count >= (req.count || 20) ? lo : from.t, sent];
    else if (from) stretch = [lo ?? from.t, from.t]; // older, right below the page before
    else if (lo) stretch = [lo, Math.max(...times)]; // a cursor this tab didn't see given
    if (!stretch) return;
    F.cover = join([...F.cover, stretch]);
    const bottom = cursorOf(json, "Bottom");
    const top = cursorOf(json, "Top");
    if (bottom) marks.set(bottom, { top: false, t: stretch[0] });
    if (top && (!cursor || from?.top)) marks.set(top, { top: true, t: sent });
    chartDirty = true;
    clearTimeout(feedTimer);
    feedTimer = setTimeout(saveFeed, 1500);
  }

  // What other X tabs noted goes in too; posts and stretches older than the
  // longest period go.
  function saveFeed() {
    clearTimeout(feedTimer);
    feedTimer = 0;
    const disk = readFeed();
    for (const [id, t] of Object.entries(disk.posts)) if (!(id in F.posts)) F.posts[id] = t;
    F.cover = join([...F.cover, ...disk.cover]);
    // If storage is full, fewer posts: Never twice's read posts come first.
    for (const cap of [MAX_POSTS, MAX_POSTS / 4, 0]) {
      prune(cap);
      try {
        return localStorage.setItem(FEED_KEY, JSON.stringify(F));
      } catch {}
    }
  }
  function prune(cap) {
    let min = Date.now() - FORGET;
    for (const [id, t] of Object.entries(F.posts)) if (!(t * 1000 >= min)) delete F.posts[id];
    const ids = Object.keys(F.posts);
    if (ids.length > cap) {
      ids.sort((a, b) => F.posts[a] - F.posts[b]);
      for (const id of ids.slice(0, ids.length - cap)) delete F.posts[id];
      min = cap ? F.posts[ids[ids.length - cap]] * 1000 : Date.now();
    }
    F.cover = F.cover.filter((c) => c[1] > min).map(([lo, hi]) => [Math.max(lo, min), hi]);
  }
  addEventListener("storage", (e) => {
    if (e.key !== FEED_KEY) return;
    const disk = readFeed();
    for (const [id, t] of Object.entries(disk.posts)) if (!(id in F.posts)) F.posts[id] = t;
    F.cover = join([...F.cover, ...disk.cover]);
    chartDirty = true;
  });
  addEventListener("pagehide", () => feedTimer && saveFeed());

  // The period's days, oldest first, ending today: for each, the share of its
  // posts you have read (0 to 1), or null while X has served none of it here.
  function perDay() {
    const now = new Date();
    const at = (i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - i).getTime();
    const list = [];
    for (let i = days - 1; i >= 0; i--) list.push({ start: at(i), end: at(i - 1), served: 0, read: 0, value: null });
    const first = list[0].start;
    for (const id in F.posts) {
      const t = F.posts[id] * 1000;
      if (t < first) continue;
      let k = list.length - 1;
      while (k && t < list[k].start) k--;
      list[k].served++;
      if (id in S.seen) list[k].read++;
    }
    // Today counts up to X's last answer; a past day, to its midnight.
    const newest = F.cover.reduce((m, c) => Math.max(m, c[1]), 0);
    for (const d of list) {
      const stop = d.end <= now ? d.end : newest;
      if (stop <= d.start) continue;
      let got = 0;
      for (const [lo, hi] of F.cover) got += Math.max(0, Math.min(hi, stop) - Math.max(lo, d.start));
      if (got > 0) d.value = Math.min(1, got / (stop - d.start)) * (d.served ? d.read / d.served : 1);
    }
    return list;
  }
  // Rounded down: 100% only when every post of the day is read.
  const percent = (v) => (v >= 1 ? 100 : Math.floor(v * 100));

  // Drops read and old posts from one timeline response, in place.
  function filter(json, req, cursor = req.cursor) {
    const instructions = instructionsOf(json);
    if (!instructions) return null;
    if (req.op === "HomeLatestTimeline" && !req.ranked) {
      try {
        tally(json, req, cursor);
      } catch {} // the counts never get in the way of the filter
    }
    const r = { read: 0, old: 0, kept: 0, end: false, cut: 0 };
    if (S.min) {
      r.cut = tidy(json);
      // Minimalist keeps Home on Following: For you, if X ever loads it, is
      // empty and ends at once, so not one of its posts can show.
      if (req.op === "HomeTimeline") {
        for (const ins of instructions) {
          if (kind(ins) === "TimelineAddEntries" && Array.isArray(ins.entries)) ins.entries = ins.entries.filter(isCursor);
        }
        if (!instructions.some(isEnd)) instructions.push(end(instructions));
        return { ...r, end: true, forYou: true };
      }
    }
    if (!S.on) return r;
    const cutoff = Date.now() - days * DAY;
    let reachedOld = false;
    for (const ins of instructions) {
      if (kind(ins) !== "TimelineAddEntries" || !Array.isArray(ins.entries)) continue;
      ins.entries = ins.entries.filter((entry) => {
        const posts = postsOf(entry);
        if (!posts) return true;
        if (Math.max(...posts.map((p) => p.at)) < cutoff) {
          reachedOld = true;
          r.old++;
          return false;
        }
        // A conversation stays whole while any post in it is new to you.
        if (posts.every((p) => p.id in S.seen || p.at < cutoff)) {
          r.read++;
          return false;
        }
        r.kept++;
        return true;
      });
    }
    // A page with nothing left to read loses its ad and suggestions too, or
    // the ones from skipped pages would pile up on top of each other.
    if (!r.kept && (r.read || r.old)) {
      for (const ins of instructions) {
        if (kind(ins) === "TimelineAddEntries" && Array.isArray(ins.entries)) ins.entries = ins.entries.filter(isCursor);
      }
    }
    // Following runs newest first: past the period there is nothing left to
    // show, so tell X the timeline ends here (it then stops fetching older pages).
    r.end = reachedOld && req.op === "HomeLatestTimeline" && !req.ranked;
    if (r.end && !instructions.some(isEnd)) instructions.push(end(instructions));
    return r;
  }

  // ---------- topping up: a page that is all read would leave X with nothing
  // to draw (it then shows "Welcome to X!" and stops paging), so before X sees
  // the response, older pages are fetched with X's own request and merged in.
  const WANT = 10; // unread posts to aim for before X draws the page...
  const SOFT = 1500; // ...for this long (ms); after that, whatever was found
  // While nothing unread was found (X shows its spinner): the longer the period,
  // the more read posts there can be to get past.
  const budget = () => Math.min(30e3, 8000 * Math.max(1, days / DAYS)); // ms
  const maxPages = () => Math.min(90, 30 * Math.max(1, days / DAYS));
  const tops = new Set(); // cursors X uses to poll for newer posts: never topped up

  function cursorOf(json, type) {
    let value = null;
    for (const ins of instructionsOf(json) || []) {
      if (kind(ins) === "TimelineAddEntries") {
        for (const e of ins.entries || []) if (cursorType(e) === type) value = e.content.value;
      } else if (kind(ins) === "TimelineReplaceEntry" && cursorType(ins.entry) === type) {
        value = ins.entry.content.value;
      }
    }
    return value;
  }

  // Older posts from `page` go after what `into` already has, and `into`'s
  // bottom cursor moves on to `page`'s, so X's next "load more" continues there.
  function merge(into, page) {
    const list = instructionsOf(into);
    let adds = list.find((ins) => kind(ins) === "TimelineAddEntries");
    if (!adds) list.unshift((adds = instruction(list, "TimelineAddEntries", { entries: [] })));
    const known = new Set(adds.entries.map(entryId));
    const fresh = [];
    let bottom = null;
    for (const ins of instructionsOf(page)) {
      if (kind(ins) === "TimelineAddEntries") {
        for (const e of ins.entries || []) {
          const type = cursorType(e);
          if (type === "Bottom") bottom = e;
          else if (!type && !known.has(entryId(e))) known.add(entryId(e)), fresh.push(e);
        }
      } else if (kind(ins) === "TimelineReplaceEntry" && cursorType(ins.entry) === "Bottom") {
        bottom = ins.entry;
      } else if (isEnd(ins) && !list.some(isEnd)) {
        list.push(ins);
      }
    }
    const isBottom = (e) => cursorType(e) === "Bottom";
    const cursors = adds.entries.filter((e) => isCursor(e) && !isBottom(e));
    const old = adds.entries.find(isBottom);
    adds.entries = [...adds.entries.filter((e) => !isCursor(e)), ...fresh, ...cursors];
    for (const ins of list) {
      if (kind(ins) === "TimelineReplaceEntry" && isBottom(ins.entry) && bottom) ins.entry = { ...ins.entry, content: bottom.content };
    }
    if (bottom && old) {
      const moved = { ...old, content: bottom.content };
      for (const key of ["sortIndex", "sort_index"]) if (key in moved) moved[key] = bottom[key] ?? old[key];
      adds.entries.push(moved);
    } else if (bottom) adds.entries.push(bottom);
  }

  // X's request again, one page further down: same method, headers and body.
  function more(req, cursor) {
    let url = req.url;
    let body = req.body;
    try {
      if (typeof body === "string" && body) {
        const b = JSON.parse(body);
        b.variables = { ...b.variables, cursor };
        body = JSON.stringify(b);
      } else {
        const u = new URL(url, location.href);
        const v = JSON.parse(u.searchParams.get("variables") || "{}");
        v.cursor = cursor;
        u.searchParams.set("variables", JSON.stringify(v));
        url = u.href;
      }
    } catch {
      return Promise.resolve({ status: -1, json: null });
    }
    // The newer client asked with fetch: so does this, with its headers.
    if (req.via === "fetch") {
      const init = { ...req.init, method: req.method, body, signal: AbortSignal.timeout(15000) };
      if (req.method === "GET" || req.method === "HEAD") delete init.body;
      return nativeFetch(url, init)
        .then(async (res) => ({ status: res.status, json: res.status === 200 ? await res.json().catch(() => null) : null }))
        .catch(() => ({ status: 0, json: null }));
    }
    return new Promise((resolve) => {
      const x = new XMLHttpRequest();
      open.call(x, req.method, url);
      x.withCredentials = true;
      x.timeout = 15000;
      for (const [k, v] of req.headers) setHeader.call(x, k, v);
      x.onloadend = () => {
        let json = null;
        if (x.status === 200) {
          try {
            json = JSON.parse(nativeText.call(x));
          } catch {}
        }
        resolve({ status: x.status, json });
      };
      send.call(x, body);
    });
  }

  // What a response looked like before filtering, for the log.
  function shape(json) {
    const list = instructionsOf(json) || [];
    const entries = list.flatMap((i) => (Array.isArray(i.entries) ? i.entries : i.entry ? [i.entry] : []));
    // Entries by kind (entry id prefix; "?" = not read as posts), and how many
    // of the posts this tab already knows as read.
    const kinds = {};
    let known = 0;
    for (const e of entries) {
      const posts = postsOf(e);
      const k = entryId(e).split("-")[0] + (posts ? "" : "?");
      kinds[k] = (kinds[k] || 0) + 1;
      if (posts?.every((p) => p.id in S.seen)) known++;
    }
    return {
      kinds: Object.entries(kinds).map(([k, n]) => `${k}:${n}`).join(","),
      known,
      seen: Object.keys(S.seen).length,
      ins: list.map((i) => String(kind(i)).replace("Timeline", "") + (Array.isArray(i.entries) ? ":" + i.entries.length : "")).join(","),
      cur: entries.filter((e) => /cursor/i.test(entryId(e)) || isCursor(e)).map((e) => `${entryId(e).split("-").slice(0, 2).join("-")}:${cursorType(e) || Object.keys(e.content || {}).join("/")}`).join(","),
    };
  }

  // One timeline response, filtered and topped up: what X gets instead.
  async function fill(req, raw) {
    const json = JSON.parse(raw);
    req.shape ||= shape(json);
    req.held = true;
    const r = filter(json, req);
    if (!r) return { json, text: raw };
    const total = { ...r, pages: 0 };
    const t0 = Date.now();
    // Only a first load or X's "load older" is topped up, never its polls for newer posts.
    if (S.on && !r.forYou && !tops.has(req.cursor)) {
      let empty = 0;
      const wanted = () => (total.kept ? total.kept < WANT && Date.now() - t0 < SOFT : Date.now() - t0 < budget());
      while (!total.end && total.pages < maxPages() && wanted()) {
        const cursor = cursorOf(json, "Bottom");
        if (!cursor) break;
        const res = await more(req, cursor);
        const p = res.json && filter(res.json, req, cursor);
        if (!p) {
          total.fail = res.status;
          break;
        }
        total.pages++;
        total.read += p.read;
        total.old += p.old;
        total.kept += p.kept;
        total.cut += p.cut;
        total.end = total.end || p.end;
        merge(json, res.json);
        // Past the oldest post X will serve, its pages are empty but for cursors.
        empty = p.read + p.old + p.kept ? 0 : empty + 1;
        if (empty > 1) break;
        skipping = total.kept || Date.now() - t0 < SOFT ? 0 : total.read;
        paint();
      }
      skipping = 0;
      // Out of time or refused, with older posts still to look at.
      total.short = !total.kept && !total.end && empty < 2 && !!cursorOf(json, "Bottom");
    }
    const top = cursorOf(json, "Top");
    if (top) tops.add(top);
    done(req, total, Date.now() - t0);
    return { json, text: total.read || total.old || total.end || total.cut ? JSON.stringify(json) : raw };
  }

  function done(req, r, ms) {
    stats.responses++;
    stats.read += r.read;
    stats.old += r.old;
    stats.cut += r.cut || 0;
    log({ op: req.op, method: req.method, count: req.count, cursor: req.cursor ? (tops.has(req.cursor) ? "top" : "more") : "first", read: r.read, old: r.old, kept: r.kept, cut: r.cut, end: r.end, short: r.short, pages: r.pages || 0, ms, fail: r.fail, held: !!req.held, ctx: req.ctx, ranked: req.ranked, ...req.shape });
    paint();
    if (!req.cursor) {
      forYouShown = !!r.forYou;
      stoppedShort = !!r.short;
    }
    if ((S.on || r.forYou) && !req.cursor && !r.kept) watchEmpty();
  }

  // ---------- the hook on X's timeline requests
  const REQ = Symbol("subfeed.req");
  const CLEAN = Symbol("subfeed.clean");
  const OUT = Symbol("subfeed.out");
  const XHR = XMLHttpRequest.prototype;
  const open = XHR.open;
  const send = XHR.send;
  const setHeader = XHR.setRequestHeader;
  const nativeText = Object.getOwnPropertyDescriptor(XHR, "responseText").get;
  XHR.open = function (method, url) {
    const m = TIMELINE.exec(String(url));
    if (m && S.min && m[1] === "HomeLatestTimeline") url = arguments[1] = newestFirst(String(url));
    // "Popular" sort on Following isn't chronological: never end it early.
    this[REQ] = m ? { op: m[1], method: String(method).toUpperCase(), url: String(url), headers: [], ranked: /enableRanking(%22)?(%3A|":)true/.test(String(url)) } : null;
    // Any other call to X's API: Minimalist takes ads and suggestions out.
    this[CLEAN] = !m && GRAPHQL.test(String(url));
    this[OUT] = undefined;
    return open.apply(this, arguments);
  };
  // Minimalist keeps Following newest first: X's "Popular" sort is X choosing
  // for you again. A GET carries it in the URL, a POST in its body.
  function newestFirst(url) {
    try {
      const u = new URL(url, location.href);
      const v = JSON.parse(u.searchParams.get("variables") || "null");
      if (v?.enableRanking !== true) return url;
      v.enableRanking = false;
      u.searchParams.set("variables", JSON.stringify(v));
      return u.href;
    } catch {
      return url;
    }
  }
  XHR.setRequestHeader = function (name, value) {
    if (this[REQ]) this[REQ].headers.push([name, value]);
    return setHeader.apply(this, arguments);
  };
  XHR.send = function (body) {
    const req = this[REQ];
    if (req) {
      if (S.min && req.op === "HomeLatestTimeline" && typeof body === "string" && /"enableRanking":\s*true/.test(body)) {
        try {
          const b = JSON.parse(body);
          b.variables.enableRanking = false;
          body = arguments[0] = JSON.stringify(b);
        } catch {}
      }
      req.body = body;
      req.sent = Date.now();
      if (typeof body === "string" && /"enableRanking":\s*true/.test(body)) req.ranked = true;
      try {
        const v = typeof body === "string" && body ? JSON.parse(body).variables : JSON.parse(new URL(req.url, location.href).searchParams.get("variables") || "{}");
        req.cursor = v?.cursor || null;
        req.count = v?.count;
        req.ctx = v?.requestContext;
      } catch {}
      // X reads the response in onreadystatechange (its HttpClient) or onload
      // (its newer fetch stand-in), both set before send: hold those calls
      // until the page is topped up, so X draws it once, complete.
      if (S.on) for (const prop of ["onreadystatechange", "onload"]) hold(this, prop);
    }
    return send.apply(this, arguments);
  };
  const FILL = Symbol("subfeed.fill");
  const HELD = Symbol("subfeed.held");
  function hold(xhr, prop) {
    const handler = xhr[prop];
    if (typeof handler !== "function") return;
    xhr[HELD] = true;
    xhr[prop] = function (ev) {
      const ready = this.readyState === 4 && this.status === 200 && (!this.responseType || this.responseType === "text");
      if (!ready) return handler.call(this, ev);
      // If topping up fails, X gets the filtered page as it came.
      (this[FILL] ||= fill(this[REQ], nativeText.call(this))
        .then((out) => (this[OUT] = out))
        .catch(() => (this[HELD] = false))).then(() => handler.call(this, ev));
    };
  }
  // The response as X gets it. Read before the held handler is done (X's
  // network monitoring does), it is filtered but not topped up or counted.
  function rewritten(xhr, raw) {
    if (xhr[OUT] !== undefined) return xhr[OUT];
    let out;
    let r = null;
    try {
      const json = typeof raw === "string" ? JSON.parse(raw) : raw;
      xhr[REQ].shape ||= shape(json);
      r = filter(json, xhr[REQ]);
      out = { json, text: r && (r.read || r.old || r.end || r.cut) && typeof raw === "string" ? JSON.stringify(json) : raw };
    } catch {
      out = { json: raw, text: raw };
    }
    if (xhr[HELD]) return out;
    if (r) done(xhr[REQ], r, 0);
    return (xhr[OUT] = out);
  }
  // Any other timeline (a post's replies, a profile, search) without its ads
  // and suggestions. Most of X's calls have none, and are passed on as they came.
  function cleaned(xhr, raw) {
    if (xhr[OUT] !== undefined) return xhr[OUT];
    let out = { json: raw, text: raw };
    try {
      const json = typeof raw === "string" ? JSON.parse(raw) : raw;
      const cut = tidy(json);
      out = { json, text: cut && typeof raw === "string" ? JSON.stringify(json) : raw };
      if (cut) {
        stats.cut += cut;
        writeLog();
      }
    } catch {}
    return (xhr[OUT] = out);
  }
  for (const prop of ["responseText", "response"]) {
    const d = Object.getOwnPropertyDescriptor(XHR, prop);
    Object.defineProperty(XHR, prop, {
      ...d,
      get() {
        const raw = d.get.call(this);
        if (!(this[REQ] || (this[CLEAN] && S.min)) || this.readyState !== 4 || this.status !== 200) return raw;
        if (prop === "response" && this.responseType && this.responseType !== "text" && this.responseType !== "json") return raw;
        const out = this[REQ] ? rewritten(this, raw) : cleaned(this, raw);
        return prop === "response" && this.responseType === "json" ? out.json : out.text;
      },
    });
  }

  // ---------- the same, for X's newer client (x-web), which asks with fetch.
  // X waits for the answer, so the page is topped up before it draws anything.
  const nativeFetch = window.fetch;
  const jsonOf = (res) => res.ok && /json/i.test(res.headers.get("content-type") || "");
  // X's answer with another body; the rest stays as it came.
  function answer(res, text) {
    const headers = new Headers(res.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    const out = new Response(text, { status: res.status, statusText: res.statusText, headers });
    for (const key of ["url", "redirected"]) {
      try {
        Object.defineProperty(out, key, { value: res[key] });
      } catch {}
    }
    return out;
  }
  async function timeline(m, url, init) {
    const method = String(init.method || "GET").toUpperCase();
    let body = init.body;
    if (S.min && m[1] === "HomeLatestTimeline") {
      url = newestFirst(url);
      if (typeof body === "string" && /"enableRanking":\s*true/.test(body)) {
        try {
          const b = JSON.parse(body);
          b.variables.enableRanking = false;
          body = JSON.stringify(b);
        } catch {}
      }
    }
    const req = { op: m[1], via: "fetch", method, url, init: { ...init, body }, body, headers: [], sent: Date.now() };
    req.ranked = /enableRanking(%22)?(%3A|":)true/.test(url) || (typeof body === "string" && /"enableRanking":\s*true/.test(body));
    try {
      const v = typeof body === "string" && body ? JSON.parse(body).variables : JSON.parse(new URL(url, location.href).searchParams.get("variables") || "{}");
      req.cursor = v?.cursor || null;
      req.count = v?.count;
      req.ctx = v?.requestContext;
    } catch {}
    const res = await nativeFetch(url, req.init);
    if (!jsonOf(res)) return res;
    const raw = await res.clone().text();
    try {
      const out = await fill(req, raw);
      return out.text === raw ? res : answer(res, out.text);
    } catch {
      return res;
    }
  }
  async function other(url, init) {
    const res = await nativeFetch(url, init);
    if (!S.min || !jsonOf(res)) return res;
    try {
      const json = JSON.parse(await res.clone().text());
      const cut = tidy(json);
      if (!cut) return res;
      stats.cut += cut;
      writeLog();
      return answer(res, JSON.stringify(json));
    } catch {
      return res;
    }
  }
  window.fetch = function (input, init) {
    // X passes the address as text; anything else goes through untouched.
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : null;
    const m = url && TIMELINE.exec(url);
    if (m) return timeline(m, url, init || {});
    if (url && S.min && GRAPHQL.test(url)) return other(url, init);
    return nativeFetch.apply(this, arguments);
  };

  // Last few timeline responses and the card's state, for bug reports: counts
  // and entry kinds only, never what a post says or who wrote it.
  const recent = [];
  const card = { state: "" };
  function writeLog() {
    try {
      localStorage.setItem(KEY + ".log", JSON.stringify({ v: VERSION, on: S.on, min: S.min, days, stats, card, recent }));
    } catch {}
  }
  function log(row) {
    recent.push({ t: Date.now(), ...row });
    if (recent.length > 12) recent.shift();
    writeLog();
  }
  function note(state) {
    if (card.state === state) return;
    card.state = state;
    card.at = Date.now();
    writeLog();
  }

  // ---------- reading: a post counts as read after ~0.8 s mostly on screen
  const watched = new Set();
  const timers = new Map();
  // The post's own link: its time (older client), or the post itself (newer).
  const idOf = (article) => {
    const href = article.getAttribute("data-href") || article.querySelector('a[href*="/status/"] time')?.closest("a")?.getAttribute("href") || article.querySelector('a[id$="-time"][href*="/status/"]')?.getAttribute("href");
    return href?.match(STATUS)?.[1] || null;
  };
  const POSTS = 'article[data-testid="tweet"], [role="article"][data-href*="/status/"]';
  const isPost = (el) => (el.tagName === "ARTICLE" ? el.getAttribute("data-testid") === "tweet" : el.matches('[role="article"][data-href*="/status/"]'));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const el = e.target;
        const vh = e.rootBounds?.height || innerHeight;
        const visible = e.intersectionRatio >= 0.6 || e.intersectionRect.height >= vh * 0.5; // tall posts never reach 60%
        if (visible && !timers.has(el)) {
          timers.set(el, setTimeout(() => markRead(el), 800));
        } else if (!visible && timers.has(el)) {
          clearTimeout(timers.get(el));
          timers.delete(el);
        }
      }
    },
    { threshold: [0, 0.25, 0.5, 0.6, 0.8, 1] },
  );
  function unwatch(el) {
    io.unobserve(el);
    watched.delete(el);
    clearTimeout(timers.get(el));
    timers.delete(el);
  }
  function markRead(el) {
    const id = idOf(el);
    unwatch(el);
    if (!id || id in S.seen) return;
    S.seen[id] = Date.now();
    chartDirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 2000);
  }
  function scan() {
    for (const el of watched) if (!el.isConnected) unwatch(el);
    for (const a of document.querySelectorAll(POSTS)) {
      if (watched.has(a) || !isPost(a)) continue;
      const id = idOf(a);
      if (!id || id in S.seen) continue;
      watched.add(a);
      io.observe(a);
    }
  }

  // ---------- the switches, in X's right column
  const CSS = `
    :host {
      --fg: #0f1419; --muted: #536471; --line: #eff3f4; --track: #cfd9de; --hover: rgba(15, 20, 25, 0.03); --press: rgba(15, 20, 25, 0.08);
      --accent: #1d9bf0; --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
      all: initial; display: block; margin: 0 0 16px;
      font-family: TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    :host([theme="dim"]) { --fg: #f7f9f9; --muted: #8b98a5; --line: #38444d; --track: #425364; --hover: rgba(247, 249, 249, 0.03); --press: rgba(247, 249, 249, 0.1); }
    :host([theme="dark"]) { --fg: #e7e9ea; --muted: #71767b; --line: #2f3336; --track: #3e4144; --hover: rgba(231, 233, 234, 0.03); --press: rgba(231, 233, 234, 0.1); }
    .card { border: 1px solid var(--line); border-radius: 16px; overflow: hidden; }
    button { all: unset; box-sizing: border-box; cursor: pointer; transition: background-color 0.2s, opacity 0.2s; }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .row { box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 16px; }
    .row + .row { border-top: 1px solid var(--line); }
    .row[hidden] { display: none; }
    button.row:hover { background: var(--hover); }
    .text { flex: 1; min-width: 0; display: grid; gap: 2px; }
    .title { color: var(--fg); font-size: 15px; font-weight: 700; line-height: 20px; }
    .sub { color: var(--muted); font-size: 13px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .knob { flex: none; position: relative; width: 36px; height: 20px; border-radius: 10px; background: var(--track); transition: background-color 0.2s var(--ease); }
    .knob::after {
      content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); transition: transform 0.2s var(--ease);
    }
    .step { flex: none; display: flex; align-items: center; gap: 2px; margin-right: -10px; }
    .step button { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; color: var(--fg); }
    .step button:hover:not(:disabled) { background: var(--press); }
    .step button:disabled { opacity: 0.3; cursor: default; }
    .step svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; }
    .step input {
      all: unset; box-sizing: border-box; width: 30px; height: 28px; border-radius: 6px; text-align: center; cursor: text;
      color: var(--fg); font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums;
    }
    .step input:hover { background: var(--press); }
    .step input:focus { outline: 2px solid var(--accent); outline-offset: -2px; background: none; }
    .row.seen:not([hidden]) { display: grid; gap: 12px; align-items: stretch; padding-bottom: 16px; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    .readout { color: var(--muted); font-size: 13px; line-height: 16px; white-space: nowrap; }
    .readout b { color: var(--fg); font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; margin-left: 6px; }
    .rings { display: grid; grid-template-columns: repeat(7, 1fr); gap: 11px 0; justify-items: center; }
    .day { position: relative; width: 36px; height: 36px; display: grid; place-items: center; }
    .day svg { position: absolute; inset: 0; transform: rotate(-90deg); }
    .day circle { fill: none; stroke-width: 3.5; transition: stroke-dasharray 0.4s var(--ease), opacity 0.3s; }
    .rail { stroke: var(--line); }
    .arc { stroke: var(--accent); stroke-linecap: round; }
    .disc { fill: var(--accent) !important; stroke: none; opacity: 0; }
    .full .disc { opacity: 1; }
    .full .rail, .full .arc, .empty .arc { opacity: 0; }
    .name { position: relative; color: var(--muted); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; transition: color 0.2s; }
    .today .name, .day:hover .name { color: var(--fg); }
    .full .name { color: #fff !important; }
    .day::after {
      content: ""; position: absolute; left: 50%; bottom: -7px; width: 14px; height: 3px; margin-left: -7px; border-radius: 1.5px;
      background: var(--fg); opacity: 0; transform: scaleX(0.3); transition: transform 0.25s var(--ease), opacity 0.2s;
    }
    .here::after { opacity: 1; transform: none; }
    .here .name { color: var(--fg); }
    @media (prefers-reduced-motion: reduce) { .day circle, .day::after, .name { transition: none; } }
    [aria-checked="true"] .knob { background: var(--accent); }
    [aria-checked="true"] .knob::after { transform: translateX(16px); }
  `;
  let host = null;
  let ui = null;
  let painted = "";
  let broken = false;
  let ticks = 0;

  function build() {
    host = document.createElement("subfeed-switch");
    const root = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    const row = (title) => `<button class="row" role="switch" aria-checked="false"><span class="text"><span class="title">${title}</span><span class="sub"></span></span><span class="knob"></span></button>`;
    const icon = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
    const period = `<div class="row" role="group" aria-label="Period" hidden><span class="text"><span class="title">Period</span><span class="sub"></span></span>
      <span class="step"><button aria-label="One day less">${icon("M3 8h10")}</button><input inputmode="numeric" maxlength="2" autocomplete="off" aria-label="Days"><button aria-label="One day more">${icon("M3 8h10M8 3v10")}</button></span></div>`;
    const seen = `<div class="row seen" hidden><div class="head"><span class="title">Read</span><span class="readout"></span></div><div class="rings" role="img"></div></div>`;
    root.innerHTML = `<div class="card">${row("Never twice")}${period}${seen}${row("Minimalist")}</div>`;
    const [never, min] = [...root.querySelectorAll("[role=switch]")].map((button) => ({ button, sub: button.querySelector(".sub") }));
    const group = root.querySelector("[role=group]");
    const [less, more] = group.querySelectorAll("button");
    ui = { never, min, period: { row: group, sub: group.querySelector(".sub"), less, more, input: group.querySelector("input") } };
    const chartRow = root.querySelector(".seen");
    ui.seen = { row: chartRow, plot: chartRow.querySelector(".rings"), readout: chartRow.querySelector(".readout") };
    ui.seen.plot.addEventListener("pointerover", (e) => {
      const day = e.target.closest?.(".day");
      if (day) showDay(Number(day.dataset.i));
    });
    ui.seen.plot.addEventListener("pointerleave", () => showDay(-1));
    never.button.addEventListener("click", toggle);
    min.button.addEventListener("click", toggleMin);
    less.addEventListener("click", () => setDays(days - 1));
    more.addEventListener("click", () => setDays(days + 1));
    const { input } = ui.period;
    input.addEventListener("focus", () => input.select());
    input.addEventListener("input", () => {
      const digits = input.value.replace(/\D/g, "");
      if (digits !== input.value) input.value = digits;
    });
    input.addEventListener("change", () => setDays(parseInt(input.value, 10)));
    input.addEventListener("blur", showDays); // an empty field goes back to the period it had
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") input.blur();
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        setDays(days + (e.key === "ArrowUp" ? 1 : -1));
        input.value = String(days);
        input.select();
      }
    });
    // X's keyboard shortcuts are not for a field X doesn't know about.
    for (const type of ["keydown", "keypress", "keyup"]) input.addEventListener(type, (e) => e.stopPropagation());
  }

  function showDays() {
    ui.period.input.value = String(days);
  }

  // The period applies to what X loads next, so Home is reloaded once the
  // clicking stops, unless it is back to what this page was loaded with.
  const loadedDays = days;
  let daysTimer = 0;
  function setDays(n) {
    if (!Number.isFinite(n)) return;
    days = Math.min(MAX_DAYS, Math.max(1, n));
    try {
      localStorage.setItem(DAYS_KEY, String(days));
    } catch {}
    paint();
    clearTimeout(daysTimer);
    daysTimer = setTimeout(() => days !== loadedDays && S.on && location.pathname === "/home" && location.reload(), 900);
  }

  function toggle() {
    save({ on: !S.on });
    paint();
    // What's already on screen came in before the switch: reload to apply it.
    if (location.pathname === "/home") setTimeout(() => location.reload(), 220);
  }

  function toggleMin() {
    save({ min: !S.min });
    minimal();
    following();
    homeTabs();
    paint();
    record();
  }

  function subtitle() {
    if (!S.on) return "Off";
    if (broken) return "Not filtering: X changed how it loads posts";
    if (skipping) return `Skipping posts you’ve read: ${skipping}`;
    const parts = [];
    if (stats.read) parts.push(`${stats.read} read`);
    if (stats.old) parts.push(`${stats.old} older than ${inDays(days)}`);
    return parts.length ? `Hid ${parts.join(" · ")}` : `Hides read posts and anything over ${inDays(days)}`;
  }

  function theme() {
    // The newer client paints its background on the page, not the body.
    const clear = (c) => !c || c === "transparent" || c === "rgba(0, 0, 0, 0)";
    let bg = getComputedStyle(document.body).backgroundColor;
    if (clear(bg)) bg = getComputedStyle(document.documentElement).backgroundColor;
    if (bg === "rgb(21, 32, 43)") return "dim";
    const [r, g, b] = (bg.match(/\d+(\.\d+)?/g) || [255, 255, 255]).map(Number);
    return clear(bg) || r * 0.3 + g * 0.59 + b * 0.11 > 128 ? "light" : "dark";
  }

  function paint() {
    if (!ui) return;
    if (ticks % 8 === 0 || !host.hasAttribute("theme")) host.setAttribute("theme", theme());
    const next = `${S.on}|${S.min}|${days}|${subtitle()}`;
    if (next === painted) return;
    painted = next;
    ui.never.button.setAttribute("aria-checked", String(S.on));
    ui.never.sub.textContent = subtitle();
    const { row, sub, less, more, input } = ui.period;
    row.hidden = !S.on; // it is Never twice's
    ui.seen.row.hidden = !S.on;
    chartDirty = true;
    sub.textContent = `Posts from the last ${days === 1 ? "day" : inDays(days)}`;
    less.disabled = days <= 1;
    more.disabled = days >= MAX_DAYS;
    if (host.shadowRoot.activeElement !== input) showDays();
    ui.min.button.setAttribute("aria-checked", String(S.min));
    ui.min.sub.textContent = S.min ? "Hides ads, suggestions, trends, menu extras" : "Off";
  }

  // ---------- the chart: a ring per day of the period, closing as you read
  // that day's posts, and a full dot once all of them are read. Seven to a
  // row and today last, so past a week each column is a day of the week.
  let chartKey = "";
  let chartAt = 0;
  let shownDays = [];
  let hovered = -1;
  const date = (d, opts) => new Date(d.start).toLocaleDateString("en-US", opts);
  function dayName(i) {
    const back = shownDays.length - 1 - i;
    const d = shownDays[i];
    if (back === 0) return "Today";
    if (back === 1) return "Yesterday";
    return back < 7 ? date(d, { weekday: "long" }) : date(d, { weekday: "short", day: "numeric", month: "short" });
  }
  const valueText = (d) => (d.value === null ? "" : `${percent(d.value)}%`);
  function drawChart() {
    if (!ui || !S.on) return;
    chartDirty = false;
    chartAt = Date.now();
    shownDays = perDay();
    const n = shownDays.length;
    const { plot } = ui.seen;
    const key = shownDays.map((d) => d.start).join();
    if (key !== chartKey) {
      chartKey = key;
      // Up to a week, the day's initial; past that, rows of a calendar.
      const label = (d) => (n > 7 ? date(d, { day: "numeric" }) : date(d, { weekday: "narrow" }));
      plot.innerHTML =
        (n > 7 ? "<span></span>".repeat((7 - (n % 7)) % 7) : "") +
        shownDays
          .map((d, i) => `<span class="day${i === n - 1 ? " today" : ""}" data-i="${i}"><svg viewBox="0 0 36 36"><circle class="disc" cx="18" cy="18" r="17"/><circle class="rail" cx="18" cy="18" r="15.25"/><circle class="arc" cx="18" cy="18" r="15.25" pathLength="100"/></svg><span class="name">${label(d)}</span></span>`)
          .join("");
    }
    for (const el of plot.querySelectorAll(".day")) {
      const d = shownDays[Number(el.dataset.i)];
      const v = d.value === null ? 0 : percent(d.value);
      el.querySelector(".arc").setAttribute("stroke-dasharray", `${v} 100`);
      el.classList.toggle("full", v === 100);
      el.classList.toggle("empty", v === 0);
    }
    plot.setAttribute("aria-label", shownDays.map((d, i) => `${dayName(i)}: ${d.value === null ? "not loaded" : valueText(d)}`).join(", "));
    showDay(hovered);
    viewing();
  }
  // A bar under the day you are at in the feed: the day, as the rings count
  // it, of the post a third of the way down the screen, or of the nearest one
  // Following served. Between posts (a page loading) it stays where it was.
  let hereAt = 0; // that post's time (ms), 0 for none
  function viewing() {
    if (!ui || !S.on) return;
    if (location.pathname !== "/home") hereAt = 0;
    else {
      const line = innerHeight / 3;
      let near = Infinity;
      let any = false;
      let at = 0;
      for (const el of document.querySelectorAll(POSTS)) {
        const { top, bottom, height } = el.getBoundingClientRect();
        if (!height || bottom <= 0 || top >= innerHeight) continue;
        any = true;
        const gap = Math.max(top - line, line - bottom, 0);
        if (gap >= near) continue;
        const t = F.posts[idOf(el)];
        if (t) [near, at] = [gap, t * 1000];
      }
      if (any) hereAt = at;
    }
    for (const el of ui.seen.plot.querySelectorAll(".day")) {
      const d = shownDays[Number(el.dataset.i)];
      el.classList.toggle("here", hereAt >= d.start && hereAt < d.end);
    }
  }
  let viewTimer = 0;
  addEventListener("scroll", () => (viewTimer ||= setTimeout(() => ((viewTimer = 0), safely(viewing)), 100)), { passive: true, capture: true });
  // The day under the pointer, else today.
  function showDay(i) {
    hovered = i;
    const n = shownDays.length;
    if (!n) return;
    const k = i >= 0 && i < n ? i : n - 1;
    const v = valueText(shownDays[k]);
    ui.seen.readout.innerHTML = dayName(k) + (v ? `<b>${v}</b>` : "");
  }

  // Right under X's search bar, above its first sidebar block. X re-renders
  // and reorders the sidebar's children, so the spot is checked whenever the
  // column changes (and every tick).
  function spot(sc) {
    const search = sc.querySelector('form[role="search"]');
    const block = sc.querySelector('section, aside, nav[aria-label], [data-testid="super-upsell-UpsellCardRenderProperties"]');
    if (!search || !block) return null;
    let parent = block;
    while (parent && !parent.contains(search)) parent = parent.parentElement;
    if (!parent) return null;
    let bar = search;
    while (bar.parentElement !== parent) bar = bar.parentElement;
    // Skip the empty spacer X puts under its fixed search bar (and the card).
    let before = bar.nextElementSibling;
    while (before && (before === host || !before.textContent.trim())) before = before.nextElementSibling;
    return { parent, bar, before };
  }
  // Anywhere between the search bar and X's first block will do: the card
  // never moves just to be adjacent, so nothing can keep it moving.
  const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const placed = (s) => host.parentElement === s.parent && follows(s.bar, host) && (!s.before || follows(host, s.before));

  // X adds the column's blocks as they load. The switches go in as soon as
  // the column changes, before the browser paints, so nothing shifts under
  // them and Minimalist never shows a block. Cheap on the rest of the page:
  // once the column is found, only the column is watched.
  let column = null;
  let layoutTimer = 0;
  const columnObs = new MutationObserver(() => safely(placeCard));
  new MutationObserver(() => {
    if (!column?.isConnected) safely(placeCard);
    if (S.min && !(tabsDone && tabBar?.isConnected)) safely(homeTabs);
  }).observe(document, { childList: true, subtree: true });
  function safely(fn) {
    try {
      fn();
    } catch (e) {
      note(`error: ${e?.message || e}`);
    }
  }

  function placeCard() {
    if (!column?.isConnected) {
      column = document.querySelector(COLUMN);
      columnObs.disconnect();
      if (column) columnObs.observe(column, { childList: true, subtree: true });
    }
    if (!column || !document.body) return note("no sidebar");
    const s = spot(column);
    if (!s) return note("no spot");
    if (!host) build();
    if (!placed(s)) {
      s.parent.insertBefore(host, s.before);
      note("placed");
    }
    paint();
    record();
  }
  // ---------- Minimalist on Home: X's tab bar (For you, Following, +) is
  // hidden, and Following is the timeline shown. X remembers which tab was
  // last open, so Following is clicked once, as the bar comes in (before it
  // is painted, and before X has posts to draw), and X opens on it after that.
  let tabBar = null;
  let tabsDone = false;
  let tabClick = 0;
  function homeTabs() {
    tabsDone = false;
    if (!S.min || location.pathname !== "/home") return;
    // A phone's (or a narrow window's) tabs sit in X's top bar, outside the column.
    const list = document.querySelector(`[data-testid="primaryColumn"] [role="tablist"], [data-testid="TopNavBar"] [role="tablist"], [data-app-frame] main header [role="tablist"]`);
    if (!list) return;
    // For you and Following always come first; pinned lists can only follow.
    const following = list.querySelector('[role="tab"][data-pinned-timeline="following"]') || list.querySelectorAll('[role="tab"]')[1];
    if (!following) return;
    if (list.closest('[data-testid="TopNavBar"]')) {
      // There the bar can't go (X keeps its room above the posts): it keeps
      // only Following (the stylesheet, so it holds while X redraws the bar),
      // which then reads as Home's title.
      tabBar = list;
    } else if (!tabBar?.isConnected || !tabBar.contains(list)) {
      tabBar = barOf(list);
      tabBar?.setAttribute("data-subfeed-tabs", "");
    }
    if (following.getAttribute("aria-selected") === "true") return (tabsDone = !!tabBar);
    if (Date.now() - tabClick < 1000) return;
    tabClick = Date.now();
    following.click();
  }
  // The bar: the tab list's highest ancestor no taller than the list (and its
  // border). That is the whole header on a wide window, and only the tab row
  // under X's top bar on a narrow one. Never anything holding posts.
  function barOf(list) {
    const height = list.getBoundingClientRect().height;
    if (!height) return null;
    let bar = list;
    for (let up = 0; up < 12; up++) {
      const parent = bar.parentElement;
      if (!parent || parent.matches('[data-testid="primaryColumn"], main, main > div') || parent.querySelector('section, ul, [role="progressbar"], [data-testid="cellInnerDiv"]')) break;
      if (parent.getBoundingClientRect().height > height + 4) break;
      bar = parent;
    }
    return bar;
  }

  // Written only by a tab that can see them (background tabs draw neither),
  // so another X tab never clears what was seen.
  let recorded = "";
  function record() {
    layoutTimer ||= setTimeout(() => {
      layoutTimer = 0;
      const seen = { column: layout(), menu: menu(), tabs: tabs(), bar: bottomBar(), posts: document.querySelectorAll(POSTS).length };
      const next = JSON.stringify(seen);
      if ((!seen.column && !seen.menu && !seen.tabs && !seen.bar) || next === recorded) return;
      recorded = next;
      try {
        localStorage.setItem(KEY + ".layout", JSON.stringify({ t: Date.now(), path: location.pathname, min: S.min, ...seen }));
      } catch {}
    }, 1500);
  }

  // The left menu, for the log: each item, kept or not, and its height (0 = hidden).
  function menu() {
    const all = [...document.querySelectorAll(`${MENU} :is(a, button)`)];
    if (!all.length) return "";
    const items = all.map((el) => {
      const name = el.dataset.testid || el.getAttribute("aria-label") || el.getAttribute("href");
      return `${name}:${el.matches(KEEP) ? "keep" : "hide"}/${Math.round(el.getBoundingClientRect().height)}`;
    });
    const h = (sel) => Math.round(document.querySelector(sel)?.getBoundingClientRect().height ?? -1);
    return `logo/${h('header[role="banner"] h1, [data-app-frame-nav] a[aria-label="X"]')} ${items.join(" ")} post/${h('[data-testid="SideNav_NewTweet_Button"], [data-app-frame-nav] a[href="/compose/post"]')} account/${h('[data-testid="SideNav_AccountSwitcher_Button"], [data-app-frame-nav] button[aria-label="Account menu"]')}`;
  }

  // A phone's bottom bar, for the log: each link and its height (0 = hidden).
  function bottomBar() {
    return [...document.querySelectorAll('#layers nav a, [data-testid="BottomBar"] a')]
      .map((a) => `${a.getAttribute("href")}/${Math.round(a.getBoundingClientRect().height)}`)
      .join(" ");
  }

  // Home's tabs, for the log: which one is open, and the hidden bar's height.
  function tabs() {
    const list = location.pathname === "/home" && document.querySelector('[data-testid="primaryColumn"] [role="tablist"], [data-testid="TopNavBar"] [role="tablist"], [data-app-frame] main header [role="tablist"]');
    if (!list) return "";
    const all = [...list.querySelectorAll('[role="tab"]')];
    let up = 0;
    for (let el = list; tabBar && el && el !== tabBar; el = el.parentElement) up++;
    const shown = all.filter((t) => t.getBoundingClientRect().height > 0).length;
    return `tabs/${all.length} open/${all.findIndex((t) => t.getAttribute("aria-selected") === "true")} bar/${tabBar?.contains(list) ? up : -1}/${Math.round(tabBar?.getBoundingClientRect().height ?? -1)}${list.closest('[data-testid="TopNavBar"]') ? ` phone shown/${shown}` : ""}`;
  }

  // What the column holds, for the log: each block's kind and height (0 = hidden).
  function layout() {
    const parent = host?.parentElement;
    if (!parent) return "";
    return [...parent.children]
      .map((el) => {
        const landmark = 'section, aside, nav, [data-testid="super-upsell-UpsellCardRenderProperties"]';
        const mark = el.matches(landmark) ? el : el.querySelector(landmark);
        const kind = el === host ? "switches" : el.querySelector('form[role="search"]') ? "search" : mark ? `${mark.tagName.toLowerCase()}${mark.getAttribute("aria-label") ? `[${mark.getAttribute("aria-label")}]` : ""}` : el.textContent.trim() ? "text" : "empty";
        return `${kind}/${Math.round(el.getBoundingClientRect().height)}`;
      })
      .join(" ");
  }

  // Everything from the period is read: X would greet you like a brand
  // new account ("Welcome to X!"), so its empty state says what happened.
  function caughtUp() {
    if (location.pathname !== "/home" || !(forYouShown || (S.on && (stats.read || stats.old)))) return false;
    const box = document.querySelector('[data-testid="primaryColumn"] [data-testid="emptyState"]');
    if (!box) return false;
    // For you, emptied by Minimalist, for the moment before Following opens.
    const [head, body] = forYouShown
      ? ["Following only", "Home shows the people you follow, newest first."]
      : stoppedShort
        ? ["Nothing unread yet", `You’ve read the newest posts, and there are older ones from the last ${inDays(days)} left to check. Reload to try again, or choose a shorter period.`]
        : ["You’re all caught up", "You’ve read everything new from the people you follow. New posts will show up here."];
    relabel(box.querySelector('[data-testid="empty_state_header_text"]'), head);
    relabel(box.querySelector('[data-testid="empty_state_body_text"]'), body);
    const button = box.querySelector('[data-testid="empty_state_button_text"]');
    if (button && button.style.display !== "none") button.style.display = "none";
    return true;
  }
  // Right as X adds it, before it is painted, so "Welcome to X!" never shows.
  function watchEmpty() {
    const mo = new MutationObserver(() => caughtUp() && mo.disconnect());
    mo.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 5000);
  }
  // Changes the text in place (React keeps its own nodes).
  function relabel(el, text) {
    if (!el || el.textContent === text) return;
    const nodes = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) nodes.push(walk.currentNode);
    if (!nodes.length) return;
    nodes[0].nodeValue = text;
    for (const n of nodes.slice(1)) n.nodeValue = "";
  }

  function tick() {
    ticks++;
    if (document.hidden) return;
    safely(() => {
      minimal();
      scan();
      placeCard();
      homeTabs();
      caughtUp();
      record();
      if (S.on && ui && (chartDirty ? Date.now() - chartAt > 1000 : Date.now() - chartAt > 60e3)) drawChart();
      else viewing();
    });
  }
  setInterval(tick, 500);

  // If X stops loading timelines the way this expects, say so on the card.
  if (S.on && location.pathname === "/home") {
    setTimeout(() => {
      if (!stats.responses && location.pathname === "/home") {
        broken = true;
        paint();
      }
    }, 15000);
  }
})();
