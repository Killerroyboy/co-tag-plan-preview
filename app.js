"use strict";
const $ = (id) => document.getElementById(id);
const SPECIES = ["pronghorn", "deer", "elk", "bear", "moose"];
const LIST_TITLES = { "reissue-preview": "Reissue preview", "leftover": "Leftover list" };
const TZ = "America/Denver";
const SHOW_FIRST = 8;
let DATA = null;
let RULES = [];
const view = { species: "", wish: false, q: "", sort: "code", dir: 1 };
const openGroups = new Set();
const groupsTouched = { v: false };
const openRows = new Set();
const showAllGroups = new Set();
let cooldownTimer = null;
let wishAll = false;

/* ---------- static snapshot mode (GitHub Pages copy; build_static.py injects the meta tag) ---------- */
const STATIC = (document.querySelector('meta[name="cotag-mode"]') || {}).content === "static";
const STATE_PAGE = "https://cpw.state.co.us/hunting/big-game/leftover-remaining-and-reissued-licenses";
const WISH_KEY = "cotag.wishlist";
const staticState = { lists: null, notices: [] };
const SPECIES_OK = ["elk", "deer", "pronghorn", "bear", "moose"];
const HUNT_CODE_RE = /^[A-Z]{2}[0-9]{3}[A-Z][0-9][A-Z]$/;
/* Same rule as match.py: {"hunt_code"} equals the row's code; {"species","unit"} needs the species and either "any" or the unit in the row's units. */
function ruleMatches(row, rule) {
  if (rule.hunt_code !== undefined) return row.hunt_code === rule.hunt_code.toUpperCase();
  if (row.species !== rule.species.toLowerCase()) return false;
  return rule.unit === "any" || row.units.includes(rule.unit);
}
/* Same checks as validate_wishlist in site/server.py; throws an Error with a plain sentence. */
function cleanRules(rules) {
  if (!Array.isArray(rules)) throw new Error("The wish list is not a list of rules.");
  if (rules.length > 100) throw new Error("At most 100 rules.");
  return rules.map((r, i) => {
    const n = i + 1;
    if (r === null || typeof r !== "object" || Array.isArray(r)) throw new Error("Rule " + n + ": not a rule.");
    const keys = Object.keys(r).sort().join(",");
    if (keys === "hunt_code") {
      const code = typeof r.hunt_code === "string" ? r.hunt_code.trim().toUpperCase() : "";
      if (!HUNT_CODE_RE.test(code)) throw new Error("Rule " + n + ": a hunt code looks like EF009P5R (two letters, three digits, letter, digit, letter).");
      return { hunt_code: code };
    }
    if (keys === "species,unit") {
      const sp = typeof r.species === "string" ? r.species.trim().toLowerCase() : "";
      if (!SPECIES_OK.includes(sp)) throw new Error("Rule " + n + ": species must be one of " + SPECIES_OK.join(", ") + ".");
      if (typeof r.unit !== "string") throw new Error('Rule ' + n + ': unit must be "any" or a unit number.');
      let u = r.unit.trim().toLowerCase();
      if (u !== "any") {
        if (!/^[0-9]{1,3}$/.test(u)) throw new Error("Rule " + n + ': unit must be "any" or a unit number (1 to 3 digits).');
        u = u.padStart(3, "0"); /* the state writes units as 006, 086, 112 */
      }
      return { species: sp, unit: u };
    }
    throw new Error("Rule " + n + ": give either a species and unit, or a hunt code.");
  });
}
function storageGet(key) {
  try { return localStorage.getItem(key); } catch (e) { staticState.notices.push("This browser blocks saved settings (" + e.message + "), so your wish list and ticks will not be kept after you close the page."); return null; }
}
function storageSet(key, val) {
  try { localStorage.setItem(key, val); return true; } catch (e) { staticState.notices.push("Your wish list could not be saved in this browser (" + e.message + "). It will reset when you reload."); return false; }
}
async function staticJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("Could not load " + url + " (HTTP " + r.status + ").");
  return r.json();
}
async function loadStatic() {
  if (!staticState.lists) staticState.lists = await staticJson("lists.json");
  if (!staticState.rulesLoaded) {
    const saved = storageGet(WISH_KEY);
    let rules = null;
    if (saved !== null) {
      try { rules = cleanRules(JSON.parse(saved).rules); } catch (e) { staticState.notices.push("The wish list saved in this browser could not be read (" + e.message + "), so the example wish list is shown instead."); }
    }
    RULES = rules || cleanRules((await staticJson("wishlist.example.json")).rules);
    staticState.rulesLoaded = true;
  }
  DATA = JSON.parse(JSON.stringify(staticState.lists));
  DATA.wishlist_rule_count = RULES.length;
  DATA.refresh = { last_attempt_at: null, next_allowed_at: null, next_allowed_epoch: null, last_error: null };
  for (const l of DATA.lists) for (const r of l.rows) r.wishlist_match = RULES.some((rule) => ruleMatches(r, rule));
  renderAll();
  renderStaticChrome();
}
function fetchedAt() {
  const l = DATA && (leftover() || DATA.lists[0]);
  return (l && l.fetched_at) || "an unknown time";
}
function renderStaticChrome() {
  let b = $("snap-banner");
  if (!b) {
    b = el("div", { id: "snap-banner", class: "snap", role: "note" });
    document.body.insertBefore(b, document.querySelector("header.top")); /* slim bar above the header */
  }
  const msgs = [...new Set(staticState.notices)];
  b.replaceChildren(el("div", { class: "wrap" }, el("p", {}, el("b", { text: "Early preview, shared for feedback. " }),
    document.createTextNode("The lists below are a snapshot taken " + fetchedAt() + " and do not update. Always check the state's list before you buy. "),
    el("a", { href: STATE_PAGE, rel: "noopener", text: "The state's page" }), document.createTextNode(" is the source of truth.")),
    ...msgs.map((m) => el("p", { class: "snap-warn", role: "alert", text: m }))));
  const rf = document.querySelector(".refresh");
  rf.replaceChildren(el("p", { class: "muted small" }, el("b", { text: "A snapshot, not live. " }), document.createTextNode("This copy cannot contact the state. Lists fetched " + fetchedAt() + ". ")),
    el("a", { class: "link-btn", href: STATE_PAGE, rel: "noopener", text: "Open the state's own page" }));
  document.querySelector(".foot p").textContent = "Returned Tags is an early preview. This copy is a snapshot taken " + fetchedAt() + " and does not contact the state. It alerts only and never buys anything.";
  $("raw-links").parentElement.hidden = true;
  const rules = $("rules").parentElement;
  if (!$("wish-saved-note")) rules.append(el("p", { id: "wish-saved-note", class: "muted small", text: "Your wish list is saved in this browser only. It starts from an example (elk, any unit)." }));
}

/* ---------- small helpers ---------- */
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "text") e.textContent = v; else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids) if (kid != null) e.append(kid);
  return e;
}
const SVGNS = "http://www.w3.org/2000/svg";
function icon(name, cls) {
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("class", "ic" + (cls ? " " + cls : ""));
  s.setAttribute("aria-hidden", "true");
  const u = document.createElementNS(SVGNS, "use");
  u.setAttribute("href", "#i-" + name);
  s.append(u);
  return s;
}
const speciesIcon = (sp, cls) => icon(SPECIES.includes(sp) ? sp : "elk", cls);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
const nf = new Intl.NumberFormat("en-US");

async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  const r = await fetch(url, opt);
  let j = null;
  try { j = await r.json(); } catch (e) { /* not JSON */ }
  return { ok: r.ok, status: r.status, body: j };
}

/* ---------- Mountain Time and dates ---------- */
const denverFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short" });
function denverParts(ms) {
  const o = {};
  for (const p of denverFmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second, wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(o.weekday) };
}
function denverWallToEpoch(y, m, d, h, mi) {
  const target = Date.UTC(y, m - 1, d, h, mi);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const p = denverParts(guess);
    guess -= Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - target;
  }
  return guess;
}
/* next weekday (0 Sun .. 6 Sat) at hh:00 Mountain Time strictly after now */
function nextWeekdayAt(wd, hour, nowMs) {
  const p = denverParts(nowMs);
  for (let add = 0; add < 8; add++) {
    const base = new Date(Date.UTC(p.y, p.m - 1, p.d + add));
    if (base.getUTCDay() !== wd) continue;
    const t = denverWallToEpoch(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hour, 0);
    if (t > nowMs) return t;
  }
  return null;
}
function fmtWhen(ms) {
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ms)).replace(",", "").replace(/(\w{3} \w{3} \d+) /, "$1, ") + " MT";
}
function dayNum(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / 86400000); }
function todayDay() { const p = denverParts(Date.now()); return dayNum(p.y, p.m, p.d); }
function parseDay(s) { const [m, d, y] = s.split("/").map(Number); return dayNum(y, m, d); }
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayLabel(n, withYear) {
  const dt = new Date(n * 86400000);
  return MONTHS[dt.getUTCMonth()] + " " + dt.getUTCDate() + (withYear ? ", " + dt.getUTCFullYear() : "");
}
function seasonInfo(r) {
  const today = todayDay();
  const segs = r.seasons.map((s) => ({ a: parseDay(s.start), b: parseDay(s.end) })).sort((x, y) => x.a - y.a);
  const lo = segs[0].a, hi = Math.max(...segs.map((s) => s.b));
  const thisYear = denverParts(Date.now()).y;
  const yr = (n) => new Date(n * 86400000).getUTCFullYear() !== thisYear;
  let status = "ended", text = "Ended", detail = "";
  const cur = segs.find((s) => s.a <= today && today <= s.b);
  if (cur) {
    status = "open"; text = "Open now";
    const left = cur.b - today;
    detail = left === 0 ? "last day today" : "ends in " + plural(left, "day", "days");
  } else {
    const nxt = segs.find((s) => s.a > today);
    if (nxt) {
      status = "soon";
      const n = nxt.a - today;
      text = n === 1 ? "Starts tomorrow" : "Starts in " + n + " days";
    }
  }
  return { segs, lo, hi, today, status, text, detail, range: dayLabel(lo, yr(lo)) + " to " + dayLabel(hi, yr(hi)), loLbl: dayLabel(lo, yr(lo)), hiLbl: dayLabel(hi, yr(hi)) };
}
function seasonBar(r, big) {
  const i = seasonInfo(r);
  const span = Math.max(1, i.hi - i.lo);
  const track = el("div", { class: "sbar-track" });
  for (const s of i.segs) {
    const left = ((s.a - i.lo) / span) * 100;
    const w = Math.max(1.5, ((s.b - s.a) / span) * 100);
    const seg = el("i", { class: "sbar-seg" });
    seg.style.left = left + "%"; seg.style.width = Math.min(w, 100 - left) + "%";
    track.append(seg);
  }
  if (i.today >= i.lo && i.today <= i.hi) {
    const t = el("i", { class: "sbar-today", title: "Today" });
    t.style.left = ((i.today - i.lo) / span) * 100 + "%";
    track.append(t);
  }
  const top = el("div", { class: "sbar-top" }, el("span", { class: "status " + i.status, text: i.text }));
  if (i.detail) top.append(el("span", { class: "detail", text: i.detail }));
  const w = el("div", { class: "sbar", role: "img", "aria-label": "Season " + i.range + ". " + i.text + (i.detail ? ", " + i.detail : "") },
    top, track, el("div", { class: "sbar-dates" }, el("span", { text: i.loLbl }), el("span", { text: i.hiLbl })));
  return w;
}

/* ---------- decorative topographic lines in the header ---------- */
function drawTopo() {
  const svg = $("topo");
  let out = "";
  const cx = 1060, cy = 150;
  for (let k = 1; k <= 15; k++) {
    const rx = 40 + k * 46, ry = 24 + k * 19;
    let d = "";
    for (let a = 0; a <= 64; a++) {
      const t = (a / 64) * Math.PI * 2;
      const wob = 1 + 0.12 * Math.sin(t * 3 + k * 0.5) + 0.07 * Math.sin(t * 5 - k * 0.3);
      const x = cx + Math.cos(t) * rx * wob, y = cy + Math.sin(t) * ry * wob;
      d += (a ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    out += '<path d="' + d + 'Z"/>';
  }
  svg.innerHTML = out;
}

/* ---------- data helpers ---------- */
const leftover = () => (DATA && DATA.lists.find((x) => x.list === "leftover")) || null;
const preview = () => (DATA && DATA.lists.find((x) => x.list === "reissue-preview")) || null;
function speciesCounts(rows) {
  const out = {};
  for (const r of rows) {
    const o = out[r.species] || (out[r.species] = { n: 0, quota: 0, wish: 0 });
    o.n++; o.quota += r.quantity; if (r.wishlist_match) o.wish++;
  }
  return out;
}

/* ---------- hero ---------- */
function renderHero() {
  const body = $("hero-body");
  const st = $("status");
  body.replaceChildren(); st.replaceChildren();
  if (!DATA.parsed_file) {
    body.append(el("div", { class: "empty-hero" }, el("p", { class: "big", text: "No lists yet" }), el("p", { class: "muted", text: STATIC ? "This snapshot holds no lists." : "Nothing has been saved from the state yet. Press \"Check the state's lists now\" to get this week's lists." })));
    return;
  }
  const older = !!DATA.refresh.last_error;
  const l = leftover();
  if (l) {
    const marked = l.rows.filter((r) => r.wishlist_match).length;
    const nums = el("div", { class: "bignums" });
    nums.append(el("div", {}, el("div", { class: "big", text: String(l.row_count) }), el("p", { class: "big-label", text: l.row_count === 1 ? "hunt code on the leftover list" : "hunt codes on the leftover list" })));
    nums.append(el("div", {}, el("div", { class: "big" + (marked ? " hot" : ""), text: String(marked) }), el("p", { class: "big-label", text: DATA.wishlist_rule_count === 0 ? "on your wish list (no rules yet)" : (marked === 1 ? "matches your wish list" : "match your wish list") })));
    body.append(nums);
    const sc = speciesCounts(l.rows);
    const tiles = el("div", { class: "stat-tiles" });
    for (const sp of SPECIES) {
      if (!sc[sp]) continue;
      tiles.append(el("div", { class: "tile" }, icon(sp), el("div", {}, el("b", { text: String(sc[sp].n) }), el("span", { text: sp }), el("i", { text: "quota " + nf.format(sc[sp].quota) }))));
    }
    body.append(tiles);
    const total = l.rows.reduce((a, r) => a + r.quantity, 0);
    body.append(el("p", { class: "hero-foot", text: "Quota here is the Available quota column added up across the " + l.row_count + " hunt codes on the leftover list (all species: " + nf.format(total) + ")." }));
  }
  for (const x of DATA.lists) {
    const f = el("div", { class: "fact" + (older ? " older" : "") }, el("h4", { text: LIST_TITLES[x.list] || x.list }));
    if (x.list === "reissue-preview" && x.row_count === 0) {
      f.append(el("p", {}, el("b", { text: "Blank this week. " }), x.notice ? el("q", { text: x.notice }) : document.createTextNode(x.stamp_recorded ? "" : "(The state's wording was not recorded in this saved copy.)")));
    } else {
      f.append(el("p", {}, el("b", { text: plural(x.row_count, "hunt code", "hunt codes") }), document.createTextNode(" on the list")));
    }
    f.append(el("p", { class: "muted small", text: "State's run time: " + (x.run_stamp || (x.stamp_recorded ? "not printed on this list" : "not recorded in this saved copy")) }));
    f.append(el("p", { class: "muted small", text: (STATIC ? "Snapshot fetched: " : "We fetched it: ") + (x.fetched_at || "time unknown") }));
    st.append(f);
  }
  st.className = "facts";
}

function renderRefresh() {
  if (STATIC) return;
  const rf = DATA.refresh;
  const err = $("refresh-error");
  if (rf.last_error) {
    err.hidden = false;
    err.replaceChildren(el("b", { text: "The last check of the state's site failed. " }), document.createTextNode("The lists above are older data from before. What went wrong: " + rf.last_error.replace(/\.?$/, ".")));
  } else err.hidden = true;
  tickCooldown();
}
function tickCooldown() {
  clearTimeout(cooldownTimer);
  const btn = $("refresh-btn"), label = $("refresh-label"), note = $("refresh-note");
  if (btn.classList.contains("busy")) return;
  const rf = DATA && DATA.refresh;
  const left = rf && rf.next_allowed_epoch ? Math.ceil(rf.next_allowed_epoch - Date.now() / 1000) : 0;
  if (left > 0) {
    btn.disabled = true;
    const m = Math.floor(left / 60), s = left % 60;
    label.textContent = "Check again in " + m + ":" + String(s).padStart(2, "0");
    note.textContent = "Last checked " + rf.last_attempt_at + ". The state is contacted at most once every 10 minutes.";
    cooldownTimer = setTimeout(tickCooldown, 1000);
  } else {
    btn.disabled = false;
    label.textContent = "Check the state's lists now";
    note.textContent = "This page contacts the state only when you press the button. Checks are limited to one every 10 minutes.";
  }
}

/* ---------- next up ---------- */
const NEXT = [
  { k: "Reissue preview posts", wd: 2, hour: 11, note: "Tuesdays at 11:00 a.m. in season. It can be blank, as it is now." },
  { k: "Sales open", wd: 3, hour: 11, note: "Wednesdays at about 11:00 a.m." },
];
function renderNext() {
  const g = $("next-grid");
  g.replaceChildren();
  for (const n of NEXT) {
    const t = nextWeekdayAt(n.wd, n.hour, Date.now());
    const c = el("div", { class: "cd" }, el("span", { class: "k", text: n.k }), el("span", { class: "when", text: fmtWhen(t) }));
    const tm = el("div", { class: "t", "data-target": String(t) });
    c.append(tm, el("p", { class: "note", text: n.note }));
    g.append(c);
  }
  g.append(el("div", { class: "cd rule" }, el("span", { class: "k", text: "Cut-off" }), el("span", { class: "when", text: "No new codes after 1:00 p.m." }), el("p", { class: "note", text: "Mountain Time. Check the state's lists before you buy." })));
  tickCountdowns();
}
function tickCountdowns() {
  for (const t of document.querySelectorAll("[data-target]")) {
    let s = Math.max(0, Math.floor((+t.dataset.target - Date.now()) / 1000));
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    t.replaceChildren(document.createTextNode(String(d)), el("small", { text: "d" }), document.createTextNode(String(h).padStart(2, "0")), el("small", { text: "h" }), document.createTextNode(String(m).padStart(2, "0")), el("small", { text: "m" }), document.createTextNode(String(s).padStart(2, "0")), el("small", { text: "s" }));
  }
}

/* ---------- row pieces ---------- */
function unitChips(units, max) {
  const w = el("div", { class: "units" });
  units.slice(0, max).forEach((u) => w.append(el("span", { class: "u", text: u })));
  if (units.length > max) w.append(el("span", { class: "u more", text: "+" + (units.length - max) }));
  return w;
}
function whatLine(r) {
  const d = r.decoded || {};
  const w = el("span", { class: "what" });
  if (d.label) w.append(el("span", { text: d.label }));
  if (d.private_land) w.append(el("span", { class: "tag land", title: "Read from the hunt code: the season code starts with P", text: "Private land" }));
  if (r.wishlist_match) w.append(el("span", { class: "tag hot", text: "On your wish list" }));
  return w;
}
function descLine(r) {
  return r.description ? el("span", { class: "desc", title: "The state's description column, as printed", text: r.description }) : document.createTextNode("");
}
function seasonLines(r) {
  const ul = el("ul");
  const thisYear = denverParts(Date.now()).y;
  for (const s of r.seasons) {
    const a = parseDay(s.start), b = parseDay(s.end);
    const y = (n) => new Date(n * 86400000).getUTCFullYear() !== thisYear;
    ul.append(el("li", { text: dayLabel(a, y(a)) + " to " + dayLabel(b, y(b)) }));
  }
  return ul;
}

/* ---------- wish cards ---------- */
function renderWishCards() {
  const box = $("wish-cards");
  box.replaceChildren();
  const l = leftover();
  if (!l) { box.append(emptyBox("search", "Nothing to match yet", "Once the state's leftover list has been saved, matches with your wish list show here.")); return; }
  const hits = l.rows.filter((r) => r.wishlist_match);
  if (DATA.wishlist_rule_count === 0) {
    box.append(emptyBox("search", "Your wish list is empty", "Add a rule (a species and unit, or an exact hunt code) and any matching hunt code on the list shows up here."));
    return;
  }
  if (!hits.length) {
    const b = emptyBox("search", "Nothing on this week's list matches your wish list", "None of the " + l.row_count + " leftover hunt codes fit your " + plural(DATA.wishlist_rule_count, "rule", "rules") + "." + (STATIC ? "" : " This page contacts the state only when you press the check button."));
    box.append(b);
    return;
  }
  const cards = el("div", { class: "cards" });
  const cap0 = matchMedia("(max-width: 720px)").matches ? 3 : 6;
  const lim = wishAll || hits.length <= cap0 ? hits.length : cap0;
  for (const r of hits.slice(0, lim)) {
    const d = r.decoded || {};
    const top = el("div", { class: "wcard-top" });
    const tags = el("div", { class: "tags" });
    if (d.private_land) tags.append(el("span", { class: "tag land", title: "Read from the hunt code: the season code starts with P", text: "Private land" }));
    tags.append(el("a", { class: "tag", href: "#list-types", title: "What the state says List A, B and C mean (full list section)", text: "List " + r.list }));
    top.append(el("div", {}, el("span", { class: "code", text: r.hunt_code }), el("p", { class: "what", text: d.label || cap(r.species) }), tags),
      el("div", { class: "quota" }, el("b", { text: nf.format(r.quantity) }), el("span", { text: "Available quota" })));
    const c = el("article", { class: "wcard" }, top,
      el("div", {}, el("span", { class: "lbl", text: "Valid units (GMU)" }), unitChips(r.units, 12)),
      el("div", {}, el("span", { class: "lbl", text: "Season" }), seasonBar(r)));
    if (r.description) c.append(el("div", {}, el("span", { class: "lbl", text: "State's description" }), el("p", { class: "desc", text: r.description })));
    cards.append(c);
  }
  box.append(cards);
  if (lim < hits.length) {
    const more = el("button", { type: "button", class: "more-btn", text: "Show all " + hits.length + " wish-list matches" });
    more.addEventListener("click", () => { wishAll = true; renderWishCards(); });
    box.append(more);
  }
  box.append(el("p", { class: "muted small", style: "margin-top:12px", text: "Sex and method are read from the hunt code. Restriction text is copied from the state's list, which is the authority; check it before you buy." }));
}
function emptyBox(ic, title, text) {
  return el("div", { class: "emptybox" }, icon(ic), el("div", {}, el("b", { text: title }), el("p", { class: "muted", text })));
}

/* ---------- full list ---------- */
function filteredRows(l) {
  const q = view.q.trim().toLowerCase();
  let rows = l.rows.filter((r) =>
    (!view.species || r.species === view.species) &&
    (!view.wish || r.wishlist_match) &&
    (!q || r.hunt_code.toLowerCase().includes(q) || r.units.some((u) => u === q || u === q.padStart(3, "0"))));
  const cmp = view.sort === "quota" ? (a, b) => a.quantity - b.quantity || a.hunt_code.localeCompare(b.hunt_code) : (a, b) => a.hunt_code.localeCompare(b.hunt_code);
  rows.sort((a, b) => cmp(a, b) * view.dir);
  return rows;
}
function renderChips() {
  const box = $("chips");
  const hadFocus = box.contains(document.activeElement);
  const at = hadFocus ? [...box.children].indexOf(document.activeElement) : -1;
  box.replaceChildren();
  const l = leftover();
  if (!l || !l.row_count) return;
  const sc = speciesCounts(l.rows);
  const mk = (label, n, pressed, onclick, cls, ic) => {
    const b = el("button", { type: "button", class: "chip" + (cls ? " " + cls : ""), "aria-pressed": pressed ? "true" : "false" });
    if (ic) b.append(icon(ic));
    b.append(document.createTextNode(label + " "), el("span", { class: "n", text: String(n) }));
    b.addEventListener("click", onclick);
    return b;
  };
  box.append(mk("All", l.row_count, !view.species && !view.wish, () => { view.species = ""; view.wish = false; renderList(); }));
  for (const sp of SPECIES) if (sc[sp]) box.append(mk(cap(sp), sc[sp].n, view.species === sp, () => { view.species = view.species === sp ? "" : sp; renderList(); }, "", sp));
  const marked = l.rows.filter((r) => r.wishlist_match).length;
  box.append(mk("On my wish list", marked, view.wish, () => { view.wish = !view.wish; renderList(); }, "wish"));
  if (at >= 0 && box.children[at]) box.children[at].focus(); /* keep the keyboard place after a re-draw */
}
function renderList() {
  renderChips();
  const box = $("leftover");
  box.replaceChildren();
  const line = $("count-line");
  const l = leftover();
  document.querySelector(".list-head").hidden = true;
  if (!l) { line.textContent = ""; box.append(el("p", { class: "nores", text: "No leftover list has been saved yet." })); return; }
  if (l.row_count === 0) { line.textContent = ""; box.append(el("p", { class: "nores", text: "The state's leftover list has no hunt codes right now." + (l.notice ? " It says: " + l.notice : "") })); return; }
  const rows = filteredRows(l);
  const marked = l.rows.filter((r) => r.wishlist_match).length;
  line.textContent = "Showing " + rows.length + " of " + l.row_count + " hunt codes. " + marked + (marked === 1 ? " matches" : " match") + " your wish list.";
  if (!rows.length) {
    let why = "No hunt codes match those filters.";
    if (view.wish && DATA.wishlist_rule_count === 0) why = "Your wish list is empty, so nothing can match. Add a rule in the wish list section.";
    else if (view.wish && marked === 0) why = "None of this week's hunt codes match your wish list.";
    box.append(el("p", { class: "nores", text: why }));
    return;
  }
  document.querySelector(".list-head").hidden = false;
  const phone = matchMedia("(max-width: 720px)").matches;
  const filtering = !!(view.q.trim() || view.species || view.wish);
  for (const sp of SPECIES) {
    const g = rows.filter((r) => r.species === sp);
    if (!g.length) continue;
    const allG = l.rows.filter((r) => r.species === sp);
    const isOpen = openGroups.has(sp) || (!groupsTouched.v && (filtering || !phone));
    const grp = el("section", { class: "group" + (isOpen ? " open" : ""), "aria-label": cap(sp) });
    const head = el("button", { type: "button", class: "ghead", "aria-expanded": isOpen ? "true" : "false" }, speciesIcon(sp, "sp"), el("span", { class: "gname", text: sp }),
      el("span", { class: "gmeta", text: plural(g.length, "hunt code", "hunt codes") + (g.length !== allG.length ? " of " + allG.length : "") + " · quota " + nf.format(g.reduce((a, r) => a + r.quantity, 0)) }), el("span", { class: "gcount", text: plural(g.length, "code", "codes") }), el("span", { class: "gsp" }));
    const gm = g.filter((r) => r.wishlist_match).length;
    if (gm) head.append(el("span", { class: "tag hot", text: gm + (phone ? "" : " on your wish list") }));
    head.append(icon("chev", "chev"));
    grp.dataset.sp = sp;
    head.addEventListener("click", () => {
      if (!groupsTouched.v) for (const og of document.querySelectorAll(".group.open")) openGroups.add(og.dataset.sp);
      groupsTouched.v = true;
      const open = !grp.classList.contains("open");
      if (open) openGroups.add(sp); else openGroups.delete(sp);
      grp.classList.toggle("open", open);
      head.setAttribute("aria-expanded", open ? "true" : "false");
    });
    const gb = el("div", { class: "gbody" });
    const limit = showAllGroups.has(sp) || g.length <= SHOW_FIRST + 2 ? g.length : SHOW_FIRST;
    g.slice(0, limit).forEach((r) => gb.append(rowEl(r)));
    if (limit < g.length) {
      const more = el("button", { type: "button", class: "showall", text: "Show all " + g.length + " " + sp + " hunt codes" });
      more.addEventListener("click", () => { showAllGroups.add(sp); renderList(); });
      gb.append(more);
    }
    grp.append(head, gb);
    box.append(grp);
  }
}
function rowEl(r) {
  const isOpen = openRows.has(r.hunt_code);
  const row = el("article", { class: "row" + (r.wishlist_match ? " wished" : "") + (isOpen ? " open" : "") });
  const head = el("button", { type: "button", class: "row-head", "aria-expanded": isOpen ? "true" : "false" },
    el("span", { class: "c-code" }, el("span", { class: "code", text: r.hunt_code }), whatLine(r), descLine(r)),
    el("span", { class: "c-units" }, unitChips(r.units, 4)),
    el("span", { class: "q" }, document.createTextNode(nf.format(r.quantity)), el("small", { text: "Available quota" })),
    el("span", { class: "c-season" }, seasonBar(r)),
    icon("chev", "chev"));
  const det = el("div", { class: "detail" });
  const si = seasonInfo(r);
  const g = el("div", { class: "dgrid" },
    el("div", {}, el("h5", { text: "All valid units (GMU)" }), unitChips(r.units, 99)),
    el("div", {}, el("h5", { text: si.segs.length > 1 ? "Season windows" : "Season" }), seasonLines(r)),
    el("div", {}, el("h5", { text: "As the state prints it" }), el("p", { text: "List " + r.list + ". Available quota " + nf.format(r.quantity) + "." }),
      el("p", { text: r.description ? "Description: " + r.description : "Description: none printed." }),
      el("p", { class: "muted small", text: "Description text is copied from the state's list; the state's list is the authority." + (r.decoded && r.decoded.private_land ? " The Private land tag is read from the hunt code." : "") })));
  det.append(g);
  head.addEventListener("click", () => {
    const open = !row.classList.contains("open");
    row.classList.toggle("open", open);
    head.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) openRows.add(r.hunt_code); else openRows.delete(r.hunt_code);
  });
  row.append(head, det);
  return row;
}

/* ---------- preview rows (only when the state posts some) ---------- */
function renderPreview() {
  const sec = $("preview-sec");
  const box = $("preview");
  box.replaceChildren();
  const l = preview();
  sec.hidden = !(l && l.row_count > 0);
  if (sec.hidden) return;
  const t = el("table", { class: "ptable", "aria-label": "Reissue preview rows" });
  const hr = el("tr");
  for (const h of ["Hunt code", "What it is", "Valid units (GMU)", "List", "Available quota", "Season dates", "Description"]) hr.append(el("th", { scope: "col", text: h }));
  t.append(el("thead", {}, hr));
  const tb = el("tbody");
  for (const r of l.rows) {
    tb.append(el("tr", {}, el("td", { class: "code", text: r.hunt_code }), el("td", { text: (r.decoded && r.decoded.label) || r.species }), el("td", { text: r.units.join(", ") }), el("td", { text: r.list }), el("td", { text: String(r.quantity) }), el("td", { text: r.seasons.map((s) => s.start + " to " + s.end).join("; ") }), el("td", { text: r.description })));
  }
  t.append(tb);
  box.append(el("div", { style: "overflow-x:auto" }, t));
}

/* ---------- source ---------- */
function renderRaw() {
  if (STATIC) return;
  const ul = $("raw-links");
  ul.replaceChildren();
  let n = 0;
  for (const l of DATA.lists) {
    if (!l.raw_url) continue;
    n++;
    const a = el("a", { href: l.raw_url, title: l.source_file }, icon("pdf"), el("span", {}, document.createTextNode((LIST_TITLES[l.list] || l.list) + " as saved"), el("small", { text: l.fetched_at || "" })));
    ul.append(el("li", {}, a));
  }
  $("raw-empty").hidden = n > 0;
}

/* ---------- wish list editor ---------- */
function ruleLabel(r) {
  if (r.hunt_code) return ["Hunt code", r.hunt_code];
  return [cap(r.species), r.unit === "any" ? "any unit" : "unit " + r.unit];
}
function renderRules() {
  const ul = $("rules");
  const at = ul.contains(document.activeElement) ? [...ul.querySelectorAll("button")].indexOf(document.activeElement) : -1;
  ul.replaceChildren();
  $("rules-empty").hidden = RULES.length > 0;
  RULES.forEach((r, i) => {
    const [a, b] = ruleLabel(r);
    const b2 = el("button", { type: "button", "aria-label": "Remove " + a + " " + b });
    b2.append(icon("x"));
    b2.addEventListener("click", () => saveRules(RULES.filter((_, j) => j !== i)));
    ul.append(el("li", {}, r.species ? speciesIcon(r.species, "sp") : icon("pdf", "sp"), el("span", { class: "t" }, document.createTextNode(a + " "), el("em", { text: b })), b2));
  });
  if (at >= 0) { /* a rule was removed from the keyboard: land on the next remove button, else the add form */
    const bs = ul.querySelectorAll("button");
    (bs[Math.min(at, bs.length - 1)] || $("a-unit")).focus();
  }
}
function buildSpeciesPick() {
  const box = $("species-pick");
  SPECIES.forEach((sp, i) => {
    const inp = el("input", { type: "radio", name: "sp", value: sp, checked: i === 2 });
    box.append(el("label", {}, inp, el("span", {}, icon(sp), document.createTextNode(sp))));
  });
}
async function saveRules(rules) {
  const err = $("add-error");
  if (STATIC) {
    try { rules = cleanRules(rules); } catch (e) { err.hidden = false; err.textContent = e.message; return false; }
    err.hidden = true;
    RULES = rules;
    storageSet(WISH_KEY, JSON.stringify({ rules }));
    await load();
    return true;
  }
  const r = await api("PUT", "/api/wishlist", { rules });
  if (!r.ok) {
    err.hidden = false;
    err.textContent = (r.body && r.body.error) || "Could not save the wish list.";
    return false;
  }
  err.hidden = true;
  await load();
  return true;
}

/* ---------- load and wire ---------- */
function renderAll() {
  renderHero(); renderRefresh(); renderNext(); renderWishCards(); renderList(); renderPreview(); renderRaw(); renderRules();
}
async function load() {
  if (STATIC) {
    try { await loadStatic(); } catch (e) { $("hero-body").textContent = "Could not load the saved lists: " + e.message; throw e; }
    return;
  }
  const r = await api("GET", "/api/lists");
  if (!r.ok) { $("hero-body").textContent = "Could not load the lists from this page's server."; return; }
  DATA = r.body;
  const w = await api("GET", "/api/wishlist");
  if (w.ok) RULES = w.body.rules;
  renderAll();
}
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, 5000);
}
if (!STATIC) $("refresh-btn").addEventListener("click", async () => {
  const btn = $("refresh-btn");
  btn.disabled = true; btn.classList.add("busy");
  $("refresh-label").textContent = "Checking the state's site...";
  const r = await api("POST", "/api/refresh");
  btn.classList.remove("busy");
  await load();
  if (r.ok && r.body && r.body.counts) toast("Checked just now: " + Object.entries(r.body.counts).map(([k, v]) => (LIST_TITLES[k] || k) + " " + plural(v, "hunt code", "hunt codes")).join(", "));
  else if (r.status === 429) toast("Checked a few minutes ago. Please wait for the countdown.");
});
$("f-search").addEventListener("input", (e) => { view.q = e.target.value; DATA && renderList(); });
for (const b of document.querySelectorAll("[data-sort]")) b.addEventListener("click", () => {
  view.sort = b.dataset.sort;
  for (const o of document.querySelectorAll("[data-sort]")) o.setAttribute("aria-pressed", o === b ? "true" : "false");
  syncDir(); DATA && renderList();
});
function syncDir() {
  const d = $("sort-dir");
  const q = view.sort === "quota";
  d.textContent = view.dir === 1 ? (q ? "Low to high" : "A to Z") : (q ? "High to low" : "Z to A");
  d.setAttribute("aria-label", "Sort direction: " + d.textContent + ". Press to reverse.");
}
$("sort-dir").addEventListener("click", () => { view.dir *= -1; syncDir(); DATA && renderList(); });
$("expand-all").addEventListener("click", () => { groupsTouched.v = true; SPECIES.forEach((s) => openGroups.add(s)); renderList(); });
$("collapse-all").addEventListener("click", () => { groupsTouched.v = true; openGroups.clear(); renderList(); });
for (const r of document.querySelectorAll("input[name=kind]")) {
  r.addEventListener("change", () => {
    const code = document.querySelector("input[name=kind]:checked").value === "code";
    $("kind-unit").hidden = code; $("kind-code").hidden = !code;
  });
}
$("add-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = document.querySelector("input[name=kind]:checked").value === "code";
  const sp = document.querySelector("input[name=sp]:checked");
  const rule = code ? { hunt_code: $("a-code").value.trim().toUpperCase() } : { species: sp ? sp.value : "elk", unit: $("a-unit").value.trim().toLowerCase() || "any" };
  if (await saveRules(RULES.concat([rule]))) { $("a-code").value = ""; $("a-unit").value = "any"; }
});

/* checklist */
const checks = [...document.querySelectorAll("#checks input")];
function syncChecks() {
  const n = checks.filter((c) => c.checked).length;
  $("check-count").textContent = n === checks.length ? "All " + n + " ready" : n + " of " + checks.length + " ready";
  const bar = $("check-bar");
  bar.setAttribute("aria-valuenow", String(n));
  bar.firstElementChild.style.width = (n / checks.length) * 100 + "%";
  bar.classList.toggle("done", n === checks.length);
}
for (const c of checks) {
  const key = "cotag.check." + c.dataset.k;
  try { c.checked = localStorage.getItem(key) === "1"; } catch (e) { staticState.notices.push("This browser blocks saved settings (" + e.message + "), so your wish list and ticks will not be kept after you close the page."); }
  c.addEventListener("change", () => { try { localStorage.setItem(key, c.checked ? "1" : "0"); } catch (e) { /* ignore */ } syncChecks(); });
}
$("check-reset").addEventListener("click", () => { for (const c of checks) { c.checked = false; try { localStorage.setItem("cotag.check." + c.dataset.k, "0"); } catch (e) { /* ignore */ } } syncChecks(); });

/* theme */
function syncTheme() {
  const t = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  $("theme-use").setAttribute("href", t === "dark" ? "#i-sun" : "#i-moon");
}
$("theme").addEventListener("click", () => {
  const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("cotag.theme", next); } catch (e) { /* ignore */ }
  syncTheme();
});

drawTopo(); buildSpeciesPick(); syncChecks(); syncDir(); syncTheme();
setInterval(tickCountdowns, 1000);
load();
