// OpenApply dashboard. Vanilla ES module, no build step, no network beyond the local API.
import { createDemo } from "./demo-data.js";

// ---------------------------------------------------------------------------
// tiny template helpers

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(s);
const val = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join("") : v === false || v == null ? "" : esc(v));
function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += val(v) + strings[i + 1]; });
  return raw(out);
}
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ICON = {
  today: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3.2"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/></svg>',
  check: '<svg viewBox="0 0 20 20"><rect x="3" y="3" width="14" height="14" rx="3.5"/><path d="M6.8 10.2l2.2 2.2 4.4-4.6"/></svg>',
  spark: '<svg viewBox="0 0 20 20"><path d="M10 2.8l1.8 4.6 4.6 1.8-4.6 1.8L10 15.6l-1.8-4.6-4.6-1.8 4.6-1.8z"/><path d="M15.5 14.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>',
  send: '<svg viewBox="0 0 20 20"><path d="M17 3L8.6 11.4M17 3l-5 14-3.4-5.6L3 8z"/></svg>',
  columns: '<svg viewBox="0 0 20 20"><rect x="3" y="3.5" width="4" height="13" rx="1.2"/><rect x="8" y="3.5" width="4" height="9" rx="1.2"/><rect x="13" y="3.5" width="4" height="6" rx="1.2"/></svg>',
  search: '<svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4 4"/></svg>',
  user: '<svg viewBox="0 0 20 20"><circle cx="10" cy="7" r="3.5"/><path d="M3.5 17c.8-3.3 3.4-5 6.5-5s5.7 1.7 6.5 5"/></svg>',
  ext: '<svg viewBox="0 0 20 20"><path d="M11 4h5v5M16 4l-7 7M14 12v3.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1h3.5"/></svg>',
  x: '<svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>',
  chat: '<svg viewBox="0 0 20 20"><path d="M4.5 4h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H9.5L5.5 17v-3h-1A1.5 1.5 0 0 1 3 12.5v-7A1.5 1.5 0 0 1 4.5 4z"/></svg>',
  up: '<svg viewBox="0 0 20 20"><path d="M10 16V4.5M5 9.2l5-4.9 5 4.9"/></svg>',
  stop: '<svg viewBox="0 0 20 20"><rect x="6" y="6" width="8" height="8" rx="1.6"/></svg>',
  sync: '<svg viewBox="0 0 20 20"><path d="M16 10a6 6 0 0 1-10.3 4.2M4 10a6 6 0 0 1 10.3-4.2"/><path d="M14.5 2.5v3.3h-3.3M5.5 17.5v-3.3h3.3"/></svg>',
  bookmark: '<svg viewBox="0 0 20 20"><path d="M6 3h8a1 1 0 0 1 1 1v13l-5-3.2L5 17V4a1 1 0 0 1 1-1z"/></svg>',
  warn: '<svg viewBox="0 0 20 20"><path d="M10 3.2l7.5 13H2.5z"/><path d="M10 8.2v3.6M10 14.2v.1"/></svg>',
  ok: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5"/><path d="M6.8 10.2l2.2 2.2 4.4-4.6"/></svg>',
  tick: '<svg viewBox="0 0 12 12"><path d="M2.5 6.2l2.3 2.3 4.7-5"/></svg>',
  pen: '<svg viewBox="0 0 20 20"><path d="M12.8 3.7l3.5 3.5L7.5 16H4v-3.5z"/><path d="M11 5.5l3.5 3.5"/></svg>',
  more: '<svg viewBox="0 0 20 20"><circle cx="4.5" cy="10" r="1.3"/><circle cx="10" cy="10" r="1.3"/><circle cx="15.5" cy="10" r="1.3"/></svg>',
  target: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="3.6"/><circle cx="10" cy="10" r=".6"/></svg>',
  gear: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.8v2.1M10 15.1v2.1M2.8 10h2.1M15.1 10h2.1M4.9 4.9l1.5 1.5M13.6 13.6l1.5 1.5M4.9 15.1l1.5-1.5M13.6 6.4l1.5-1.5"/></svg>',
};
const icon = (k) => raw(ICON[k]);

// ---------------------------------------------------------------------------
// state + API

const qs = new URLSearchParams(location.search);
const S = {
  demo: false,
  demoReason: "",
  stats: null,
  followups: [],
  drafts: [],
  profileData: null,
  route: { name: "", params: {} },
  sel: 0,
  renderId: 0,
  drawer: null,
  syncing: false,
  cache: new Map(),
  ask: { status: null, config: null, threads: new Map() }, // GET /api/ask, the AI settings, and one conversation per job (kept until the page reloads)
  packSaves: new Map(), // jobId -> the pack save chain still queued or in flight
  packFailed: new Map(), // jobId -> { error, answers, coverLetter }: edits whose save failed after their drawer closed
  mf: { q: "", remote: false, days: "", applied: false },
  sf: { q: "", location: "", remote: false, anywhere: false, eu: false, days: "", min: "", sort: "best", interns: false, offset: 0 }, // remote/anywhere: the place toggle; eu: EU/EEA only; min: lowest match score shown // q: the last keywords, restored with the location on return
  pipeFilter: null,
  pf: { q: "", kind: "", sort: "", stale: "show" }, // Pipeline list controls: text filter, In progress kind, sort, may-be-closed postings
  reviewItems: [],
  reviewSel: 0,
  outFilter: "all",
  outOne: localStorage.getItem("openapply.outreach.oneAtATime") === "1", // Ready to send shows one card at a time
  outIdx: 0, // which Ready to send card shows in one-at-a-time mode
  nudgeOne: localStorage.getItem("openapply.outreach.nudgesOneAtATime") === "1", // Nudges shows one card at a time
  nudgeIdx: 0, // which nudge card shows in one-at-a-time mode (due now first, then coming up)
  blocked: new Map(), // jobId -> { kind, priors }: a draft or fill the server refused as a repeat application
  historyOpen: false,
  askCard: null, // the card whose Ask panel is open: "strategy:<company>" or "outreach:<id>"
  browser: null, // { up, port }: whether the fill browser (where filled forms are held) answers
  todos: [], // /api/todos: answers only the user can write, one entry per question across saved and drafted packs
  captchaPending: 0, // /api/captchas: how many challenges wait on the user
};
let demo = null;

function startDemo(reason) {
  S.demo = true;
  S.demoReason = reason;
  demo = createDemo();
}

async function api(method, path, body) {
  if (S.demo) return demo.request(method, path, body);
  const opts = { method, headers: { Accept: "application/json" } };
  if (method !== "GET") opts.headers["X-OpenApply"] = "1";
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const e = new Error((data && typeof data === "object" && (data.error || data.message)) || `${res.status} ${res.statusText}`);
    e.status = res.status;
    e.data = data;
    throw e;
  }
  return data;
}
const get = (p) => api("GET", p);
const post = (p, b = {}) => api("POST", p, b);
const jobPath = (id, rest = "") => `/api/jobs/${enc(id)}${rest}`;

async function jobDetail(id, fresh = false) {
  if (!fresh && S.cache.has(id)) return S.cache.get(id);
  const d = await get(jobPath(id));
  S.cache.set(id, d);
  return d;
}

async function refreshGlobals() {
  const [stats, fu, prof, out, br, td, cap] = await Promise.allSettled([get("/api/stats"), get("/api/followups"), get("/api/profile"), get("/api/outreach"), get("/api/browser"), get("/api/todos"), get("/api/captchas?status=pending")]);
  if (stats.status === "fulfilled" && stats.value) S.stats = stats.value;
  S.browser = br.status === "fulfilled" ? br.value : null;
  if (td.status === "fulfilled" && Array.isArray(td.value)) S.todos = td.value;
  S.captchaPending = cap.status === "fulfilled" ? (cap.value?.pending || 0) : 0;
  S.followups = fu.status === "fulfilled" && Array.isArray(fu.value) ? fu.value : [];
  S.drafts = out.status === "fulfilled" && Array.isArray(out.value) ? out.value.filter((o) => o.status === "draft") : [];
  if (prof.status === "fulfilled" && prof.value) S.profileData = prof.value;
  renderChrome();
}

// ---------------------------------------------------------------------------
// formatting

function ago(t) {
  if (!t) return "unknown";
  const s = (Date.now() - Date.parse(t)) / 1000;
  if (Number.isNaN(s)) return "";
  if (s < 60) return "just now";
  const m = s / 60; if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60; if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24; if (d < 30) return `${Math.floor(d)}d ago`;
  const mo = d / 30; if (mo < 12) return `${Math.floor(mo)}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
}
const short = (t) => (t ? ago(t).replace(" ago", "") : "");
const daysSince = (t) => (t ? (Date.now() - Date.parse(t)) / 864e5 : Infinity);
/** A quiet note for a posting that may be gone. The server's rule decides (src/age.ts postingAge, sent as job.age). */
const staleNote = (j) => (j?.age?.note ? html`<span class="posting-age muted">${j.age.note}</span>` : "");
const fmtN = (n) => (typeof n === "number" ? n.toLocaleString("en-US") : n ?? "0");
const plural = (n, one, many = one + "s") => `${fmtN(n)} ${n === 1 ? one : many}`;
function money(n, cur = "USD") {
  if (n == null) return "";
  const sym = { USD: "$", EUR: "€", GBP: "£", CAD: "C$", AUD: "A$" }[cur || "USD"];
  const v = n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
  return sym ? sym + v : `${v} ${cur}`;
}
function salary(j) {
  if (!j || (!j.salaryMin && !j.salaryMax)) return null;
  if (j.salaryMin && j.salaryMax && j.salaryMin !== j.salaryMax) return `${money(j.salaryMin, j.salaryCurrency)}–${money(j.salaryMax, j.salaryCurrency)}`;
  return money(j.salaryMin || j.salaryMax, j.salaryCurrency);
}
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const basename = (p) => String(p || "").split(/[\\/]/).pop();
const human = (k) => String(k).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.]/g, " ").toLowerCase();
const score100 = (s) => Math.max(0, Math.min(100, Math.round(typeof s === "number" ? (s <= 1 ? s * 100 : s) : 0)));
/** The name the user goes by, for addressing them; firstName is the legal name forms use. */
const firstName = () => S.profileData?.profile?.preferredName || S.profileData?.profile?.firstName || "";

const STATUSES = ["saved", "drafted", "filled", "approved", "submitted", "needs_human", "interview", "offer", "rejected", "withdrawn", "ghosted"];
const STATUS_LABEL = { saved: "Saved", drafted: "Drafted", filled: "Needs your yes", approved: "Approved", submitted: "Submitted", needs_human: "Needs you in browser", interview: "Interview", offer: "Offer", rejected: "Rejected", withdrawn: "Withdrawn", ghosted: "No response" };
const STAGE_LABEL = { ...STATUS_LABEL, filled: "Filled", needs_human: "Needs you", ghosted: "Ghosted" };
const OUT_STATUSES = ["sent", "accepted", "replied", "meeting", "no_reply", "closed"];
/**
 * Each /api/followups row has a kind: "follow_up" (sent, no reply for a week), "send_or_close" (a draft left unsent;
 * it also shows under Ready to send) or "propose_close" (its application was rejected or withdrawn).
 * A server from before kinds sends follow-ups only.
 */
const dueKind = (f) => f.kind || "follow_up";
const dueOf = (kind) => S.followups.filter((f) => dueKind(f) === kind);
/** Unsent drafts whose role is still open (not the ones whose role closed): ready to send, or with `held` the ones parked with HOLD in the notes (server's onHold). */
const liveDrafts = (held = false) => { const dead = new Set(dueOf("propose_close").map((f) => f.id)); return S.drafts.filter((o) => !dead.has(o.id) && !o.onHold === !held); };
/** Application states before it goes in (server: outreach.ts PRE_SUBMIT): a draft about it waits for the submit. */
const PRE_SUBMIT = ["saved", "drafted", "filled", "approved", "needs_human"];
const OUT_LABEL = { draft: "Ready to send", sent: "Sent", accepted: "Accepted", replied: "Replied", meeting: "Meeting", no_reply: "No reply", closed: "Closed" };
const status = (s, labels = STATUS_LABEL) => html`<span class="status" data-s="${s}"><span class="dot"></span>${labels[s] || human(s)}</span>`;

// Applied before: earlier applications at the same company, from OpenApply or imported history (server: prior.ts).
// The server sorts same-role priors (similarTitle, the ones that block draft and fill) first, then newest.
/** "08-28" this year, "2025-08-28" before. Dates are read as written, never shifted by time zone. */
function pday(t) {
  const d = t.slice(0, 10);
  return d.slice(0, 4) === String(new Date().getFullYear()) ? d.slice(5) : d;
}
const priorLine = (p) => `${p.company} · ${p.title} · ${p.appliedAt.slice(0, 10)} · ${STAGE_LABEL[p.status] || human(p.status)}${p.imported ? " (imported)" : ""}`;
function priorChip(priors) {
  if (!priors?.length) return "";
  const dup = priors[0].similarTitle;
  return html`<span class="chip prior ${dup ? "dup" : ""}" title="${priors.map(priorLine).join("\n")}"><span class="dot" aria-hidden="true"></span>${dup ? "Already applied" : "Applied before"} · ${pday(priors[0].appliedAt)}${priors.length > 1 ? ` +${priors.length - 1}` : ""}<span class="sr">: ${priors.map(priorLine).join("; ")}</span></span>`;
}

function splitWarnings(ws) {
  const facts = [], voice = [];
  for (const w of Array.isArray(ws) ? ws : []) {
    const s = String(w);
    if (/^voice:/i.test(s)) voice.push(s.replace(/^voice:\s*/i, ""));
    else facts.push(s);
  }
  return { facts, voice };
}

function shotUrl(p) {
  if (!p || typeof p !== "string") return null;
  if (/^(data:|https?:|blob:)/.test(p) || p.startsWith("/files/")) return p;
  return `/files/screenshots/${enc(basename(p))}`;
}
/**
 * Latest form screenshot for a job detail. The server picks it from the fill events and sends it only when the file
 * exists, so a fill whose screenshot is gone shows "No screenshot" instead of a broken image (a 404 on every load).
 */
function findShot(d) {
  const direct = d?.application?.screenshot || d?.pack?.screenshot || d?.screenshot || d?.fill?.screenshot;
  return direct ? shotUrl(direct) : null;
}
const packFile = (jobId, p) => (p ? `/files/packs/${enc(jobId)}/${enc(basename(p))}` : null);

/** A contact's saved LinkedIn profile URL, or "" when none is saved. Never a search: a guessed link reads as a broken one. */
const linkedinUrl = (o) => { const c = String(o?.contact || "").trim(); if (/^https?:\/\/([\w-]+\.)*linkedin\.com\//i.test(c)) return c; if (/^(www\.)?linkedin\.com\//i.test(c)) return `https://${c}`; return ""; };
/** A LinkedIn people search for the name alone: company words in the keywords are what make LinkedIn answer "No results found". */
const linkedinSearchUrl = (o) => { const q = String(o?.person || "").trim(); return q ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}` : ""; };
/** Text as HTML with its LinkedIn URLs (with or without https://) made into links; everything else is escaped. */
const linkedinLinks = (text) => { const t = String(text ?? ""), re = /\b(?:https?:\/\/)?(?:[\w-]+\.)*linkedin\.com\/[^\s<>"']*/gi; let out = "", at = 0, m; while ((m = re.exec(t))) { const u = m[0].replace(/[.,;:!?)\]]+$/, ""); out += `${esc(t.slice(at, m.index))}<a href="${esc(/^https?:/i.test(u) ? u : `https://${u}`)}" target="_blank" rel="noopener">${esc(u)}</a>`; at = m.index + u.length; re.lastIndex = at; } return out + esc(t.slice(at)); };
/** A contact's name: a link to the saved LinkedIn profile, or the plain name with a "No profile saved" note, a name-only search and a way to save the URL. `bare` leaves the note off where the card says it itself. */
function personLink(o, bare) {
  const url = linkedinUrl(o);
  if (url) return html`<a class="person-link" href="${url}" target="_blank" rel="noopener" title="Open ${o.person}'s LinkedIn profile">${o.person}</a>`;
  return bare ? o.person : html`${o.person} ${noProfile(o)}`;
}
/** The "No profile saved" note: a name-only LinkedIn search and a button to paste the profile URL. */
function noProfile(o) {
  const find = linkedinSearchUrl(o);
  return html`<span class="no-profile muted">${o.contact ? "" : "No profile saved · "}${find && html`<a href="${find}" target="_blank" rel="noopener" title="Search LinkedIn for the name ${o.person}">Search LinkedIn</a>`}${o.id != null && html` · <button type="button" class="linkish" data-action="contact-edit" data-id="${o.id}" data-person="${o.person}" data-contact="${o.contact || ""}">Add profile URL</button>`}</span>`;
}
/** A channel name written one way everywhere ("linkedin" is "LinkedIn", "twitter" is "X"); same rule as channelLabel in src/track.ts. */
function channelLabel(channel) {
  const c = String(channel || "").trim().replace(/\blinkedin\b/gi, "LinkedIn");
  return /^(x|twitter)$/i.test(c) ? "X" : c.replace(/^./, (ch) => ch.toUpperCase());
}

function describeEvent(e) {
  if (e.text && e.kind !== "status") return e.text;
  const d = e.detail;
  switch (e.kind) {
    case "status": return `Moved to ${STATUS_LABEL[d] || human(d || "")}`;
    case "fill": {
      try { const o = typeof d === "object" ? d : JSON.parse(d); return `Form filled: ${plural(o.filled ?? 0, "field")}${o.skipped ? `, ${o.skipped} skipped` : ""}`; } catch { return d ? `Form filled. ${d}` : "Form filled"; }
    }
    case "pack": return d || "Application pack saved";
    case "note": return `Note: ${d || ""}`;
    case "captcha": return d || "CAPTCHA detected. Finish it in the open browser.";
    default: return d ? `${human(e.kind)}: ${typeof d === "string" ? d : JSON.stringify(d)}` : human(e.kind);
  }
}

// ---------------------------------------------------------------------------
// chrome

// class "in-more": on a phone these sit behind the More tab, so the five tabs left keep whole labels
const NAV = [
  ["today", "Today", "t", "today"],
  ["scoreboard", "Scoreboard", "b", "target", "in-more"],
  ["review", "Review", "r", "check"],
  ["matches", "Matches", "m", "spark", "in-more"],
  ["answers", "Answers", "w", "pen"],
  ["outreach", "Outreach", "o", "send"],
  ["pipeline", "Pipeline", "p", "columns"],
  ["search", "Search", "s", "search", "in-more"],
  ["profile", "Profile", "f", "user", "in-more"],
  ["settings", "Settings", "e", "gear", "in-more"],
  ["captchas", "Captchas", "c", "warn", "in-more"],
];
const MORE = NAV.filter((n) => n[4] === "in-more");

function renderChrome() {
  const filled = S.stats?.pipeline?.filled || 0;
  // an old draft is both a draft and a send_or_close row: count each message once; drafts on HOLD wait, so they don't count
  const held = new Set(liveDrafts(true).map((o) => o.id));
  const due = new Set([...S.drafts, ...S.followups].map((o) => o.id).filter((id) => !held.has(id))).size;
  const count = (name) => {
    if (name === "review" && filled > 0) return html`<span class="count hot" aria-label="${filled} waiting">${filled}</span>`;
    if (name === "outreach" && due > 0) return html`<span class="count" aria-label="${due} outreach to handle">${due}</span>`;
    if (name === "answers" && todoCount() > 0) return html`<span class="count" aria-label="${todoCount()} answers to write">${todoCount()}</span>`;
    if (name === "captchas" && S.captchaPending > 0) return html`<span class="count hot" aria-label="${S.captchaPending} challenges to clear">${S.captchaPending}</span>`;
    return "";
  };
  $("#nav").innerHTML = String(html`${NAV.map(([name, label, key, ic, cls, shortLabel]) => html`
    <a href="#/${name}" class="${cls || ""}" ${S.route.name === name ? raw('aria-current="page"') : ""} title="${label} (g then ${key})">
      ${icon(ic)}<span class="lbl">${shortLabel ? html`<span class="lbl-l">${label}</span><span class="lbl-s" aria-hidden="true">${shortLabel}</span>` : label}</span>${count(name)}
    </a>`)}
    <button type="button" class="more-tab" aria-expanded="false" aria-controls="moreSheet" ${MORE.some((n) => n[0] === S.route.name) ? raw('aria-current="page"') : ""}>${icon("more")}<span class="lbl">More</span></button>
    <div class="more-sheet" id="moreSheet" hidden>${MORE.map(([name, label, key, ic]) => html`
      <a href="#/${name}" ${S.route.name === name ? raw('aria-current="page"') : ""}>${icon(ic)}<span>${label}</span></a>`)}</div>`);
  const lastSync = S.stats?.jobs?.lastSync;
  const br = S.browser;
  $("#topMeta").innerHTML = String(html`
    ${S.demo && html`<span class="pill-demo" title="Fixture data. Nothing here is real and nothing is sent."><span class="dot"></span>Demo data</span>`}
    ${br && html`<span class="fb-chip ${br.up ? "up" : ""}" role="status" title="${br.up ? `The fill browser is open (DevTools port ${br.port}). Forms filled from this dashboard stay open in it until you approve.` : `The fill browser is closed (nothing answers on port ${br.port}), so no filled form is held open. Fill form opens it again.`}"><span class="dot" aria-hidden="true"></span><span class="fb-txt">Fill browser ${br.up ? "open" : "closed"}</span><span class="sr">${br.up ? "" : ": no filled form is held open"}</span></span>`}
    <button type="button" class="btn ghost sm pal-btn" data-action="palette" title="Find a person, company, application or answer anywhere in OpenApply (${PAL_KEY})">${icon("search")}<span class="pal-btn-txt">Find anything</span><kbd>${PAL_KEY}</kbd></button>
    <button class="btn ghost sm" data-action="sync" ${S.syncing ? "disabled" : ""} title="Refresh the job index from every board">
      ${S.syncing ? raw('<span class="spin"></span>') : icon("sync")}
      <span class="sync-txt">${S.syncing ? "Syncing boards" : lastSync ? `Synced ${ago(lastSync)}` : "Never synced"}</span>
    </button>`);
  $("#sideFoot").innerHTML = String(html`
    <button class="linkish" data-action="shortcuts">Keyboard shortcuts <kbd>?</kbd></button>
    <span>${S.demo ? "Demo mode. No server needed." : "Local only. Data stays on this machine."}</span>`);
  const open = S.stats?.jobs?.open;
  if (open) $("#q").placeholder = matchMedia("(max-width: 520px)").matches ? "Search roles" : `Search ${fmtN(open)} open roles`;
  $("#banner").innerHTML = S.demo && S.demoReason === "offline"
    ? String(html`<div class="banner"><b>Showing demo data.</b><span>The OpenApply server is not answering at this address. Start it with <code>openapply ui</code>; this page switches to your data as soon as it answers.</span></div>`)
    : "";
}

// the phone nav's More sheet: opens over the tab bar, closes on a pick, Escape or a click elsewhere
function setMore(open, focusBtn) {
  const btn = $("#nav .more-tab"), sheet = $("#moreSheet");
  if (!btn || !sheet) return;
  btn.setAttribute("aria-expanded", String(open));
  sheet.hidden = !open;
  if (open) $("a", sheet)?.focus(); else if (focusBtn) btn.focus();
}
$("#nav").addEventListener("click", (e) => {
  if (e.target.closest(".more-tab")) setMore($("#moreSheet").hidden);
  else if (e.target.closest(".more-sheet a")) setMore(false);
});
document.addEventListener("click", (e) => { if (!e.target.closest("#nav")) setMore(false); });
$("#nav").addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#moreSheet")?.hidden) { e.stopPropagation(); setMore(false, true); } });

// ---------------------------------------------------------------------------
// router

const view = $("#view");
const VIEWS = { today: viewToday, scoreboard: viewScoreboard, review: viewReview, answers: viewAnswers, matches: viewMatches, outreach: viewOutreach, pipeline: viewPipeline, search: viewSearch, profile: viewProfile, settings: viewSettings, captchas: viewCaptchas };

function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [name, query] = h.split("?");
  return { name: VIEWS[name] ? name : "today", params: Object.fromEntries(new URLSearchParams(query || "")) };
}
function go(name, params) {
  const q = params ? "?" + new URLSearchParams(params).toString() : "";
  const target = `#/${name}${q}`;
  if (location.hash === target) route(); else location.hash = target;
}
async function route() {
  if (S.profileDirty && S.route.name === "profile" && parseHash().name !== "profile") {
    const r = await confirmModal({ title: "Leave without saving?", body: html`<p>Your profile edits have not been saved.</p>`, ok: "Discard changes", cancel: "Keep editing" });
    if (!r.ok) { history.replaceState(null, "", "#/profile"); return; }
    S.profileDirty = false;
  }
  const r = parseHash();
  const changed = r.name !== S.route.name;
  S.route = r;
  if (changed) { S.sel = 0; window.scrollTo(0, 0); }
  renderChrome();
  await VIEWS[r.name]();
  if (changed) { view.classList.remove("enter"); void view.offsetWidth; view.classList.add("enter"); }
}
function paint(id, markup) {
  if (id !== S.renderId) return false;
  view.innerHTML = String(markup);
  applySel(false);
  return true;
}
const skeleton = (n = 4) => html`<div class="head"><div><div class="skel" style="width:120px;height:12px"></div><div class="skel" style="width:300px;height:36px;margin-top:12px"></div></div></div>
  <div class="stack">${Array.from({ length: n }, () => html`<div class="skel" style="height:64px"></div>`)}</div>`;
function errorState(e) {
  return html`<div class="empty"><h3>Could not load this view</h3><p>${e?.message || String(e)}</p><div style="margin-top:16px"><button class="btn" data-action="reload">Try again</button></div></div>`;
}
function askAgent(prompt) {
  return html`<div class="ask"><span class="lbl">Ask your agent</span><q>${prompt}</q><button class="btn sm ghost" data-action="copy" data-text="${prompt}">Copy</button></div>`;
}

// ---------------------------------------------------------------------------
// shared pieces

function scoreRing(s) {
  const v = score100(s);
  const C = 2 * Math.PI * 19;
  return html`<div class="score" title="Match score ${v} of 100" aria-label="Match score ${v}">
    <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true"><circle class="trk" cx="22" cy="22" r="19"/><circle class="val" cx="22" cy="22" r="19" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - v / 100)).toFixed(1)}"/></svg>
    <b>${v}</b></div>`;
}
const locLine = (j) => html`${j.location || "Location not listed"}${j.remote ? html` <span class="badge-remote">Remote</span>` : ""}`;

/** Truth-guard lines by kind, for the Review sheet: every line kept, under a plain heading. */
const FACT_KINDS = [["Numbers", /^New number /], ["Dates", /^Date "/], ["Employers and titles", /^(Employer|Title) "/]];
function factGroups(facts) {
  const kind = (w) => FACT_KINDS.find(([, re]) => re.test(w))?.[0] || "Other checks";
  return [...FACT_KINDS.map(([k]) => k), "Other checks"].map((k) => [k, facts.filter((w) => kind(w) === k)]).filter(([, g]) => g.length);
}
const warnItems = (ws) => ws.map((w) => html`<div class="warn-item" role="note">${icon("warn")}<div>${w}</div></div>`);
function checksBlock(pack, grouped = false) {
  const { facts, voice } = splitWarnings(pack?.warnings);
  return html`
    ${facts.length ? html`<div class="warnings">${grouped ? factGroups(facts).map(([k, g]) => html`<h5 class="warn-kind">${k} <span class="chip outline">${g.length}</span></h5>${warnItems(g)}`) : warnItems(facts)}</div>`
      : html`<div class="clean">${icon("ok")}Every fact matches your master resume.</div>`}
    ${voice.length > 0 && html`<details class="voice-group">
      <summary>Sounds like AI <span class="chip outline">${voice.length}</span></summary>
      <ul>${voice.map((v) => html`<li>${v}</li>`)}</ul>
      <p class="hint">Recruiters read every answer, and stock phrasing reads as unread. Worth a quick rewrite in your own words.</p>
    </details>`}`;
}

function quotedPhrases(ws) {
  const out = [];
  for (const w of splitWarnings(ws).facts) for (const m of String(w).matchAll(/"([^"]{2,80})"/g)) out.push(m[1]);
  return out;
}
function hl(text, phrases) {
  let s = esc(text);
  for (const p of phrases) { const e = esc(p); if (e && s.includes(e)) s = s.split(e).join(`<mark>${e}</mark>`); }
  return raw(s);
}
function resumePaper(r, phrases = []) {
  if (!r) return html`<div class="empty compact"><p>No resume yet.</p>${askAgent("Import my resume from ~/Documents/resume.pdf")}</div>`;
  const c = r.contact || {};
  return html`<article class="paper" aria-label="Resume text">
    <h5>${r.name}</h5>
    ${r.headline && html`<div class="hl">${hl(r.headline, phrases)}</div>`}
    <div class="ct">${[c.email, c.phone, c.location, ...(c.links || [])].filter(Boolean).join("  ·  ")}</div>
    ${r.summary && html`<h6>Summary</h6><p>${hl(r.summary, phrases)}</p>`}
    ${(r.experience || []).length > 0 && html`<h6>Experience</h6>${r.experience.map((x) => html`<div class="job">
      <div class="job-h"><span>${hl(x.title, phrases)}, ${x.company}</span><span>${[x.start, x.end].filter(Boolean).join("–")}</span></div>
      <ul>${(x.bullets || []).map((b) => html`<li>${hl(b, phrases)}</li>`)}</ul></div>`)}`}
    ${(r.projects || []).length > 0 && html`<h6>Projects</h6>${r.projects.map((p) => html`<div class="job"><div class="job-h"><span>${p.name}</span><span>${p.link || ""}</span></div>
      ${p.description && html`<div>${p.description}</div>`}<ul>${(p.bullets || []).map((b) => html`<li>${hl(b, phrases)}</li>`)}</ul></div>`)}`}
    ${(r.education || []).length > 0 && html`<h6>Education</h6>${r.education.map((e) => html`<div class="job"><div class="job-h"><span>${[e.degree, e.school].filter(Boolean).join(", ")}</span><span>${[e.start, e.end].filter(Boolean).join("–")}</span></div></div>`)}`}
    ${(r.skills || []).length > 0 && html`<h6>Skills</h6><p>${hl(r.skills.join(", "), phrases)}</p>`}
    ${(r.extras || []).map((x) => html`<h6>${x.heading}</h6><p>${(x.items || []).join(", ")}</p>`)}
  </article>`;
}

// "TODO (you): hint" marks an answer only the user can write; fill refuses the pack while any answer is a TODO or blank.
// Older packs put a name in the brackets: any short "TODO (<who>)" counts (src/todo.ts).
const TODO_RE = /\btodo \([^)\n]{1,40}\)/i;
const TODO_LEAD = /^\s*todo \([^)\n]{1,40}\):?\s*/i;
const unfinished = (v) => TODO_RE.test(v) || !String(v ?? "").trim();
/** The pack's open questions as the server lists them (pack.todos, sent with the job and every pack save): the one count. */
const packTodoList = (pack) => pack?.todos || [];
/** An open question: fill stays locked until it is answered (or, for a why-us draft, reviewed). */
const pendingQ = (pack, q) => packTodoList(pack).includes(q);
/** Statuses where the application is sent or past it: no more edits (mirrors the server). Editing a filled form's pack voids the fill. */
const EDIT_LOCKED = new Set(["submitted", "needs_human", "interview", "offer", "rejected", "withdrawn", "ghosted"]);
/** What is left in a pack, counted: "3 answers", "the cover letter", "2 answers and the cover letter". */
function todoPhrase(todos) {
  const a = todos.filter((q) => q !== "Cover letter").length;
  const cover = todos.length > a;
  return a && cover ? `${plural(a, "answer")} and the cover letter` : a ? plural(a, "answer") : "the cover letter";
}
const PACK_FIELDS = "textarea[data-pack-q], textarea[data-pack-cover]";

let tabSeq = 0;
function packTabs(pack, jobId, opts = {}) {
  const k = `pt${++tabSeq}`;
  const edit = !!opts.edit;
  const answers = Object.entries(pack.answers || {});
  const todos = answers.filter(([q]) => pendingQ(pack, q)).length;
  const resumeSrc = !S.demo && packFile(jobId, pack.resumePdf);
  const tabs = [
    ["resume", "Resume"],
    ["cover", "Cover letter"],
    ...(opts.noAnswers ? [] : [["answers", "Answers"]]),
    ...(opts.noChecks ? [] : [["checks", "Checks"]]),
  ];
  const coverTodo = edit && !!pack.coverLetter && TODO_RE.test(pack.coverLetter);
  const sel = edit && todos && !opts.noAnswers ? "answers" : coverTodo ? "cover" : "resume";
  const panel = (id, inner) => html`<div role="tabpanel" id="${k}-${id}" data-panel="${id}" aria-labelledby="${k}-t-${id}" ${id === sel ? "" : raw("hidden")}>${inner}</div>`;
  return html`<div class="packtabs" ${edit ? raw(`data-edit data-k="${k}" data-job="${esc(jobId)}"`) : ""}>
    ${edit && html`<div data-todo-sum>${todoSummary(pack, k, opts.whyUs)}</div>`}
    <div class="tabs" role="tablist">${tabs.map(([id, label]) => html`<button role="tab" id="${k}-t-${id}" aria-controls="${k}-${id}" aria-selected="${String(id === sel)}" data-tab="${k}-${id}" data-tabname="${id}">${label}${tabCount(id, pack)}</button>`)}</div>
    ${panel("resume", html`${resumeSrc ? html`<iframe class="pdf" title="Tailored resume PDF" src="${resumeSrc}"></iframe>` : resumePaper(pack.resume, quotedPhrases(pack.warnings))}
      ${resumeSrc && html`<p class="muted" style="font-size:12px;margin-top:8px"><a href="${resumeSrc}" target="_blank" rel="noopener">Open PDF in a new tab</a></p>`}`)}
    ${panel("cover", edit ? coverEditor(pack, jobId, k, coverTodo) : coverPreview(pack, jobId))}
    ${!opts.noAnswers && panel("answers", edit ? answersEditor(pack, k, opts.whyUs, opts.suggested) : answersList(pack.answers))}
    ${!opts.noChecks && panel("checks", checksBlock(pack))}
  </div>`;
}
function tabCount(id, pack) {
  if (id === "answers") {
    const all = Object.keys(pack.answers || {});
    const todo = all.filter((q) => pendingQ(pack, q)).length;
    return todo ? html`<span class="n warn">${todo}<span class="sr"> to finish</span></span>` : all.length ? html`<span class="n">${all.length}</span>` : "";
  }
  if (id === "checks") {
    const { facts, voice } = splitWarnings(pack.warnings);
    return facts.length + voice.length ? html`<span class="n ${facts.length ? "warn" : ""}">${facts.length + voice.length}</span>` : "";
  }
  return "";
}
function coverPreview(pack, jobId, bust = "") {
  const src = !S.demo && packFile(jobId, pack.coverLetterPdf);
  if (src) return html`<iframe class="pdf" title="Cover letter PDF" src="${src}${bust}"></iframe>`;
  return pack.coverLetter ? html`<div class="paper letter">${pack.coverLetter}</div>` : html`<p class="muted">No cover letter in this pack.</p>`;
}
/** Fact warnings that name one field ("the answer to \"Why us?\"", "the cover letter"), shown right under it. */
function fieldWarns(pack, where) {
  const ws = splitWarnings(pack.warnings).facts.filter((w) => w.includes(where));
  // The review pass's problems block fill: shown first, as errors, under the answer they are about.
  const q = (pack.problems || []).find((p) => where === `the answer to "${p.question}"`)?.question
    ?? Object.keys(pack.dismissedProblems || {}).find((k) => where === `the answer to "${k}"`);
  const ps = (pack.problems || []).filter((p) => p.question === q).map((p) => p.problem);
  // A dismissed problem also quiets the plain warning that says the same thing.
  const quiet = [...ps, ...((q && pack.dismissedProblems?.[q]) || [])];
  const skip = (w) => quiet.some((p) => (p.startsWith('"') && w.startsWith(p.split(" is on")[0])) || (p.startsWith("Names ") && w.includes(` n${p.slice(1).split(":")[0]}:`)));
  const rest = ws.filter((w) => !skip(w));
  return ps.length || rest.length ? html`<ul class="field-warns">${ps.map((p) => problemItem(q, p))}${rest.map((w) => html`<li>${icon("warn")}<span>${w}</span></li>`)}</ul>` : "";
}
/** One "Fix before filling" flag, with a button to dismiss it: fill stops blocking on it and the review leaves it dismissed. */
function problemItem(q, p) {
  return html`<li class="problem">${icon("warn")}<span><b>Fix before filling:</b> ${p}</span><button type="button" class="warn-x" data-action="dismiss-problem" data-q="${q}" data-p="${p}" title="Dismiss this flag: it stops blocking Fill and stays dismissed for this answer" aria-label="Dismiss this flag">${icon("x")}</button></li>`;
}
function todoSummary(pack, k, whyUs = []) {
  const items = Object.entries(pack.answers || {}).map(([q, v], i) => [q, v, `${k}-a${i}`]).filter(([q]) => pendingQ(pack, q));
  if (pendingQ(pack, "Cover letter") && !Object.hasOwn(pack.answers || {}, "Cover letter")) items.push(["Cover letter", "", `${k}-cl`]);
  if (!items.length) return "";
  const review = items.filter(([q]) => pack.drafted?.[q] && !unfinished(pack.answers?.[q])).length;
  const draftable = (q) => whyUs.includes(q) && !pack.drafted?.[q] && unfinished(pack.answers?.[q]);
  const nd = items.filter(([q]) => draftable(q)).length;
  const who = nd === items.length ? "OpenApply can draft these for you to review." : nd ? `OpenApply can draft the why-us ${nd === 1 ? "answer" : "answers"}; ${review ? "write or approve the rest." : "write the rest."}` : review ? "Only you can write or approve these." : "Only you can write these.";
  // the count only: the Answers tab marks each one (To do, drafted, Draft), so the questions are not listed again here
  return html`<div class="todo-sum" role="note">${icon("warn")}<div><button type="button" class="linkish" data-action="jump-pack" data-target="${items[0][2]}"><b>${todoPhrase(items.map(([q, , id]) => (id.endsWith("-cl") ? "Cover letter" : q)))} to finish</b></button> before the form can be filled. ${who}</div></div>`;
}
/** Row state: "todo" (TODO or blank), "review" (a why-us draft to read), "rewrite" (a no-honest-link stub), or "". */
function qaState(pack, q) {
  if (!pendingQ(pack, q)) return "";
  const dr = pack.drafted?.[q];
  if (dr && !unfinished(pack.answers?.[q])) return dr.noLink ? "rewrite" : "review";
  return "todo";
}
/** The chip and buttons beside a question: To do (+ Draft for why-us), Drafted, review (+ Keep it, Redraft), or No honest link. */
function qaBadges(pack, q, whyUs = []) {
  const st = qaState(pack, q);
  const draft = (label) => html`<button type="button" class="btn sm ghost qa-btn" data-action="whyus" data-q="${q}">${icon("spark")} ${label}</button>`;
  // The panel draft (POST draft-answer) works on every question, whatever the pack holds: a TODO line, a suggestion, an answer.
  const has = String(pack.answers?.[q] ?? "").replace(TODO_LEAD, "").trim();
  const panel = askOn() ? html`<button type="button" class="btn sm ghost qa-btn" data-action="pack-draft" data-q="${q}" title="Draft or rewrite this answer with AI: five rounds with a panel (your voice, a hiring manager, a recruiter), with recent news on the company, checked against your avoid list and fact bank. Takes a minute or two; it saves when you leave the field.">${icon("spark")} ${has ? "Rewrite" : "Draft"}</button>` : "";
  if (st === "todo") return html`<span class="chip warn">To do</span>${panel || (whyUs.includes(q) && draft("Draft"))}`;
  if (st === "review") return html`<span class="chip accent">Drafted, review</span><button type="button" class="btn sm qa-btn" data-action="keep-draft" data-q="${q}">Keep it</button>${draft("Redraft")}`;
  if (st === "rewrite") return html`<span class="chip warn">No honest link: rewrite</span>${panel || draft("Try again")}`;
  return panel;
}
function qaNote(pack, q) {
  const dr = pack.drafted?.[q];
  if (!dr || unfinished(pack.answers?.[q])) return "";
  return html`<p class="qa-note">${dr.noLink ? "OpenApply found nothing true that ties this company to your work. Write your own reason; this stub only holds the place." : html`Drafted by OpenApply from the posting and your resume${dr.link ? html`: <span>${dr.link}</span>` : ""}. Edit it or keep it; the form stays locked until you do.`}</p>`;
}
/** suggested: question -> what the profile would fill, offered on an empty answer as a greyed placeholder with Use. */
function answersEditor(pack, k, whyUs = [], suggested = {}) {
  const entries = Object.entries(pack.answers || {});
  if (!entries.length) return html`<p class="muted">No form answers in this pack yet.</p>`;
  return html`<div class="qa-edit">${entries.map(([q, v], i) => {
    const lead = TODO_LEAD.test(v), st = qaState(pack, q), sug = suggested[q];
    return html`<div class="qa-row ${st}" data-field>
      <div class="qa-head"><label for="${k}-a${i}">${q}</label><span class="qa-badges">${qaBadges(pack, q, whyUs)}${sug && html`<button type="button" class="btn sm qa-btn" data-action="use-suggested" data-q="${q}" data-v="${sug}" title="Fill in what your profile says">Use</button>`}${askOn() && html`<button type="button" class="btn sm ghost qa-btn" data-action="ask-about" data-q="${q}" title="Ask about this question">${icon("chat")} Ask</button>`}</span><span class="save-state" aria-live="polite"></span></div>
      <textarea class="input" id="${k}-a${i}" rows="2" data-pack-q="${q}" data-lead="${lead ? v.replace(TODO_LEAD, "").trim() : ""}" placeholder="${sug || (lead ? v.replace(TODO_LEAD, "") || "Your answer" : "")}">${lead ? "" : v}</textarea>
      <div data-note>${qaNote(pack, q)}</div>
      <div data-missing></div>
      <div data-warns>${fieldWarns(pack, `the answer to "${q}"`)}</div>
    </div>`;
  })}</div>
  <p class="edit-hint">Saves when you leave a field or press <kbd>⌘</kbd> <kbd>↵</kbd>. The fact and voice checks run again on every save.</p>`;
}
function coverEditor(pack, jobId, k, editing) {
  return html`<div data-field>
    <div class="cover-bar"><div class="seg" role="group" aria-label="Cover letter view">
      <button type="button" data-action="cover-mode" data-v="preview" aria-pressed="${String(!editing)}">Preview</button>
      <button type="button" data-action="cover-mode" data-v="edit" aria-pressed="${String(editing)}">Edit text</button></div>
      <span class="save-state" aria-live="polite"></span></div>
    <div class="cover-preview" ${editing ? raw("hidden") : ""}>${coverPreview(pack, jobId)}</div>
    <div class="cover-edit" ${editing ? "" : raw("hidden")}>
      <label class="sr" for="${k}-cl">Cover letter text</label>
      <textarea class="input letter-edit" id="${k}-cl" data-pack-cover rows="12">${pack.coverLetter || ""}</textarea>
      <div data-warns>${fieldWarns(pack, "the cover letter")}</div>
      <p class="edit-hint">Saves when you leave the field or press <kbd>⌘</kbd> <kbd>↵</kbd>, then the PDF is rendered again.</p>
    </div></div>`;
}
function answersList(a) {
  const entries = Object.entries(a || {});
  if (!entries.length) return html`<p class="muted">No form answers in this pack yet.</p>`;
  return html`<dl class="qa">${entries.map(([q, v]) => html`<div><dt>${q}</dt><dd>${v}</dd></div>`)}</dl>`;
}
/** What the fill actually typed, picked or attached, by the form's own labels. */
const filledList = (filled) => filled.length ? answersList(Object.fromEntries(filled.map((f) => [f.label, f.value]))) : html`<p class="muted">Nothing was filled on the form.</p>`;
const blankLine = (n) => `${plural(n, "required field")} ${n === 1 ? "is" : "are"} blank`;
/** A warning box: a bold lead line, then the form questions it is about. */
const noteBox = (head, items) => html`<div class="todo-sum" role="note">${icon("warn")}<div>${head}<ul>${items.map((l) => html`<li>${l}</li>`)}</ul></div></div>`;
/** Required fields the fill left blank. Approve stays off until a new fill has none. */
const blankSummary = (blanks) => noteBox(html`<b>${blankLine(blanks.length)}</b> on the form. They are now To do in the pack: answer them there, then fill again.`, blanks);
/** Required fields that have an answer the filler could not enter. They do not block approval: finish them by hand. */
const failedSummary = (failed) => noteBox(html`<b>${plural(failed.length, "field")} could not be filled</b>. Fill ${failed.length === 1 ? "it" : "them"} in yourself in the open browser window before you approve.`, failed);

// Held: whether this dashboard's process still has the filled form open (server: engine.canSubmit). Only then does
// Approve press Submit here. A form filled before a restart, or by an agent in its own process, is not held: approving
// it only records the yes, and the agent that holds it (if any) submits.
const notHeld = (a) => a.held === false && (a.status === "filled" || a.status === "approved");
const approveLabel = (held) => (held === false ? "Record my yes" : "Approve, let it submit");
function heldNote(jobId, status = "filled") {
  return html`<div class="held-note" role="note">${icon("warn")}<div>
    <b>Form not open in this dashboard.</b> ${status === "approved"
      ? "It is approved, but nothing was submitted from here: the filled form is no longer open in the fill browser."
      : "Approving here won't submit it: the filled form is no longer open in the fill browser (it was closed or restarted since the fill)."}
    Re-fill to open it again, then approve. An agent that filled it in its own window can still submit it there.
    <div class="held-acts"><button type="button" class="btn sm primary" data-action="refill" data-id="${jobId}">Re-fill form</button></div></div></div>`;
}
/**
 * The submit the employer refused (Lever: "There was an error verifying your application", resume dropped), or a Lever
 * CAPTCHA after submit: nothing went in, and it passes from the user's own browser. Latest such event, while the
 * application still needs the user.
 */
function elsewhereEvent(app, events) {
  if (app?.status !== "needs_human") return null;
  const evs = [...(events || [])].sort((a, b) => String(b.at).localeCompare(String(a.at)) || (b.id || 0) - (a.id || 0));
  const last = evs.find((e) => e.kind === "verification_failed" || e.kind === "needs_human" || e.kind === "submitted");
  if (!last || last.kind === "submitted") return null;
  try { const o = typeof last.detail === "object" ? last.detail : JSON.parse(last.detail); return o?.applyUrl ? { ...o, kind: last.kind } : null; } catch { return null; }
}
function elsewhereNote(app, events) {
  const o = elsewhereEvent(app, events);
  if (!o) return "";
  return html`<div class="held-note" role="note" data-elsewhere>${icon("warn")}<div>
    <b>${o.kind === "verification_failed" ? "Not submitted: the form refused it." : "Stopped at a CAPTCHA."}</b>
    ${o.kind === "verification_failed" ? "The employer could not verify the application from the OpenApply window and dropped the resume." : "Clearing it in the OpenApply window usually fails on Lever."}
    Finish it in your normal browser, then mark it submitted once the page reads "Application submitted!".
    <div class="held-acts"><a class="btn sm primary" href="${o.applyUrl}" target="_blank" rel="noopener">Open in my browser ${icon("ext")}</a>
      ${o.resume && html`<span>Attach <code>${o.resume}</code></span><button type="button" class="btn sm ghost" data-action="copy" data-text="${o.resume}" data-msg="Resume path copied.">Copy path</button>`}</div></div></div>`;
}
/** Answers still to write, counted per pack field (one question asked by two packs counts twice). */
const todoCount = () => S.todos.reduce((n, g) => n + g.jobs.length, 0);
const todoJobs = () => new Set(S.todos.flatMap((g) => g.jobs.map((x) => x.jobId)));

// ---------------------------------------------------------------------------
// Today

async function viewToday() {
  const id = ++S.renderId;
  paint(id, skeleton(3));
  let pipe;
  try { [pipe] = await Promise.all([get("/api/pipeline"), refreshGlobals()]); } catch (e) { return paint(id, errorState(e)); }
  const setup = await get("/api/setup").catch(() => null);
  const steps = setupSteps(setup);
  const setupLeft = steps.filter((x) => !x.done && x.required).length;
  const items = pipe.items || [];
  const filled = items.filter((a) => a.status === "filled");
  // The "Get set up" card shows in place of the queue; while it does, its own profile step is the only one.
  const showSetup = !filled.length && setupLeft > 0;
  const approved = items.filter((a) => a.status === "approved");
  const needsHuman = items.filter((a) => a.status === "needs_human");
  const loose = filled.filter(notHeld);
  const looseApproved = approved.filter(notHeld);
  const drafted = items.filter((a) => !isPast(a) && a.status === "drafted");
  const blocked = todoJobs();
  const needAnswers = drafted.filter((a) => blocked.has(a.jobId)).length;
  const staleDays = Math.floor(daysSince(S.stats?.jobs?.lastSync));
  const details = await Promise.all(filled.slice(0, 6).map((a) => jobDetail(a.jobId).catch(() => null)));
  const counts = activeCounts(items);
  const js = S.stats?.jobs || {};
  const missing = S.stats?.profile?.missing || [];
  const due = dueOf("follow_up");
  const hour = new Date().getHours();
  const greet = hour < 5 ? "Working late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const dateStr = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  const lede = [];
  if (filled.length) lede.push(html`<em>${plural(filled.length, "application")}</em> ${filled.length === 1 ? "is" : "are"} filled and waiting for your yes.`);
  if (todoCount()) lede.push(html`<em>${plural(todoCount(), "answer")}</em> to write ${todoCount() === 1 ? "is" : "are"} holding up ${plural(blocked.size, "pack")}.`);
  if (due.length) lede.push(html`<em>${plural(due.length, "follow-up")}</em> ${due.length === 1 ? "is" : "are"} due.`);
  if (!lede.length) lede.push(setupLeft ? html`Get set up first: ${plural(steps.filter((x) => !x.done).length, "step")} before your agent can find and apply to roles.` : html`Nothing needs you right now. Your agent can keep looking.`);

  const queue = filled.length ? html`<div class="queue">${filled.map((a, i) => {
    const d = details[i]; const j = a.job || d?.job || {};
    const shot = d ? findShot(d) : null;
    const { facts, voice } = splitWarnings(d?.pack?.warnings);
    return html`<div class="qcard" data-row data-id="${a.jobId}" data-status="filled" data-open="review">
      <div class="thumb ${shot ? "" : "empty"}">${shot ? html`<img src="${shot}" alt="" loading="lazy">` : "No screenshot"}</div>
      <div style="min-width:0">
        <div class="co">${j.company || a.jobId}</div>
        <div class="ti">${j.title || "Untitled role"}</div>
        <div class="meta"><span>Filled ${ago(a.updatedAt)}</span>
          ${notHeld(a) && html`<span class="chip outline" title="The filled form is no longer open in the fill browser, so Approve here would not submit it.">Form not open here</span>`}
          ${facts.length > 0 ? html`<span class="chip warn">${plural(facts.length, "fact")} to check</span>` : html`<span class="chip accent">Facts check out</span>`}
          ${voice.length > 0 && html`<span class="chip">${voice.length} phrasing note${voice.length > 1 ? "s" : ""}</span>`}
        </div>
      </div>
      <div class="acts">${notHeld(a) ? html`<button type="button" class="btn primary" data-action="refill" data-id="${a.jobId}">Re-fill</button><a class="btn" href="#/review?job=${enc(a.jobId)}">Review</a>`
        : html`<a class="btn primary" href="#/review?job=${enc(a.jobId)}">Review</a>`}</div>
    </div>`;
  })}</div>` : showSetup ? setupCard(setup) : html`<div class="empty"><h3>No applications waiting</h3><p>When your agent fills a form it stops here and waits. Nothing is submitted until you approve it.</p>${askAgent("Find me remote product roles and get the top 3 ready")}</div>`;

  const lastSync = js.lastSync;
  const drafts = liveDrafts();
  const checklist = [
    ...(drafts.length ? [{ done: false, t: `Send ${plural(drafts.length, "drafted message")}`, d: drafts.slice(0, 2).map((o) => `${o.person} at ${o.company}`).join(", ") + (drafts.length > 2 ? ` and ${drafts.length - 2} more` : ""), href: "#/outreach", go: "Open" }] : []),
    { done: filled.length === 0, t: filled.length ? `Review ${plural(filled.length, "filled application")}` : "Nothing waiting for your yes", d: !filled.length ? "Your agent will queue the next ones here."
      : loose.length ? `${loose.length === filled.length ? (filled.length === 1 ? "Its form is" : "Their forms are") : `${loose.length} of ${filled.length} forms are`} no longer open here. Re-fill so Approve can submit.`
      : "Approve or reject each one. Approve presses Submit.", href: "#/review", go: filled.length ? "Review" : "", warn: loose.length > 0 },
    ...(todoCount() ? [{ done: false, t: `Write ${plural(todoCount(), "answer")}`, d: `Only you can. Fill stays locked on ${plural(blocked.size, "pack")} until they're in.`, href: "#/answers", go: "Write" }] : []),
    { done: due.length === 0, t: due.length ? `Send ${plural(due.length, "follow-up")}` : "Follow-ups are caught up", d: due.length ? due.slice(0, 2).map((f) => `${f.person} at ${f.company}`).join(", ") + (due.length > 2 ? ` and ${due.length - 2} more` : "") : "Nobody has been waiting more than a week.", href: "#/outreach", go: due.length ? "Open" : "" },
    ...(looseApproved.length ? [{ done: false, t: `${plural(looseApproved.length, "approved application")} not submitted`, d: `Nothing was submitted from here: ${looseApproved.map((a) => a.job?.company || a.jobId).join(", ")} ${looseApproved.length === 1 ? "is" : "are"} not open in the fill browser. Re-fill and approve again, or let the agent holding ${looseApproved.length === 1 ? "it" : "them"} submit.`, href: `#/pipeline?status=approved`, go: "See", warn: true }] : []),
    ...(approved.length > looseApproved.length ? [{ done: false, t: `Hand ${plural(approved.length - looseApproved.length, "approved application")} back to your agent`, d: "Approval allows submission. Your agent presses Submit on its next step.", copy: "Submit my approved applications" }] : []),
    ...(needsHuman.length ? [{ done: false, t: `Finish ${plural(needsHuman.length, "form")} in the browser`, d: `${needsHuman.length <= 3 ? `${needsHuman.map((a) => [a.job?.company || a.jobId, a.job?.title].filter(Boolean).join(", ")).join("; ")}. ` : ""}A CAPTCHA, login or a refused submit stopped the run. Open each one for what to do.`, href: "#/pipeline?status=needs_human", go: "See" }] : []),
    ...(missing.length && !showSetup ? [{ done: false, t: "Fill in your profile", d: `Missing ${missing.map(fieldLabel).join(", ")}. Forms that ask will stop for you.`, href: "#/profile", go: "Edit" }] : []),
  ];

  paint(id, html`
    <div class="head"><div>
      <div class="eyebrow">${dateStr}</div>
      <h1 class="title">${greet}${firstName() ? `, ${firstName()}` : ""}.</h1>
      <p class="lede">${lede.map((l, i) => html`${i ? " " : ""}${l}`)}</p>
    </div></div>
    <section class="card panel today-list" aria-labelledby="todo-h">
      <h3 id="todo-h">Today</h3>
      <ul class="checklist">${checklist.map((c) => html`<li class="${c.done ? "done-t" : ""}">
        <span class="box ${c.done ? "is-done" : c.warn ? "is-warn" : "is-due"}">${c.done ? icon("tick") : ""}</span>
        <div><div class="t">${c.t}</div><div class="d">${c.d}</div></div>
        ${c.go ? html`<a class="go" href="${c.href}">${c.go}</a>` : c.copy ? html`<button class="btn sm ghost" data-action="copy" data-text="${c.copy}">Copy ask</button>` : html`<span></span>`}
      </li>`)}</ul>
    </section>
    ${staleDays >= 2 && html`<div class="stale" role="note">${icon("warn")}<div><b>The job index is ${staleDays === Infinity ? "empty" : `${staleDays} days old`}.</b>
      ${staleDays === Infinity ? "Sync once to load open roles." : `Matches and search miss everything posted since ${new Date(S.stats.jobs.lastSync).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, and some listed roles have closed.`}</div>
      <button class="btn sm" data-action="sync" ${S.syncing ? "disabled" : ""}>${S.syncing ? raw('<span class="spin"></span> Syncing') : html`${icon("sync")} Sync now`}</button></div>`}
    <div class="grid-today">
      <div>
        <div class="section-head" style="margin-top:0"><h2>Needs your yes</h2><span class="aside">${filled.length ? "Nothing is sent without your approval" : ""}</span></div>
        ${queue}
        ${S.todos.length > 0 && html`<div class="section">
          <div class="section-head"><h2>Answers to write</h2><a class="aside" href="#/answers">Write them</a></div>
          <ul class="todo-list">${S.todos.slice(0, 5).map((g, i) => html`<li><a href="#/answers?q=${i}">
            <span class="q">${g.question}</span><span class="who">${g.jobs.map((x) => x.company).join(", ")}</span></a></li>`)}
            ${S.todos.length > 5 && html`<li class="more"><a href="#/answers">${plural(S.todos.length - 5, "more question")}</a></li>`}</ul>
        </div>`}
        <div class="section">
          <div class="section-head"><h2>Pipeline</h2><a class="aside" href="#/pipeline">Open pipeline</a></div>
          <div class="stat-row">
            <a class="stat" href="${needAnswers ? "#/answers" : "#/pipeline?status=drafted"}"><div class="k">Drafted</div><div class="v">${fmtN(counts.drafted || 0)}</div><div class="s">${needAnswers ? html`${fmtN(drafted.length - needAnswers)} ready, <span class="warn-t">${fmtN(needAnswers)} need answers</span>` : "packs ready"}</div></a>
            <a class="stat ${counts.filled ? "hot" : ""}" href="#/review"><div class="k">Waiting on you</div><div class="v">${fmtN(counts.filled || 0)}</div><div class="s">filled forms</div></a>
            <a class="stat" href="#/pipeline?status=submitted"><div class="k">Submitted</div><div class="v">${fmtN(counts.submitted || 0)}</div><div class="s">${fmtN(counts.approved || 0)} approved, queued</div></a>
            <a class="stat" href="#/pipeline?status=interview"><div class="k">Interviews</div><div class="v">${fmtN((counts.interview || 0) + (counts.offer || 0))}</div><div class="s">${counts.offer ? plural(counts.offer, "offer") : "keep going"}</div></a>
          </div>
        </div>
        <div class="section">
          <div class="section-head"><h2>Recently</h2></div>
          ${activityList(pipe.recent || [], items, 7)}
        </div>
      </div>
      <div class="stack">
        ${due.length > 0 && html`<div class="nudge"><span class="ic">i</span><div><b>${plural(due.length, "follow-up")} due.</b> Recruiters say a weekly nudge beats another application.
          <div class="chips"><a class="chip accent" href="#/outreach" style="text-decoration:none">See who to nudge</a></div></div></div>`}
        <section class="card panel" aria-labelledby="idx-h">
          <h3 id="idx-h">Job index <span class="muted" style="letter-spacing:0;text-transform:none;font-weight:500">${lastSync ? `synced ${ago(lastSync)}` : "never synced"}</span></h3>
          <div class="index-big">${fmtN(js.open || 0)}</div>
          <div class="index-sub">open roles at ${fmtN(js.companies || 0)} companies, from ${fmtN(js.boards || 0)} public boards</div>
          <button class="btn" data-action="sync" ${S.syncing ? "disabled" : ""}>${S.syncing ? raw('<span class="spin"></span> Syncing') : html`${icon("sync")} Sync now`}</button>
        </section>
      </div>
    </div>`);
}

/** The first-run steps, from GET /api/setup (get_started's own answer). The first three gate everything else. */
function setupSteps(setup) {
  if (!setup) return [];
  const missing = (setup.profile?.missing || []).filter((m) => m !== "resume").length + (setup.hasTargets ? 0 : 1);
  return [
    { required: true, done: !!setup.profile?.hasResume, t: "Add your résumé", d: "Every tailored résumé is checked against it.", href: "#/profile?resume=1", go: "Add" },
    { required: true, done: !missing, t: "Fill in your profile", d: missing ? `${plural(missing, "thing")} missing, like work authorization and the roles you want.` : "Done.", href: "#/profile", go: "Open profile" },
    { required: true, done: (setup.index?.open || 0) > 0, t: "Load open roles", d: setup.index?.open ? `${fmtN(setup.index.open)} open roles loaded.` : "Pulls open roles from public company job boards. Takes a few minutes.", sync: true },
    { required: false, done: !!setup.agent?.connected, t: "Connect your AI agent", d: setup.agent?.connected ? "Your agent has checked in." : "Add OpenApply to your agent in a terminal, then ask it to get started.", cmds: setup.agent?.agents || [] },
    { required: false, done: !!S.ask.status?.available, t: "Turn on AI (Ask & Draft)", d: S.ask.status?.available ? `Ready: ${S.ask.status.label}.` : "Optional. Powers the Ask panel and AI drafting. Pick Claude Code, TraeCode, or an API key.", href: "#/profile?ai=1", go: "Set up" },
  ];
}
/** One agent's connect command (or JSON snippet) with a Copy button. */
const setupCmd = (a) => html`<div class="setup-cmd"><span class="muted">${a.name}</span><code>${a.command || a.json}</code><button type="button" class="btn sm ghost" data-action="copy" data-text="${a.command || a.json}" data-msg="Command copied. Paste it in a terminal.">Copy</button></div>`;
function setupCard(setup) {
  const steps = setupSteps(setup);
  return html`<section class="card panel setup" aria-labelledby="setup-h"><h3 id="setup-h">Get set up</h3>
    <ol class="checklist">${steps.map((c) => html`<li class="${c.done ? "done-t" : ""}">
      <span class="box ${c.done ? "is-done" : "is-due"}" role="img" aria-label="${c.done ? "Done" : "To do"}">${c.done ? icon("tick") : ""}</span>
      <div><div class="t">${c.t}</div><div class="d">${c.d}</div>
        ${!c.done && (c.cmds?.length ? c.cmds.map(setupCmd) : c.cmd ? setupCmd({ name: "", command: c.cmd }) : "")}</div>
      ${c.done ? html`<span></span>` : c.sync ? html`<button class="btn sm" data-action="sync" ${S.syncing ? "disabled" : ""}>${S.syncing ? raw('<span class="spin"></span> Syncing') : html`${icon("sync")} Sync now`}</button>`
        : c.go ? html`<a class="go" href="${c.href}">${c.go}</a>` : html`<span></span>`}
    </li>`)}</ol></section>`;
}

function activityList(events, items, max = events.length) {
  if (!events.length) return html`<p class="muted">No activity yet.</p>`;
  const byJob = new Map(items.map((a) => [a.jobId, a.job]));
  // one line per company and minute: a draft run writes three events at once
  const lines = [];
  for (const e of events) {
    const co = byJob.get(e.jobId)?.company || "";
    const prev = lines[lines.length - 1];
    if (prev && prev.co === co && String(prev.at).slice(0, 16) === String(e.at).slice(0, 16)) prev.texts.push(describeEvent(e));
    else lines.push({ co, at: e.at, texts: [describeEvent(e)] });
  }
  return html`<ul class="timeline">${lines.slice(0, max).map((l) => html`<li><span><span class="who">${l.co}</span>${l.co ? " · " : ""}${l.texts.join(". ")}</span><time datetime="${l.at}">${short(l.at)}</time></li>`)}</ul>`;
}

// ---------------------------------------------------------------------------
// Review

async function viewReview() {
  const id = ++S.renderId;
  paint(id, skeleton(2));
  let pipe;
  try { pipe = await get("/api/pipeline"); } catch (e) { return paint(id, errorState(e)); }
  const items = (pipe.items || []).filter((a) => a.status === "filled");
  S.reviewItems = items;
  const want = S.route.params.job;
  if (want) { const i = items.findIndex((a) => a.jobId === want); if (i >= 0) S.reviewSel = i; }
  S.reviewSel = Math.min(Math.max(0, S.reviewSel), Math.max(0, items.length - 1));
  S.sel = S.reviewSel;
  const head = html`<div class="head"><div>
    <div class="eyebrow">Review</div>
    <h1 class="title">${items.length ? `${plural(items.length, "application")} waiting for your yes` : "You're all caught up"}</h1>
    <p class="lede">Your agent filled these forms in a real browser and stopped before Submit. Check what it wrote. <em>Nothing is sent until you approve.</em></p>
  </div></div>`;
  if (!items.length) {
    return paint(id, html`${head}<div class="empty"><h3>Nothing to approve</h3><p>Filled applications land here with a screenshot of the form, the tailored resume, every answer, and any facts the truth guard could not verify.</p>${askAgent("Fill the application for my best match and show me before submitting")}</div>`);
  }
  paint(id, html`${head}
    <div class="review">
      <div class="rail" role="listbox" aria-label="Applications waiting">
        ${items.map((a, i) => html`<button class="rail-item ${i === S.reviewSel ? "is-sel" : ""}" role="option" aria-selected="${i === S.reviewSel}" data-row data-id="${a.jobId}" data-status="filled" data-action="pick" data-i="${i}">
          <span class="co">${a.job?.company || ""}</span><span class="ti">${a.job?.title || a.jobId}</span>
          <span class="meta"><span>Filled ${ago(a.updatedAt)}</span>${notHeld(a) && html`<span class="warn-t">Not open here</span>`}</span></button>`)}
        <p class="rail-note"><kbd>j</kbd> <kbd>k</kbd> to move, <kbd>a</kbd> to approve, <kbd>x</kbd> for not this one.</p>
      </div>
      <div id="sheetSlot"></div>
    </div>`);
  await renderSheet(id);
}

async function renderSheet(id = S.renderId) {
  const slot = $("#sheetSlot");
  const a = S.reviewItems[S.reviewSel];
  if (!slot || !a) return;
  slot.innerHTML = String(html`<div class="sheet"><div class="skel" style="height:520px;border-radius:0"></div></div>`);
  let d;
  try { d = await jobDetail(a.jobId); } catch (e) { if (id === S.renderId) slot.innerHTML = String(errorState(e)); return; }
  if (id !== S.renderId || S.reviewItems[S.reviewSel] !== a) return;
  const j = d.job || a.job || {};
  const pack = d.pack;
  const shot = findShot(d);
  const app = d.application || a;
  const { facts } = splitWarnings(pack?.warnings);
  // Fills since the form was read: the real fields and blanks. Older fills store none and show the pack answers.
  const fill = d.fill;
  const blanks = fill?.blanks || [];
  const failed = fill?.failed || [];
  const why = `Blank on the form: ${blanks.join(" · ")}`;
  const held = d.held;
  slot.innerHTML = String(html`<article class="sheet" data-sheet="${a.jobId}" aria-label="${j.title} at ${j.company}">
    <header class="sheet-head">
      <div style="min-width:0">
        <div class="co">${j.company}</div>
        <h2>${j.title}</h2>
        <div class="meta"><span>${locLine(j)}</span>${salary(j) && html`<span>${salary(j)}</span>`}<span>Filled ${ago(app.updatedAt)}</span>
          ${j.applyUrl && html`<span>via ${host(j.applyUrl)}</span>`}
          ${app.confirmationCode && html`<span title="One-time confirmation code from fill">Code <span class="mono">${app.confirmationCode}</span></span>`}${priorChip(d.priorApplications)}</div>
      </div>
      <div style="display:flex;gap:8px;align-items:flex-start">
        <button class="btn sm" data-action="open-job" data-id="${a.jobId}">Details</button>
        ${j.url && html`<a class="btn sm" href="${j.url}" target="_blank" rel="noopener">Posting ${icon("ext")}</a>`}
      </div>
    </header>
    <div class="sheet-body">
      <div class="shot-col">
        ${shot ? html`<div class="shot-frame" data-action="zoom" data-src="${shot}" role="button" tabindex="0" aria-label="Enlarge form screenshot"><img src="${shot}" alt="Screenshot of the filled application form for ${j.title} at ${j.company}"></div>`
          : html`<div class="empty compact"><p>No screenshot was saved for this fill. ${held === false ? "The filled form is no longer open in the fill browser." : "The form is still open in the browser window your agent used."}</p></div>`}
        ${shot && html`<div class="shot-cap"><span>The form as your agent left it, before Submit.</span><span>Click to enlarge</span></div>`}
      </div>
      <div class="detail-col">
        ${held === false && heldNote(a.jobId)}
        ${blanks.length > 0 && blankSummary(blanks)}
        ${failed.length > 0 && failedSummary(failed)}
        <div class="block"><h4>Truth guard</h4>${pack ? checksBlock(pack, true) : html`<p class="muted">No pack found for this application.</p>`}</div>
        ${fill ? html`<div class="block"><h4>Answers on the form</h4>${filledList(fill.filled)}</div>`
          : pack && html`<div class="block"><h4>Answers on the form</h4>${answersList(pack.answers)}</div>`}
        ${pack && html`<div class="block"><h4>Attached documents</h4>${packTabs(pack, a.jobId, { noAnswers: true, noChecks: true })}</div>`}
      </div>
    </div>
    <footer class="decide">
      <p class="why"><b>Nothing has been sent.</b> ${d.warning ? html`<b class="warn-t">${d.warning}.</b>` : ""} ${blanks.length ? html`<b class="warn-t">${blankLine(blanks.length)}.</b> Approve unlocks once a new fill has none.` : held === false ? html`<b class="warn-t">The form isn't open here,</b> so approving only records your yes. Re-fill to submit from this dashboard.` : "Approving presses Submit on this exact form."} ${facts.length ? html`You have <b>${plural(facts.length, "unverified fact")}</b> above.` : ""}</p>
      <div class="btns">
        <button class="btn lg danger-ghost" data-action="reject" data-id="${a.jobId}">Not this one <kbd>x</kbd></button>
        ${blanks.length ? html`<button class="btn lg" data-action="approve" data-id="${a.jobId}" aria-disabled="true" aria-describedby="approveWhy" title="${why}">${approveLabel(held)} <kbd>a</kbd></button><span class="sr" id="approveWhy">${why}</span>`
          : held === false ? html`<button class="btn lg" data-action="approve" data-id="${a.jobId}">${approveLabel(held)} <kbd>a</kbd></button><button class="btn lg primary refill" data-action="refill" data-id="${a.jobId}">Re-fill form</button>`
          : html`<button class="btn lg primary" data-action="approve" data-id="${a.jobId}">${approveLabel(held)} <kbd>a</kbd></button>`}
      </div>
    </footer>
  </article>`);
}

// ---------------------------------------------------------------------------
// approve / reject

async function approveJob(jobId) {
  const d = await jobDetail(jobId).catch(() => null);
  const j = d?.job || {};
  const blanks = d?.fill?.blanks || [];
  if (blanks.length) {
    return confirmModal({
      title: "Required fields are blank",
      body: html`<p>The form for <b>${j.title || "this role"}</b> at <b>${j.company || "this company"}</b> can't be approved yet. ${blankLine(blanks.length)}:</p>
        <ul>${blanks.map((l) => html`<li>${l}</li>`)}</ul><p style="margin-top:10px">Answer these in the pack, then fill again.</p>`,
      ok: "Got it",
      cancel: "",
    });
  }
  const { facts } = splitWarnings(d?.pack?.warnings);
  const held = d?.held;
  const r = await confirmModal({
    title: "Approve this application?",
    body: html`${held === false
      ? html`<p>The form for <b>${j.title || "this role"}</b> at <b>${j.company || "this company"}</b> is <b>not open in this dashboard</b>, so nothing is submitted from here. Approving records your yes for this exact fill; only an agent that holds the form in its own window can then submit it.</p>
        <p style="margin-top:10px">To submit from here, cancel and use Re-fill form.</p>`
      : html`<p>OpenApply presses Submit on <b>${j.title || "this role"}</b> at <b>${j.company || "this company"}</b> exactly as filled. Nothing else is sent.</p>`}
      ${facts.length > 0 && html`<ul>${facts.map((f) => html`<li>${f}</li>`)}</ul><p style="margin-top:10px">These facts are not in your master resume. Approve only if they are true.</p>`}`,
    ok: approveLabel(held),
  });
  if (!r.ok) return;
  let res;
  try {
    // Send the code of the fill on screen: the server refuses if the agent filled again since.
    res = await post(jobPath(jobId, "/approve"), { code: d?.application?.confirmationCode });
  } catch (e) {
    // Refused (often a newer fill): drop the cached job so the sheet redraws and a retry posts the current code.
    S.cache.delete(jobId);
    toast(e.message, { err: true });
    return afterMutation();
  }
  S.cache.delete(jobId);
  const sheet = $(`[data-sheet="${CSS.escape(jobId)}"]`);
  if (sheet) {
    $(".decide .btns", sheet).innerHTML = '<span class="stamp">Approved</span>';
    await sleep(650);
    sheet.classList.add("leaving");
    await sleep(380);
  }
  if (res?.run) {
    toast(`Approved. Submitting ${j.company || "it"} now…`);
    await afterMutation();
    return watchSubmit(jobId, j.company || "the company");
  }
  // No submit started: the form is not held in this process. Say so plainly; only an agent holding it can submit.
  toast(`Approved, but nothing was submitted: the ${j.company || "this"} form isn't open in this dashboard. Re-fill to submit from here, or let the agent holding it submit.`, {
    action: "Re-fill", ms: 12000, onAction: () => refill(jobId),
  });
  await afterMutation();
}

/** Follow the Submit press that approval started, then say plainly what happened. */
async function watchSubmit(jobId, company) {
  for (let i = 0; i < 120; i++) {
    await sleep(1000);
    let r;
    try { r = (await get(jobPath(jobId, "/run"))).run; } catch { continue; }
    if (!r || r.kind !== "submit" || runBusy(r)) continue;
    S.cache.delete(jobId);
    await afterMutation();
    if (r.state === "failed") return toast(`Not submitted: ${r.error || "unknown error"}`, { err: true });
    return toast(`Submitted to ${company}.`);
  }
}

/**
 * Open and fill a form again because the filled one is no longer held here. A filled (or approved) application goes
 * back to drafted first, since only a drafted pack can be filled; the new fill gets a new code and needs a new Approve.
 */
async function refill(jobId) {
  // Read fresh, never the cache: an agent may have submitted since this page drew. The server refuses past approved too.
  const st = (await jobDetail(jobId, true).catch(() => null))?.application?.status;
  if (st === "filled" || st === "approved") {
    try { await post(jobPath(jobId, "/refill")); } catch (e) { toast(e.message, { err: true }); return afterMutation(); }
    S.cache.delete(jobId);
  } else if (st !== "drafted") {
    toast(st ? `Not re-filled: it is ${(STATUS_LABEL[st] || st).toLowerCase()} now.` : "Could not load this job. Try again.", { err: true });
    return afterMutation();
  }
  return startRun(jobId, "fill");
}

async function rejectJob(jobId) {
  const d = await jobDetail(jobId).catch(() => null);
  const j = d?.job || {};
  const r = await confirmModal({
    title: "Not this one?",
    body: html`<p>The application to <b>${j.company || "this company"}</b> is withdrawn and never submitted. You can move it back from the pipeline later.</p>`,
    input: "What was off? Optional. Saved as a note so your agent can do better next time.",
    ok: "Withdraw it",
    danger: true,
  });
  if (!r.ok) return;
  try {
    await post(jobPath(jobId, "/status"), { status: "withdrawn", ...(r.text ? { note: r.text } : {}) });
  } catch (e) { return toast(e.message, { err: true }); }
  S.cache.delete(jobId);
  toast(`Withdrawn. ${j.company || "It"} will not be submitted.`);
  await afterMutation();
}

/** note: saved with the status ("posting closed" from a closed posting's Withdraw, so Matches keeps the company's other roles). */
async function setStatus(jobId, st, note) {
  try {
    if (st === "approved") {
      // Only a filled form can be approved; ask the server, not the dropdown. The re-render below resets the dropdown.
      const cur = (await jobDetail(jobId, true))?.application?.status;
      if (cur === "filled") await approveJob(jobId);
      else toast(`Only a filled form can be approved. This one is ${(STATUS_LABEL[cur] || cur || "not started").toLowerCase()}.`, { err: true });
    } else {
      await post(jobPath(jobId, "/status"), { status: st, ...(note ? { note } : {}) });
      S.cache.delete(jobId);
      toast(`Moved to ${STATUS_LABEL[st]}.`);
    }
  } catch (e) { toast(e.message, { err: true }); }
  await afterMutation();
}

async function saveJob(jobId) {
  try { await post(jobPath(jobId, "/save"), {}); S.cache.delete(jobId); toast("Saved to your pipeline."); }
  catch (e) { return toast(e.message, { err: true }); }
  await afterMutation();
}

async function afterMutation() {
  await refreshGlobals();
  if (S.drawer) await openJob(S.drawer.id, true);
  await VIEWS[S.route.name]();
}

// ---------------------------------------------------------------------------
// Answers to write: every TODO answer across saved and drafted packs, one card per question.
// Each field saves through PUT /api/jobs/:id/pack, so the fact and voice checks run on it again.

const TODO_FIELDS = "textarea[data-todo-job]";
/** Questions whose answer belongs to one company (why us, why this role): never offered as one answer for all. */
const OWN_REASON_Q = /\bwhy\b|\binterest|\bexcit|\bdraws? you|\battracts? you/i;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function viewAnswers() {
  const id = ++S.renderId;
  if (!S.todos.length) paint(id, skeleton(3));
  try { await refreshGlobals(); } catch (e) { return paint(id, errorState(e)); }
  const groups = S.todos;
  const n = todoCount();
  const packs = todoJobs().size;
  paint(id, html`
    <div class="head"><div>
      <div class="eyebrow">Answers to write</div>
      <h1 class="title">${n ? `${plural(n, "answer")} to write` : "Every answer is written"}</h1>
      <p class="lede">${n ? html`They hold up <em>${plural(packs, "pack")}</em>: Fill form stays locked until each pack's answers are in. A question asked by more than one company is listed once, and asks that differ only in wording sit under one heading.` : "No saved or drafted pack is waiting on you. New ones land here when a draft leaves a question for you."}</p>
    </div></div>
    ${n ? html`<div class="answers-tools" role="toolbar" aria-label="Answer tools">
      ${knownRows(groups) ? html`<button type="button" class="btn sm" data-action="todo-known">Save ${plural(knownRows(groups), "known answer")}</button>` : ""}
      <button type="button" class="btn sm ghost" data-action="todo-draft-all" title="Draft every empty answer with AI, each through five panel rounds (a minute or two each, three at a time). Nothing saves until you do.">${icon("spark")} Draft the rest with AI</button>
      <span class="muted" data-draft-progress aria-live="polite">Known answers come from your profile and resume. AI drafts fill the fields for you to read, edit and save.</span>
    </div>
    <div class="answers">${groups.map((g, gi) => html`<section class="acard" id="q-${gi}" data-group>
      <header><h2>${g.question}</h2>${g.jobs.length > 1 && html`<span class="chip outline">${g.jobs.length} packs</span>`}</header>
      ${g.jobs.map((x, i) => {
        const lead = !g.cover && TODO_LEAD.test(x.current);
        const empty = !x.current.trim() || lead;
        const prefill = empty && x.known && !x.held ? x.known : "";
        const opts = x.field?.options ?? [];
        const fid = `t-${gi}-${i}`;
        const same = g.jobs.filter((y) => y.ask === x.ask).length; // one answer serves only the same ask, never a whole topic
        return html`<div class="arow" data-field>
          ${g.topic && html`<p class="arow-q">${x.question}</p>`}
          <div class="arow-h"><label for="${fid}"><a href="#" data-action="open-job" data-id="${x.jobId}">${x.company}</a><span class="muted"> · ${x.title}</span></label>${x.url && html`<a class="muted arow-post" href="${x.url}" target="_blank" rel="noopener">Posting ↗</a>`}${x.drafted ? html`<span class="chip ${x.drafted === "review" ? "accent" : "warn"}" title="Open the job to keep it as drafted">${x.drafted === "review" ? "Drafted, review" : "No honest link: rewrite"}</span>` : x.whyUs ? html`<button type="button" class="btn sm ghost qa-btn" data-action="whyus" data-job="${x.jobId}" data-q="${x.question ?? g.question}" title="Draft a first version from the posting and your resume, for you to review">${icon("spark")} Draft</button>`
            : x.held ? html`<span class="chip outline" title="Held in ask.json (holdCompanies): no AI drafts or known answers here">On hold</span>`
            : prefill ? html`<span class="chip accent" title="${x.knownWhy || ""}">Known${x.knownWhy ? `: ${x.knownWhy}` : ""}</span>`
            : !g.cover && g.topic !== "history" && html`<button type="button" class="btn sm ghost qa-btn" data-action="todo-draft" title="Draft or rewrite this answer with AI: five rounds with a panel (your voice, a hiring manager, a recruiter), checked against your avoid list and fact bank. Takes a minute or two; nothing saves until you do.">${icon("spark")} ${x.problems?.length || (!empty && !x.known) ? "Rewrite" : "Draft"}</button>`}<span class="save-state" aria-live="polite"></span></div>
          ${x.context && html`<p class="arow-hint arow-context">${x.context}</p>`}
          <div data-problems>${x.problems?.length ? html`<ul class="field-warns">${x.problems.map((p) => problemItem(x.question ?? g.question, p))}</ul>` : ""}</div>
          ${!x.context && x.field?.section && html`<p class="arow-hint arow-context">${x.field.section === "employment" ? "Work history" : "Education"} block on the form</p>`}
          ${opts.length ? html`<div class="arow-opts" role="group" aria-label="Options on the form${x.field.multi ? ", pick several" : ""}">${opts.map((o) => html`<button type="button" class="chip outline opt" data-action="todo-opt" data-opt="${o}" ${x.field.multi ? raw("data-multi") : ""} aria-pressed="false">${o}</button>`)}<span class="muted">${x.field.multi ? "Pick several, as the form asks" : "Pick one"}</span></div>` : ""}
          ${x.hint && html`<p class="arow-hint" id="${fid}-hint">${x.hint}</p>`}
          <textarea class="input" id="${fid}" rows="${g.cover ? 10 : 2}" ${x.hint ? raw(`aria-describedby="${fid}-hint"`) : ""} data-todo-job="${x.jobId}" data-todo-q="${x.question ?? g.question}" data-todo-ask="${x.ask ?? ""}" ${g.cover ? raw("data-todo-cover") : ""}
            ${prefill ? raw(`data-known="${esc(prefill)}"`) : ""} ${x.held || g.topic === "history" ? raw("data-held") : ""}
            placeholder="${lead ? seedHint(x.current) || "Your answer" : "Your answer"}">${prefill || (lead ? "" : x.current)}</textarea>
          <div data-warns></div><div data-missing></div>
          ${same > 1 && g.jobs.findIndex((y) => y.ask === x.ask) === i && !g.cover && !OWN_REASON_Q.test(x.question ?? g.question) && html`<div class="arow-acts"><button type="button" class="btn sm ghost" data-action="todo-all">Use this answer for all ${same}${g.topic ? " that ask this" : ""}</button><span class="muted">Each company still gets its own copy to edit.</span></div>`}
        </div>`;
      })}
    </section>`)}</div>
    <p class="edit-hint">Saves when you leave a field or press <kbd>⌘</kbd> <kbd>↵</kbd>. Write it the way you'd say it: recruiters read every one.</p>`
    : html`<div class="empty"><h3>Nothing to write</h3><p>When a drafted pack leaves a question for you (relocation, start date, a why-us answer to draft or write), it shows up here.</p></div>`}`);
  // A prefilled known answer is not saved yet: leaving the field or "Save known answers" saves it.
  for (const t of $$(TODO_FIELDS)) { t.dataset.orig = t.dataset.known ? "" : t.value; autosize(t); markOpts(t); }
  const want = S.route.params.q;
  if (want !== undefined) {
    const el = document.getElementById(`q-${want}`);
    if (el) { el.scrollIntoView({ block: "start" }); $("textarea", el)?.focus({ preventScroll: true }); }
  }
}

/** Save one answer field from the Answers view. Unchanged or still empty fields send nothing. */
async function saveTodo(t) {
  if (t.value === t.dataset.orig || t.dataset.pending === t.value || !t.value.trim()) return;
  const v = t.value, jobId = t.dataset.todoJob, q = t.dataset.todoQ;
  t.dataset.pending = v;
  saveState(t, "saving");
  let r;
  const fromAsk = t.dataset.ai === v ? { fromAsk: [q] } : {}; // an AI draft saved untouched does not teach your voice
  try { r = await api("PUT", jobPath(jobId, "/pack"), "todoCover" in t.dataset ? { coverLetter: v } : { answers: { [q]: v }, ...fromAsk }); }
  catch (e) { delete t.dataset.pending; saveState(t, "error", e.message); toast(`Not saved: ${e.message}`, { err: true }); return; }
  delete t.dataset.pending;
  t.dataset.orig = v;
  delete t.dataset.known;
  S.cache.delete(jobId);
  const open = r.todos.includes(q);
  const row = t.closest(".arow");
  row.classList.toggle("done", !open);
  saveState(t, open ? "" : "saved");
  $("[data-problems]", row).innerHTML = ""; // the fresh review below replaces the flags the page loaded with
  $("[data-warns]", row).innerHTML = String(fieldWarns(r.pack, "todoCover" in t.dataset ? "the cover letter" : `the answer to "${q}"`));
  if (!r.todos.length) toast(`${$("label a", row)?.textContent || "That pack"} has every answer. Fill form is ready.`);
  await refreshGlobals(); // nav count and Today's numbers; the list itself stays put while you write
  const left = todoCount();
  const title = $("#view .title");
  if (title) title.textContent = left ? `${plural(left, "answer")} to write` : "Every answer is written";
}

/** Copy this row's answer to every other pack in the group that asks the same question (same wording), and save each. */
async function useForAll(btn) {
  const g = btn.closest("[data-group]");
  const first = $(TODO_FIELDS, btn.closest(".arow"));
  const rest = $$(TODO_FIELDS, g).filter((t) => t !== first && t.dataset.todoAsk === first.dataset.todoAsk);
  if (!first.value.trim()) { first.focus(); return toast("Write the first answer, then copy it."); }
  const company = (t) => $("label a", t.closest(".arow"))?.textContent.trim() || "";
  const named = [first, ...rest].map(company).filter((n, i, all) => n.length >= 2 && all.indexOf(n) === i
    && new RegExp(`(^|[^\\p{L}\\p{N}])${reEsc(n)}(?![\\p{L}\\p{N}])`, "u").test(first.value));
  if (named.length) { first.focus(); return toast(`This answer names ${named.join(", ")}. Write each company its own, or take the name out first.`, { err: true }); }
  await saveTodo(first);
  const copy = [], kept = [];
  for (const t of rest) { (t.value.trim() && t.value !== first.value ? kept : copy).push(t); }
  for (const t of copy) { t.value = first.value; autosize(t); }
  await Promise.all(copy.map(saveTodo));
  if (kept.length) toast(`Copied to ${plural(copy.length, "other pack")}. Left ${kept.map(company).join(", ")} as written: ${kept.length === 1 ? "it already has" : "they already have"} text, so edit ${kept.length === 1 ? "it" : "them"} yourself.`);
}

/** A TODO seed's hint without pointers to files the page cannot open ("see answers.md"). */
function seedHint(current) {
  return current.replace(TODO_LEAD, "").replace(/[;,.]?\s*\(?(see|per|from|in) [\w./-]+\.(md|json|txt)\)?\.?/gi, "").trim();
}

/** Rows whose answer a known fact settles and that are still unsaved. */
const knownRows = (groups) => groups.reduce((n, g) => n + g.jobs.filter((x) => x.known && !x.held && (!x.current.trim() || TODO_LEAD.test(x.current))).length, 0);

/** The options a field's text picks, one per line or separated by semicolons. */
const optsIn = (v) => v.split(/\n|;/).map((x) => x.trim()).filter(Boolean);
/** Press the option chips the field's text names. */
function markOpts(t) {
  const row = t.closest(".arow"), picked = optsIn(t.value).map((x) => x.toLowerCase());
  for (const b of $$(".arow-opts .opt", row)) b.setAttribute("aria-pressed", String(picked.includes(b.dataset.opt.toLowerCase())));
}
/** Pick an option chip: one replaces the answer, several toggle in and out of it. The field saves when you leave it. */
function pickOpt(b) {
  const t = $(TODO_FIELDS, b.closest(".arow"));
  const o = b.dataset.opt;
  if ("multi" in b.dataset) {
    const cur = optsIn(t.value);
    const has = cur.some((x) => x.toLowerCase() === o.toLowerCase());
    t.value = (has ? cur.filter((x) => x.toLowerCase() !== o.toLowerCase()) : [...cur, o]).join("; ");
  } else t.value = o;
  autosize(t); markOpts(t); saveState(t, "");
  t.focus();
}

/** Save every prefilled known answer still on the page, as you left it. */
async function saveKnown(btn) {
  const fields = $$(TODO_FIELDS).filter((t) => t.dataset.known && t.value.trim());
  btn.disabled = true;
  for (let i = 0; i < fields.length; i += 4) await Promise.all(fields.slice(i, i + 4).map(saveTodo));
  btn.textContent = `Saved ${plural(fields.length, "known answer")}`;
}

/** Read an ndjson response line by line. */
async function* ndjson(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line);
    }
  }
}

const PANEL_STAGE = { research: "Researching the company", draft: "First draft", review: "Panel reviewing", revise: "Revising", check: "Checking" };

/**
 * Draft one row's answer with AI: a first draft, then the panel's rounds (your voice, a hiring manager, a recruiter),
 * each checked by the review pass. An answer already in the field is rewritten, and the old one can be restored.
 * The draft lands in the field unsaved; leaving the field saves it.
 */
async function draftTodo(t, jobId = t.dataset.todoJob) {
  // Answers page rows (.arow) and the job drawer's pack rows (.qa-row) draft the same way.
  const row = t.closest(".arow, .qa-row"), box = row && $("[data-missing]", row), answers = !!row?.classList.contains("arow");
  if (t.dataset.drafting || !box) return false;
  t.dataset.drafting = "1";
  box.innerHTML = "";
  const before = t.value;
  // A pack row that starts "TODO (...):" shows its text as a greyed placeholder: that text is the answer to rewrite.
  const current = before.trim() && !TODO_LEAD.test(before) ? before : !answers && t.dataset.lead ? t.dataset.lead : "";
  saveState(t, "saving", "Drafting");
  try {
    const res = await fetch(jobPath(jobId, "/draft-answer"), {
      method: "POST", headers: { "Content-Type": "application/json", "X-OpenApply": "1" },
      body: JSON.stringify({ question: t.dataset.todoQ || t.dataset.packQ, ...(current.trim() ? { current } : {}) }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`);
    let r;
    for await (const m of ndjson(res)) {
      if (m.error) throw new Error(m.error);
      if (m.progress) saveState(t, "saving", m.progress.round ? `Round ${m.progress.round} of ${m.progress.rounds}: ${PANEL_STAGE[m.progress.stage].toLowerCase()}` : PANEL_STAGE[m.progress.stage] || PANEL_STAGE.draft);
      if (m.result) r = m.result;
    }
    if (!r) throw new Error("The draft was cut off. Try again.");
    saveState(t, "");
    if (r.answer) {
      t.value = r.answer; t.dataset.ai = r.answer; autosize(t); if (answers) markOpts(t); row.classList.add("ai-drafted");
      if (before.trim() && before !== r.answer) t.dataset.before = before;
      // The flags were about the saved answer; the new draft passed the same check (anything left shows under it).
      if (answers) for (const ul of $$(".field-warns", row)) if (!ul.closest("[data-missing]")) ul.remove();
    }
    const notes = (r.notes || []).filter((n) => n.notes.length);
    box.innerHTML = String(html`
      ${r.missing ? html`<p class="arow-missing">${r.answer ? "Check: " : "Needs you: "}${r.missing}</p>` : ""}
      ${r.answer && html`<p class="arow-hint">${r.rounds ? `${plural(r.rounds, "panel round")}, ${plural(notes.reduce((n, x) => n + x.notes.length, 0), "note")} worked in.` : "Short answer: no panel needed."} Leave the field to save it.${t.dataset.before ? html` <button type="button" class="linkish" data-action="todo-restore">Restore your previous answer</button>` : ""}</p>`}
      ${r.research?.items?.length ? html`<details class="panel-notes"><summary>Company research: ${plural(r.research.items.length, "source")} (${r.research.source === "exa" ? "Exa" : "web search"}, ${r.research.fetchedAt.slice(0, 10)})</summary><ul>${r.research.items.map((i) => html`<li><a href="${i.url}" target="_blank" rel="noopener">${i.title || i.url}</a>${i.date ? ` · ${i.date}` : ""}</li>`)}</ul></details>` : ""}
      ${notes.length ? html`<details class="panel-notes"><summary>What the panel said</summary><ul>${notes.map((n) => html`<li><b>Round ${n.round}, ${n.reviewer}:</b> ${n.notes.join(" · ")}</li>`)}</ul></details>` : ""}`);
    return !!r.answer;
  } catch (e) { saveState(t, "error", e.message); return false; }
  finally { delete t.dataset.drafting; }
}

/** Put back the answer that was in the field before an AI rewrite. */
function restoreTodo(btn) {
  const t = $(`${TODO_FIELDS}, textarea[data-pack-q]`, btn.closest(".arow, .qa-row"));
  if (!t || t.dataset.before === undefined) return;
  t.value = t.dataset.before; delete t.dataset.before; delete t.dataset.ai;
  autosize(t); markOpts(t);
  btn.closest("p").remove();
  t.focus();
}

/** Draft every empty short answer on the page with AI, three at a time. Cover letters, held packs and known answers are skipped. */
async function draftAllTodos(btn) {
  const fields = $$(TODO_FIELDS).filter((t) => !t.value.trim() && !("todoCover" in t.dataset) && !("held" in t.dataset) && !t.dataset.known);
  const out = $("[data-draft-progress]");
  if (!fields.length) { out.textContent = "Every field already has text."; return; }
  btn.disabled = true;
  const total = fields.length;
  let done = 0, drafted = 0;
  const next = async () => {
    for (let t; (t = fields.shift()); ) {
      if (await draftTodo(t)) drafted++;
      out.textContent = `Drafted ${++done} of ${total}…`;
    }
  };
  await Promise.all([next(), next(), next()]);
  out.textContent = `Drafted ${drafted} of ${total}. Read each one, edit, then leave the field to save it. Rows marked "Needs you" had nothing to go on.`;
  btn.disabled = false;
}

// ---------------------------------------------------------------------------
// Matches

async function viewMatches() {
  const id = ++S.renderId;
  const f = S.mf;
  const firstPaint = !$("#mq");
  if (firstPaint) { S.mfShowWithdrawn = false; paint(id, html`${matchesHead()}<div id="mlist">${skeleton(5)}</div>`); }
  const p = new URLSearchParams({ limit: "80", withHidden: "1" });
  if (S.mfShowWithdrawn) p.set("showWithdrawn", "1");
  if (f.q) p.set("q", f.q);
  if (f.days) p.set("days", f.days);
  if (f.remote) p.set("remote", "1");
  if (f.applied) p.set("applied", "1");
  let list, pipe;
  try { [list, pipe] = await Promise.all([get(`/api/matches?${p}`), get("/api/pipeline").catch(() => ({ items: [] }))]); }
  catch (e) { if (id === S.renderId) $("#mlist").innerHTML = String(errorState(e)); return; }
  if (id !== S.renderId) return;
  const gone = Array.isArray(list) ? null : list?.hiddenByWithdrawal;
  list = (Array.isArray(list) ? list : list?.matches || []).filter((m) => m && m.job);
  $("#mhidden").innerHTML = String(withdrawnLine(gone));
  const setup = list.length ? null : await get("/api/setup").catch(() => null);
  if (id !== S.renderId) return;
  const needs = setup ? [!setup.profile?.hasResume && "resume", !setup.hasTargets && "targets", !setup.index?.open && "index"].filter(Boolean) : [];
  const apps = new Map((pipe.items || []).map((a) => [a.jobId, a]));
  $("#mcount").textContent = list.length ? `${plural(list.length, "match", "matches")}` : "";
  $("#mlist").innerHTML = String(list.length ? html`<div class="table" role="list">
    <div class="thead cols-match" aria-hidden="true"><span>Score</span><span>Role</span><span>Location</span><span>Salary</span><span>Posted</span><span class="right">Status</span></div>
    ${list.map((m) => matchRow(m, apps.get(m.job.id)))}
  </div>` : needs.length ? matchesNeed(needs) : html`<div class="empty"><h3>${f.q || f.days || f.remote ? "No matches for these filters" : "No matches yet"}</h3>
    <p>${f.q || f.days || f.remote ? "Loosen a filter, or ask your agent to widen your targets." : "Matches are scored against your profile targets and master resume. Sync the index, then ask your agent to look."}</p>
    ${askAgent("Find me remote product roles posted this week and rank the best ten")}</div>`);
  applySel(false);
}
const syncBtn = () => html`<button class="btn" data-action="sync" ${S.syncing ? "disabled" : ""}>${S.syncing ? raw('<span class="spin"></span> Syncing') : html`${icon("sync")} Sync now`}</button>`;
function noRolesYet() {
  return html`<div class="empty"><h3>No roles loaded yet</h3><p>Sync once to pull open roles from public company job boards. It takes a few minutes.</p><div style="margin-top:16px">${syncBtn()}</div></div>`;
}
/** Matches score open roles against the resume and the target roles: say which of the three is missing, each with its fix. */
function matchesNeed(needs) {
  const NEED = {
    resume: html`<li><span>Your résumé</span><a class="btn sm" href="#/profile?resume=1">Add it</a></li>`,
    targets: html`<li><span>The roles you want (target titles)</span><a class="btn sm" href="#/profile">Open profile</a></li>`,
    index: html`<li><span>Open roles to score</span>${syncBtn()}</li>`,
  };
  return html`<div class="empty"><h3>No matches yet</h3><p>Matches score open roles against your résumé and the roles you want. Still missing:</p>
    <ul class="needs">${needs.map((n) => NEED[n])}</ul></div>`;
}
function matchesHead() {
  const f = S.mf;
  return html`<div class="head"><div>
      <div class="eyebrow">Matches</div>
      <h1 class="title">Ranked for you</h1>
      <p class="lede">Scored against your targets and master resume. Open one to see the posting, company intel and any pack your agent made.</p>
    </div></div>
    <div class="toolbar" role="search">
      <label class="sr" for="mq">Filter matches</label>
      <input class="input grow" id="mq" type="search" placeholder="Filter by title, company or keyword" value="${f.q}" data-bind="mf.q">
      <div class="seg" role="group" aria-label="Remote">
        <button type="button" aria-pressed="${!f.remote}" data-action="mf-remote" data-v="0">Any location</button>
        <button type="button" aria-pressed="${f.remote}" data-action="mf-remote" data-v="1">Remote</button>
      </div>
      <div class="seg" role="group" aria-label="Applied roles">
        <button type="button" aria-pressed="${f.applied}" data-action="mf-applied" title="Roles you already applied to are hidden. Withdrawn and rejected ones never show.">Show applied</button>
      </div>
      <label class="sr" for="mdays">Posted within</label>
      <select class="input" id="mdays" data-bind="mf.days">
        ${[["", "Any time"], ["1", "Past day"], ["3", "Past 3 days"], ["7", "Past week"], ["14", "Past 2 weeks"], ["30", "Past month"]].map(([v, l]) => html`<option value="${v}" ${f.days === v ? "selected" : ""}>${l}</option>`)}
      </select>
      <span class="count-note" id="mcount"></span>
    </div>
    <p class="muted withdrawn-note" id="mhidden" aria-live="polite"></p>`;
}
/** One line under the filters when a withdrawal hides a company's other roles; Show brings them back for this view.
 *  Counts only: the user withdrew to stop seeing that company, so the line never names it. */
function withdrawnLine(gone) {
  if (!gone?.count) return "";
  const where = `${plural(gone.companies.length, "company", "companies")} you withdrew from.`;
  return S.mfShowWithdrawn
    ? html`Showing ${plural(gone.count, "role")} at ${where} <button type="button" class="linkish" data-action="mf-withdrawn">Hide</button>`
    : html`Hiding ${plural(gone.count, "role")} at ${where} <button type="button" class="linkish" data-action="mf-withdrawn">Show</button>`;
}
function matchRow(m, app) {
  const j = m.job;
  const sal = salary(j);
  return html`<div class="row cols-match" role="listitem" data-row data-id="${j.id}" data-status="${app?.status || ""}" data-open="drawer">
    <div class="c-score">${scoreRing(m.score)}</div>
    <div class="c-main" style="min-width:0">
      <div class="role"><a href="#" data-action="open-job" data-id="${j.id}">${j.title}</a></div>
      <div class="sub">${j.company}${j.department ? ` · ${j.department}` : ""}${m.alsoOn ? ` · ${m.alsoOn}` : ""} ${priorChip(m.priorApplications)}${staleNote(j) && html` · ${staleNote(j)}`}</div>
      <div class="m-line"><span>${locLine(j)}</span>${sal && html`<span>${sal}</span>`}<span>${short(j.postedAt || j.firstSeen)}</span></div>
      ${(m.reasons || []).length > 0 && html`<div class="chips reasons">${m.reasons.slice(0, 3).map((r) => html`<span class="chip">${r}</span>`)}${m.reasons.length > 3 ? html`<span class="chip outline">+${m.reasons.length - 3}</span>` : ""}</div>`}
    </div>
    <div class="c-loc c-hide-m ink2" style="font-size:13.5px">${locLine(j)}</div>
    <div class="c-sal c-hide-m salary ${sal ? "" : "none"}">${sal || "Not listed"}</div>
    <div class="c-age c-hide-m muted num" style="font-size:13px">${short(j.postedAt || j.firstSeen)}</div>
    <div class="c-act right" style="display:flex;justify-content:flex-end">${app ? status(app.status) : html`<button class="btn sm" data-action="save" data-id="${j.id}">${icon("bookmark")} Save</button>`}</div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Search

async function viewSearch(append = false) {
  const id = ++S.renderId;
  const f = S.sf;
  // Back on Search from the nav: the last search comes back whole, keywords with the location, never the location alone.
  if (S.route.params.q === undefined && f.q) {
    S.route.params.q = f.q;
    history.replaceState(null, "", `#/search?${new URLSearchParams({ q: f.q })}`);
  }
  const q = S.route.params.q || "";
  f.q = q;
  if (!append) f.offset = 0;
  if (!$("#sq") || !append) {
    paint(id, html`<div class="head"><div><div class="eyebrow">Search</div><h1 class="title" id="stitle">${searchTitle(q, f)}</h1>
      <p class="lede">Every open role from every board OpenApply syncs, not just your matches.</p></div></div>
      <form class="toolbar" id="searchForm" role="search">
        <label class="sr" for="sq">Keywords</label>
        <input class="input grow" id="sq" name="q" type="search" placeholder="Try: platform product manager" value="${q}">
        <label class="sr" for="sloc">Location</label>
        <input class="input" id="sloc" style="width:170px" placeholder="Location" value="${f.location}" data-bind="sf.location">
        <div class="seg" role="group" aria-label="Where">
          <button type="button" aria-pressed="${!f.remote && !f.anywhere}" data-action="sf-remote" data-v="0" title="${targetPlaces().length ? `Only roles in your target places: ${targetPlaces().join(", ")}` : "Add target locations on Profile to narrow this"}">Your places</button>
          <button type="button" aria-pressed="${f.anywhere && !f.remote}" data-action="sf-remote" data-v="any">Anywhere</button>
          <button type="button" aria-pressed="${f.remote}" data-action="sf-remote" data-v="1">Remote</button>
        </div>
        <button type="button" class="btn ghost sm" aria-pressed="${f.eu}" data-action="sf-eu" title="Only roles located in the EU/EEA (Switzerland, Norway and Iceland too)">EU / EEA</button>
        <label class="sr" for="smin">Lowest match score</label>
        <select class="input" id="smin" data-bind="sf.min" title="Hide roles that match your profile less than this">${[["", "Any score"], ["20", "Score 20+"], ["40", "Score 40+"], ["60", "Score 60+"], ["80", "Score 80+"]].map(([v, l]) => html`<option value="${v}" ${f.min === v ? "selected" : ""}>${l}</option>`)}</select>
        <label class="sr" for="ssort">Sort</label>
        <select class="input" id="ssort" data-bind="sf.sort">${[["best", "Best match"], ["score", "Highest score"], ["recent", "Newest"]].map(([v, l]) => html`<option value="${v}" ${f.sort === v ? "selected" : ""}>${l}</option>`)}</select>
        <label class="sr" for="sdays">Posted within</label>
        <select class="input" id="sdays" data-bind="sf.days">${[["", "Any time"], ["1", "Past day"], ["7", "Past week"], ["30", "Past month"]].map(([v, l]) => html`<option value="${v}" ${f.days === v ? "selected" : ""}>${l}</option>`)}</select>
        <button class="btn primary" type="submit">Search</button>
      </form>
      <div id="slist">${skeleton(4)}</div>`);
  }
  const p = new URLSearchParams({ limit: "25", offset: String(f.offset), focus: "1" });
  if (q) p.set("q", q);
  if (f.anywhere) p.set("anywhere", "1");
  if (f.interns) p.set("interns", "1");
  if (f.min) p.set("min_score", f.min);
  if (f.sort && f.sort !== "best") p.set("sort", f.sort);
  if (f.location) p.set("location", f.location);
  if (f.remote) p.set("remote", "1");
  if (f.eu) p.set("eu", "1");
  if (f.days) p.set("days", f.days);
  let res;
  try { res = await get(`/api/jobs?${p}`); }
  catch (e) { if (id === S.renderId) $("#slist").innerHTML = String(errorState(e)); return; }
  if (id !== S.renderId) return;
  // The server read a place off the end of the query: show the split in the fields and heading, where either can be edited.
  const it = res?.interpreted;
  if (it) {
    if (it.location) { f.location = it.location; $("#sloc").value = it.location; }
    if (it.remote) { f.remote = true; f.anywhere = false; $$('[data-action="sf-remote"]').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === "1"))); }
    S.route.params.q = f.q = it.query;
    $("#sq").value = it.query;
    history.replaceState(null, "", `#/search?${new URLSearchParams({ q: it.query })}`);
    $("#stitle").innerHTML = String(searchTitle(it.query, f));
  }
  const jobs = res?.jobs || [];
  S.searchJobs = append ? [...(S.searchJobs || []), ...jobs] : jobs;
  const total = res?.total ?? S.searchJobs.length;
  const setup = S.searchJobs.length ? null : await get("/api/setup").catch(() => null);
  if (id !== S.renderId) return;
  $("#slist").innerHTML = String(S.searchJobs.length ? html`
    <p class="muted search-count" style="font-size:12.5px;margin:-4px 0 10px">${plural(total, "open role")}${S.route.params.q ? ` for "${S.route.params.q}"` : ""}${res.places?.length ? ` in ${res.places.join(", ")}` : ""}${hiddenLine(res.hidden, f)}</p>
    <div class="table" role="list">
      <div class="thead cols-search"><button type="button" class="th-sort ${f.sort === "score" ? "on" : ""}" data-action="sf-sort-score" aria-pressed="${f.sort === "score"}" title="${f.sort === "score" ? "Sorted by score, highest first. Click for best match" : "Sort by score, highest first"}">Score ${f.sort === "score" ? "↓" : ""}</button><span>Role</span><span>Location</span><span>Salary</span><span>Posted</span><span class="right"></span></div>
      ${S.searchJobs.map((j) => searchRow(j))}
      ${S.searchJobs.length < total && html`<div class="loadmore"><button class="btn" data-action="more">Show ${Math.min(25, total - S.searchJobs.length)} more</button></div>`}
    </div>` : setup && !setup.index?.open ? noRolesYet() : html`<div class="empty"><h3>No roles found</h3><p>Try fewer words, or sync the index if it has been a while.${hiddenLine(res?.hidden, f)}</p>${askAgent(q ? `Search more boards for ${q} roles` : "Sync the job index and tell me what's new")}</div>`);
  applySel(false);
}
/** The profile's target places, which Search keeps to unless Anywhere or a place is chosen. */
const targetPlaces = () => S.profileData?.profile?.targets?.locations || [];

/** What the focused search left out, each with a button that brings it back. */
function hiddenLine(h, f) {
  if (!h) return "";
  const parts = [];
  if (h.outside) parts.push(html`${fmtN(h.outside)} outside your places <button type="button" class="linkish" data-action="sf-show" data-v="anywhere">show</button>`);
  if (h.belowScore) parts.push(html`${fmtN(h.belowScore)} under score ${f.min} <button type="button" class="linkish" data-action="sf-show" data-v="min">show</button>`);
  if (h.interns) parts.push(html`${plural(h.interns, "internship")} <button type="button" class="linkish" data-action="sf-show" data-v="interns">show</button>`);
  if (h.excluded) parts.push(html`${fmtN(h.excluded)} with a keyword you excluded`);
  if (h.looseMatch) parts.push(html`${fmtN(h.looseMatch)} that only mention the words in passing`);
  return parts.length ? html`. Hidden: ${parts.map((x, i) => html`${i ? " · " : ""}${x}`)}` : "";
}
// The server puts each row's own application on it (status) and the earlier ones at the company (priorApplications).
function searchTitle(q, f) {
  if (!q) return "Search the whole index";
  const where = f.location ? html` in ${f.location}` : f.remote ? ", remote" : "";
  return html`Results for <span style="font-style:italic">${q}</span>${where}`;
}
// firstseen.eu-style tags the server derives from the posting: EU/EEA place, visa sponsorship, seniority read from the title.
function tagChips(t) {
  if (!t) return "";
  const chips = [];
  if (t.eu) chips.push(html`<span class="chip outline" title="Located in the EU/EEA, Switzerland, Norway or Iceland">EU</span>`);
  if (t.sponsorship === "yes") chips.push(html`<span class="chip outline" title="The posting mentions visa sponsorship">Visa sponsored</span>`);
  if (t.sponsorship === "no") chips.push(html`<span class="chip outline" title="The posting says sponsorship is not offered">No sponsorship</span>`);
  if (t.level) chips.push(html`<span class="chip outline" title="Seniority read from the title">${t.level}</span>`);
  return chips.length ? html` ${chips}` : "";
}
function searchRow(j) {
  const app = j.application;
  const sal = salary(j);
  return html`<div class="row cols-search" role="listitem" data-row data-id="${j.id}" data-status="${app?.status || ""}" data-open="drawer">
    <div class="c-score">${j.score == null ? "" : scoreRing(j.score)}</div>
    <div class="c-main" style="min-width:0">
      <div class="role"><a href="#" data-action="open-job" data-id="${j.id}">${j.title}</a></div>
      <div class="sub">${j.company}${j.department ? ` · ${j.department}` : ""} · <span class="muted">${j.ats}</span> ${app ? status(app.status) : ""} ${priorChip(j.priorApplications)}${tagChips(j.tags)}${j.aboveLevel ? html` <span class="chip outline above-level" title="The title is above the highest seniority in your profile targets">Above your level</span>` : ""}</div>
      <div class="m-line"><span>${locLine(j)}</span>${sal && html`<span>${sal}</span>`}<span>${short(j.postedAt || j.firstSeen)}</span></div>
      ${staleNote(j) && html`<div class="stale-note" style="font-size:12.5px">${staleNote(j)}</div>`}
    </div>
    <div class="c-loc c-hide-m ink2" style="font-size:13.5px">${locLine(j)}</div>
    <div class="c-sal c-hide-m salary ${sal ? "" : "none"}">${sal || "Not listed"}</div>
    <div class="c-age c-hide-m muted num" style="font-size:13px">${short(j.postedAt || j.firstSeen)}</div>
    <div class="c-act" style="display:flex;justify-content:flex-end">${app ? html`<button class="btn sm" data-action="open-job" data-id="${j.id}">Open</button>` : html`<button class="btn sm" data-action="save" data-id="${j.id}">${icon("bookmark")} Save</button>`}</div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Pipeline

const GROUPS = [
  ["Waiting on you", ["filled", "needs_human"]],
  ["In progress", ["saved", "drafted", "approved"]],
  ["Out the door", ["submitted", "interview", "offer"]],
  ["Closed", ["rejected", "withdrawn", "ghosted"]],
];
// "In progress" runs from what can go out now to what is stuck: ready to fill, approved, held up by answers (fewest
// left first), not drafted yet, and last the rows whose posting is gone from its board.
const PROGRESS_ORDER = ["ready", "approved", "answers", "saved", "closed"];
function progressKind(a) {
  if (a.job?.open === false) return "closed";
  if (a.todos > 0) return "answers";
  return a.status === "saved" ? "saved" : a.status === "approved" ? "approved" : "ready";
}
function progressCounts(items) {
  const n = (k) => items.filter((a) => progressKind(a) === k).length;
  const parts = [[n("ready"), "ready to fill"], [n("approved"), "approved"], [n("answers"), n("answers") === 1 ? "needs answers" : "need answers"],
    [n("saved"), "not drafted"], [n("closed"), n("closed") === 1 ? "closed posting" : "closed postings"]];
  return parts.filter(([c]) => c).map(([c, t]) => `${fmtN(c)} ${t}`).join(" · ");
}
// Imported history (source "history") is listed apart, so it never crowds the roles in play.
const isPast = (a) => a.source === "history";
const activeCounts = (items) => Object.fromEntries(STATUSES.map((s) => [s, items.filter((a) => !isPast(a) && a.status === s).length]));
const HISTORY_ORDER = ["submitted", "interview", "offer", "rejected", "ghosted", "withdrawn"];

const PIPE_SORTS = [["", "Default order"], ["updated", "Last updated"], ["score", "Match score"], ["company", "Company A–Z"], ["posted", "Newest posting"]];
const PIPE_KINDS = [["", "All"], ["ready", "Ready to fill"], ["answers", "Need answers"], ["saved", "Not drafted"], ["closed", "Closed postings"]];
const mayBeClosed = (a) => a.job?.open === false || !!a.job?.age?.stale;
const postedAt = (a) => a.job?.postedAt || a.job?.firstSeen || "";

/** One group's rows after the Pipeline controls: the text filter, the In progress kind, may-be-closed handling and the sort. */
function pipeList(g, prog) {
  const f = S.pf;
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) g = g.filter((a) => { const t = `${a.job?.company || ""} ${a.job?.title || ""} ${a.job?.location || ""} ${a.notes || ""}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  if (prog && f.kind) g = g.filter((a) => progressKind(a) === f.kind);
  if (f.stale === "hide") g = g.filter((a) => !mayBeClosed(a));
  const by = {
    updated: (x, y) => y.updatedAt.localeCompare(x.updatedAt),
    score: (x, y) => (y.score ?? -1) - (x.score ?? -1),
    company: (x, y) => (x.job?.company || "").localeCompare(y.job?.company || "", undefined, { sensitivity: "base" }),
    posted: (x, y) => postedAt(y).localeCompare(postedAt(x)),
  }[f.sort];
  const idx = new Map(g.map((a, i) => [a, i]));
  return [...g].sort((x, y) => (f.stale === "last" ? Number(mayBeClosed(x)) - Number(mayBeClosed(y)) : 0) || (by ? by(x, y) : 0) || idx.get(x) - idx.get(y));
}
function pipeControls(items) {
  const f = S.pf;
  const prog = items.filter((a) => GROUPS[1][1].includes(a.status));
  const n = (k) => prog.filter((a) => progressKind(a) === k).length;
  const stale = items.filter(mayBeClosed).length;
  return html`<div class="toolbar pipe-tools" role="group" aria-label="Filter and sort the pipeline">
    <label class="sr" for="pfq">Filter by company, title or note</label>
    <input class="input grow" id="pfq" type="search" placeholder="Filter by company, title or note" value="${f.q}" autocomplete="off">
    <label class="sr" for="pfsort">Sort</label>
    <select class="input" id="pfsort" data-pf="sort">${PIPE_SORTS.map(([v, l]) => html`<option value="${v}" ${f.sort === v ? "selected" : ""}>${l}</option>`)}</select>
    <label class="sr" for="pfstale">Postings that may be closed</label>
    <select class="input" id="pfstale" data-pf="stale" title="${stale} postings are gone from their board or old enough that they may be closed">${[["show", "May be closed: show"], ["last", "May be closed: last"], ["hide", "May be closed: hide"]].map(([v, l]) => html`<option value="${v}" ${f.stale === v ? "selected" : ""}>${l}${v === "hide" ? ` (${stale})` : ""}</option>`)}</select>
  </div>
  ${prog.length ? html`<div class="seg pipe-kinds" role="group" aria-label="In progress: show">${PIPE_KINDS.filter(([k]) => !k || n(k)).map(([k, l]) => html`<button type="button" aria-pressed="${f.kind === k}" data-action="pf-kind" data-v="${k}">${l}${k ? html` <span class="muted">${n(k)}</span>` : ""}</button>`)}</div>` : ""}`;
}

async function viewPipeline(cached = false) {
  const id = ++S.renderId;
  if (S.route.params.status && STATUSES.includes(S.route.params.status)) S.pipeFilter = S.route.params.status;
  let pipe = cached && S.pipeData;
  if (!pipe) {
    paint(id, skeleton(5));
    try { pipe = await get("/api/pipeline"); } catch (e) { return paint(id, errorState(e)); }
    S.pipeData = pipe;
  }
  const all = pipe.items || [];
  const items = all.filter((a) => !isPast(a));
  const past = all.filter(isPast);
  const counts = activeCounts(items);
  const total = items.length;
  const filt = S.pipeFilter;
  const shown = filt ? items.filter((a) => a.status === filt) : items;
  paint(id, html`
    <div class="head"><div><div class="eyebrow">Pipeline</div><h1 class="title">${plural(total, "application")}</h1>
      <p class="lede">Every role you saved or your agent touched, grouped by where it stands.${past.length ? " Applications from before OpenApply are in History, below." : ""}</p></div>
      ${filt && html`<button class="btn" data-action="pipe-filter" data-v="">Show all</button>`}</div>
    <div class="stages" role="group" aria-label="Filter by status">${STATUSES.map((s) => html`<button class="stage ${counts[s] ? "" : "zero"} ${s === "filled" && counts[s] ? "hot" : ""}" aria-pressed="${filt === s}" data-action="pipe-filter" data-v="${s === filt ? "" : s}">
      <span class="k">${STAGE_LABEL[s]}</span><span class="v">${fmtN(counts[s] || 0)}</span></button>`)}</div>
    <div class="pipe">
      <div>
        ${total ? pipeControls(shown) : ""}
        ${!total ? html`<div class="empty"><h3>Your pipeline is empty</h3><p>Save a role from Matches, or let your agent draft packs for your best matches.</p>${askAgent("Save my top 5 matches and draft packs for the top 2")}</div>` : ""}
        ${GROUPS.map(([name, sts]) => {
          let g = shown.filter((a) => sts.includes(a.status));
          if (!g.length) return "";
          const prog = name === "In progress";
          if (prog) g = g.map((a, i) => [a, i]).sort(([x, i], [y, k]) => PROGRESS_ORDER.indexOf(progressKind(x)) - PROGRESS_ORDER.indexOf(progressKind(y))
            || (progressKind(x) === "answers" ? x.todos - y.todos : 0) || i - k).map(([a]) => a);
          const before = g.length;
          g = pipeList(g, prog);
          if (!g.length) return html`<section class="group"><div class="group-h"><h3>${name}</h3><span class="n">0 of ${before}</span></div><p class="group-count muted">None match the filters.</p></section>`;
          return html`<section class="group"><div class="group-h"><h3>${name}</h3><span class="n">${g.length < before ? `${g.length} of ${before}` : g.length}</span></div>
            ${prog && html`<p class="group-count muted">${progressCounts(g)}</p>`}
            <div class="table">${g.map((a) => pipeRow(a))}</div></section>`;
        })}
        ${total > 0 && !shown.length ? html`<div class="empty compact"><p>Nothing is ${STATUS_LABEL[filt]?.toLowerCase()} right now.</p></div>` : ""}
        ${historySection(past)}
      </div>
      <aside class="feed card panel" aria-labelledby="feed-h"><h3 id="feed-h">Activity</h3>${activityList((pipe.recent || []).slice(0, 30), all)}</aside>
    </div>`);
}
/** Past applications, collapsed until opened, grouped by how they ended. */
function historySection(past) {
  if (!past.length) return "";
  const when = (a) => a.submittedAt || a.updatedAt;
  const groups = [...HISTORY_ORDER, ...STATUSES.filter((s) => !HISTORY_ORDER.includes(s))]
    .map((s) => [s, past.filter((a) => a.status === s).sort((x, y) => when(y).localeCompare(when(x)))])
    .filter(([, g]) => g.length);
  return html`<details class="history" data-history ${S.historyOpen ? "open" : ""}>
    <summary><h3>History</h3><span class="n">${past.length}</span><span class="aside">Applied before OpenApply, imported</span></summary>
    ${groups.map(([s, g]) => html`<section class="hgroup" aria-label="${STAGE_LABEL[s]}: ${g.length}">
      <div class="hgroup-h">${status(s, STAGE_LABEL)}<span class="n">${g.length}</span></div>
      <div class="table">${g.map((a) => html`<div class="hrow">
        <span class="co">${a.job?.company || a.jobId}</span><span class="ti">${a.job?.title || ""}</span>
        <time datetime="${when(a).slice(0, 10)}" title="Applied ${when(a).slice(0, 10)}">${pday(when(a))}</time></div>`)}</div>
    </section>`)}
  </details>`;
}
function rowRun(a) {
  if (S.blocked.has(a.jobId)) return dupeBlock(a.jobId);
  if (runBusy(a.run)) return html`<div class="row-run muted"><span class="spin" aria-hidden="true"></span>${{ draft: "Drafting pack", whyus: "Drafting why-us", fill: "Filling form", submit: "Submitting" }[a.run.kind]}</div>`;
  // The posting is gone from its board: nothing to draft or fill, so offer to close it out (the status change).
  if (a.job?.open === false && (a.status === "saved" || a.status === "drafted")) return html`<div class="row-run"><button class="btn sm" data-action="withdraw" data-id="${a.jobId}" title="The posting is no longer on the board. Moves it to Withdrawn">Withdraw</button></div>`;
  // A pack with answers still to write can't be filled (the server refuses): send the user to them instead.
  if (a.todos > 0) return html`<div class="row-run"><a href="#" class="btn sm" data-action="open-job" data-id="${a.jobId}" title="Fill form unlocks once these are in">${plural(a.todos, "answer")} left</a></div>`;
  const act = a.status === "saved" ? ["draft", html`${icon("spark")} Draft pack`] : a.status === "drafted" ? ["fill", "Fill form"] : notHeld(a) ? ["refill", "Re-fill form"] : null;
  if (!act) return "";
  return html`<div class="row-run"><button class="btn sm" data-action="${act[0]}" data-id="${a.jobId}">${act[1]}</button>${a.run?.state === "failed" && html`<span class="warn-t" title="${a.run.error || ""}">Last ${a.run.kind} failed</span>`}</div>`;
}
function pipeRow(a) {
  const j = a.job || {};
  return html`<div class="prow" data-row data-id="${a.jobId}" data-status="${a.status}" data-open="${a.status === "filled" ? "review" : "drawer"}">
    <div style="min-width:0">
      <div class="role" style="font-weight:600"><a href="#" data-action="open-job" data-id="${a.jobId}" style="text-decoration:none">${j.title || a.jobId}</a></div>
      <div class="sub muted" style="font-size:13px">${typeof a.score === "number" ? html`<span class="pscore" title="Match score">${score100(a.score)}</span> ` : ""}${j.company || ""}${j.location ? ` · ${j.location}` : ""}${a.submittedAt && !["saved", "drafted", "filled", "approved"].includes(a.status) ? html` · <span title="Submitted ${a.submittedAt.slice(0, 10)}">Applied ${ago(a.submittedAt)}</span>` : ""}${staleNote(j) && html` · ${staleNote(j)}`}</div>
      ${(a.priorApplications?.length > 0 || notHeld(a)) && html`<div class="row-flags">${notHeld(a) && html`<span class="chip outline" title="The filled form is no longer open in the fill browser, so Approve here would not submit it.">Form not open here</span>`}${priorChip(a.priorApplications)}</div>`}
      ${a.reason && html`<div class="row-why" title="${a.reasonDetail || a.reason}">${icon("warn")}<span>${a.reason}</span></div>`}
      ${a.notes && (a.notes.length > 90 || a.notes.includes("\n") ? html`<details class="note row-note"><summary title="Show the whole note">${a.notes}</summary></details>` : html`<div class="note">${a.notes}</div>`)}
      ${rowRun(a)}
    </div>
    <div>
      <label class="sr" for="st-${a.jobId}">Status for ${j.title || a.jobId}</label>
      <select class="input" id="st-${a.jobId}" data-action="set-status" data-id="${a.jobId}">${STATUSES.map((s) => html`<option value="${s}" ${s === a.status ? "selected" : ""}>${STAGE_LABEL[s]}</option>`)}</select>
    </div>
    <div class="when" title="${a.updatedAt}">${ago(a.updatedAt)}</div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Outreach

// ---------------------------------------------------------------------------
// Voice panel: five judges score a draft 1-10 (server: voice-panel.ts); "Get it to 9+" rewrites until it scores the target.

const panelScore = (x) => (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "");
const panelTone = (x) => (x >= 9 ? "good" : x >= 7 ? "" : "warn");
const panelState = (key) => ((S.panel ||= {})[key] ||= {});

function gradeDetail(g) {
  return html`<div class="panel-detail"><ul>${g.judges.map((j) => html`<li><b>${j.name}: ${j.score}/10.</b> ${j.why}${j.fixes.length ? html`<br><span class="muted">Fix: ${j.fixes.join(" · ")}</span>` : ""}</li>`)}</ul>
    ${g.breaks.length > 0 && html`<p class="muted">Capped by a rule: ${g.breaks.map((b) => `${b.rule} (max ${b.cap})`).join(" · ")}</p>`}</div>`;
}

/** "Get it to 9+" while it runs: the scores round by round, this round's tries, and the best version so far. */
function panelLive(st) {
  const L = st.live;
  if (!L) return "";
  const goal = L.best?.goal || 9;
  return html`<div class="panel-result panel-live" aria-live="polite">
    <p class="muted"><span class="panel-live-dot" aria-hidden="true"></span>${st.stage}</p>
    ${L.rounds.length > 0 && html`<p class="muted">Rounds: ${L.rounds.map((x) => (x == null ? "–" : panelScore(x))).join(" → ")}${L.tries.length ? html` · this round so far: ${L.tries.map(panelScore).join(", ")}` : ""}</p>`}
    ${L.best && html`<p class="muted">Best so far: <b>${panelScore(L.best.score)}</b>${L.best.round ? ` (round ${L.best.round})` : " (your version)"}${L.best.score >= goal ? "" : `, aiming for ${goal}+`}</p>
      <p class="draft-msg">${L.best.text}</p>`}
  </div>`;
}

/** The panel's line on one card: its grade (or a Grade it button), Get it to 9+, and a revise result to take or leave. */
function panelRow(o, target) {
  if (!askOn()) return "";
  const key = `${target}:${o.id}`, st = panelState(key), g = target === "nudge" ? o.nudgeGrade : o.grade, r = st.result;
  const goal = g?.target || 9;
  const wrong = target === "message" && o.contactFlag;
  return html`<div class="out-panel" data-panel="${key}">
    ${wrong && html`<p class="panel-contact"><span class="chip warn">Wrong person?</span> ${o.contactFlag.replace(/^Wrong person\?\s*/, "")}.${/Backups?/i.test(o.notes || "") ? " Your notes list backups." : ""}</p>`}
    <div class="out-panel-line">
      ${g ? html`<button type="button" class="chip panel-score ${panelTone(g.score)}" data-action="panel-open" data-key="${key}" aria-expanded="${String(!!st.open)}" title="What the voice panel said">Panel ${panelScore(g.score)}/10</button>`
        : html`<button type="button" class="btn sm ghost" data-action="panel-grade" data-id="${o.id}" data-target="${target}" ${st.running ? "disabled" : ""} title="Five judges score it 1 to 10: the person it's to, whether it is the right person, an AI-slop allergist, your voice, and fit to this person">${st.running === "grade" ? "Grading…" : "Grade it"}</button>`}
      ${!(g && g.passed) && !r && !wrong && html`<button type="button" class="btn sm ghost" data-action="panel-run" data-id="${o.id}" data-target="${target}" ${st.running ? "disabled" : ""} title="Rewrite it against the panel's fixes until it scores ${goal} or more. Nothing is saved until you pick it.">${st.running === "run" ? st.stage || "Working…" : `Get it to ${goal}+`}</button>`}
      ${st.error && html`<span class="panel-err">${st.error}</span>`}
    </div>
    ${g && st.open && gradeDetail(g)}
    ${st.running === "run" && st.live && html`<div class="panel-live-slot">${panelLive(st)}</div>`}
    ${r && html`<div class="panel-result">
      <p class="muted">Rounds: ${r.rounds.map((x) => panelScore(x.grade.score)).join(" → ")}. ${r.reached ? `Reached ${goal}+ (held on a second grade).` : `Best ${panelScore(r.best.grade.score)}, short of ${goal}${r.stopped === "stalled" || r.stopped === "no-rewrite" ? ": it stopped improving" : ""}.`}${r.tried ? ` ${plural(r.tried, "rewrite")} tried.` : ""}${wrong ? " A rewrite can't fix who it goes to: the score stays capped until it goes to someone else." : ""}</p>
      ${r.best.round > 0 ? html`<p class="draft-msg">${r.best.text}</p>${/linkedin/i.test(o.channel) ? msgCount(r.best.text.length) : ""}
        <div class="draft-edit-acts"><button type="button" class="btn sm primary" data-action="panel-use" data-id="${o.id}" data-target="${target}">Use this version</button>
        <button type="button" class="btn sm ghost" data-action="panel-dismiss" data-key="${key}">Keep mine</button></div>
        <details class="panel-notes"><summary>What the panel said about it</summary>${gradeDetail(r.best.grade)}</details>`
      : html`<p class="muted">Your version still scored best. <button type="button" class="linkish" data-action="panel-dismiss" data-key="${key}">OK</button></p>`}
    </div>`}
  </div>`;
}

async function panelGrade(id, target, fresh = false) {
  const st = panelState(`${target}:${id}`);
  st.running = "grade"; st.error = "";
  try { await post(`/api/outreach/${enc(id)}/grade`, { target, fresh }); st.open = true; }
  catch (e) { st.error = e.message; }
  finally { st.running = ""; }
}

async function panelRun(btn) {
  const id = btn.dataset.id, target = btn.dataset.target, st = panelState(`${target}:${id}`);
  st.running = "run"; st.error = ""; st.stage = "Grading…"; st.live = { rounds: [], tries: [], best: null, round: 0 }; btn.disabled = true; btn.textContent = st.stage;
  const key = `${target}:${id}`;
  // the card shows each round as it is graded: scores so far, this round's tries, and the best version yet
  const paint = () => {
    const box = $(`[data-panel="${key}"]`);
    if (!box) return;
    let slot = $(".panel-live-slot", box);
    if (!slot) { slot = document.createElement("div"); slot.className = "panel-live-slot"; box.append(slot); }
    slot.innerHTML = String(panelLive(st));
  };
  try {
    const res = await fetch(`/api/outreach/${enc(id)}/panel`, { method: "POST", headers: { "Content-Type": "application/json", "X-OpenApply": "1" }, body: JSON.stringify({ target }) });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`);
    for await (const m of ndjson(res)) {
      if (m.error) throw new Error(m.error);
      if (m.progress) {
        const p = m.progress, L = st.live;
        if (p.stage === "revise") { L.round = p.round; L.tries = []; st.stage = `Round ${p.round} of up to ${p.rounds}: ${p.tries > 1 ? `trying ${p.tries} rewrites` : "rewriting"}…`; }
        else if (p.stage === "tried") { L.tries.push(p.score); st.stage = `Round ${p.round} of up to ${p.rounds}: ${L.tries.length} graded…`; }
        else if (p.stage === "research") st.stage = `Read ${plural(p.score, "web source")} on them and their company. Rewriting…`;
        else if (p.stage === "confirm") st.stage = `Round ${p.round}: ${panelScore(p.score)}, grading it again to make sure it holds…`;
        else if (p.stage === "round") { L.rounds.push(p.score); L.best = p.best; if (!p.round) st.stage = "Rewriting…"; }
        else st.stage = p.round ? `Round ${p.round} of up to ${p.rounds}: grading…` : "Grading…";
        const b = $(`[data-panel="${key}"] [data-action="panel-run"]`);
        if (b) b.textContent = p.round ? `Working… (round ${p.round})` : "Grading…";
        paint();
      }
      if (m.result) st.result = m.result;
    }
    if (!st.result) throw new Error("The panel was cut off. Try again.");
  } catch (e) { st.error = e.message; }
  finally { st.running = ""; st.stage = ""; st.live = null; }
  await VIEWS.outreach();
}

function lessonsSection() {
  const l = S.lessons;
  if (!l || (!l.proposals?.length && !l.lessons?.length)) return "";
  return html`<div class="section lessons">
    <div class="section-head"><h2>Lessons from your edits</h2><span class="aside">${l.proposals.length ? "Keep the ones that are true. Every draft and the voice panel follow what you keep." : "Every draft and the voice panel follow these."}</span></div>
    ${l.proposals.length > 0 && html`<div class="due-list">${l.proposals.map((p) => html`<div class="due lesson">
      <div style="min-width:0"><input class="input" data-lesson="${p.id}" value="${p.lesson}" maxlength="240" aria-label="Proposed lesson, edit it before keeping">
        <p class="muted lesson-src">${p.why ? `${p.why}. ` : ""}From your ${/^Not quite/.test(p.after || "") ? "note on" : "edit to"} ${p.source}</p></div>
      <div class="acts"><button type="button" class="btn sm primary" data-action="lesson-keep" data-id="${p.id}">Keep</button><button type="button" class="btn sm ghost" data-action="lesson-drop" data-id="${p.id}">Drop</button></div>
    </div>`)}</div>`}
    ${l.lessons.length > 0 && html`<details class="sb-notes"><summary>${plural(l.lessons.length, "lesson")} kept</summary><ul>${l.lessons.map((x) => html`<li>${x}</li>`)}</ul><p class="muted">They live in ${l.file}. Edit that file to reword or remove one.</p></details>`}
  </div>`;
}

async function viewOutreach() {
  const id = ++S.renderId;
  paint(id, skeleton(4));
  let list = [], due = [], unavailable = false;
  try {
    const [o, f, l] = await Promise.all([get("/api/outreach"), get("/api/followups").catch(() => []), get("/api/lessons").catch(() => null)]);
    S.lessons = l;
    list = Array.isArray(o) ? o : o?.items || [];
    due = Array.isArray(f) ? f : [];
  } catch (e) {
    if (e.status === 404) unavailable = true; else return paint(id, errorState(e));
  }
  S.followups = due;
  S.drafts = list.filter((o) => o.status === "draft");
  list = list.filter((o) => o.status !== "draft");
  // sent and waiting: no answer yet, or (LinkedIn) accepted the connection without replying. Both follow the nudge sequence.
  S.sent = list.filter((o) => o.status === "sent" || o.status === "accepted");
  renderChrome();
  const drafts = liveDrafts();
  const parked = liveDrafts(true);
  const nag = new Map(dueOf("send_or_close").map((r) => [r.id, r]));
  // Sendable today first: drafts inside the 48-hour person window (server: windowHoursLeft) soonest to close first, then
  // oldest application first (server: outreach.ts readyToSendOrder); drafts held until their application is submitted come after.
  const appOf = (o) => nag.get(o.id)?.applicationStatus || o.applicationStatus;
  const held = drafts.filter((o) => nag.get(o.id)?.waitingOn === "submit" || PRE_SUBMIT.includes(appOf(o)));
  const sendable = drafts.filter((o) => !held.includes(o))
    .sort((x, y) => (x.windowHoursLeft ?? Infinity) - (y.windowHoursLeft ?? Infinity) || 0
      || (x.applicationSubmittedAt || "￿").localeCompare(y.applicationSubmittedAt || "￿"));
  const closing = dueOf("propose_close");
  const nudges = dueOf("follow_up");
  // the nudge sequence (server: outreach.ts NUDGE_GAPS): every sent row with its next nudge, due ones first, then soonest
  const dueById = new Map(nudges.map((r) => [r.id, r]));
  const quietDone = dueOf("propose_no_reply");
  const sequence = S.sent.filter((o) => o.next && o.next.step !== "close" && !dueById.has(o.id))
    .sort((x, y) => String(x.next.dueAt).localeCompare(String(y.next.dueAt)));
  const daysTo = (t) => Math.max(0, Math.ceil((Date.parse(t) - Date.now()) / 864e5));
  const reachOf = (o) => {
    const url = /^https?:\/\//.test(o.contact || "") ? o.contact : "";
    const mail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.contact || "") ? o.contact : "";
    return url ? { href: url, label: /linkedin\.com/i.test(url) || /linkedin/i.test(o.channel) ? "Copy and open LinkedIn" : "Copy and open link", blank: true }
      : mail ? { href: `mailto:${mail}`, label: "Copy and open email" } : null;
  };
  // one at a time for nudges, like Ready to send: due now first, then coming up
  const dueRows = nudges.map((r) => S.sent.find((o) => o.id === r.id) || r);
  const nudgeRows = [...dueRows, ...sequence];
  S.nudgeIdx = Math.min(Math.max(0, S.nudgeIdx), nudgeRows.length - 1);
  const nOne = S.nudgeOne && nudgeRows.length > 1 ? nudgeRows[S.nudgeIdx] : null;
  const nudgeCard = (o) => {
    const d = dueById.get(o.id), nx = d?.next || o.next, key = `nudge:${o.id}`, open = S.askCard === key;
    const text = (d || o).nudge || "", go = text && reachOf(o), final = nx.step === nx.of;
    return html`<div class="due nudge ${d ? "" : "upcoming"}" data-row data-oid="${o.id}" data-ask-card="${key}" ${nOne && o.id === nOne.id ? raw('data-one="nudge"') : ""}>
      <div class="days"><b>${d ? d.daysSinceTouch ?? "?" : daysTo(nx.dueAt)}</b><span>${d ? "days quiet" : "days to go"}</span></div>
      <div style="min-width:0">
        <div><span class="who">${personLink(o)}</span> <span class="muted">${o.role ? `${o.role}, ` : ""}${o.jobId ? html`<a href="#" data-action="open-job" data-id="${o.jobId}">${o.company}</a>` : o.company} · ${channelLabel(o.channel)} · first note ${dayLabel(o.sentAt)}</span></div>
        <div class="chips" style="margin-top:6px">
          <span class="chip ${d ? "warn" : "outline"}">${final ? "Final nudge" : `Nudge ${nx.step} of ${nx.of}`} · ${d ? "due now" : `due ${dayLabel(nx.dueAt)}`}</span>
          ${o.status === "accepted" && html`<span class="chip">Accepted, no reply yet</span>`}
          ${o.followUps > 0 && html`<span class="chip">${plural(o.followUps, "nudge")} sent</span>`}
          ${o.applicationStatus && html`<span class="chip outline">Application: ${STATUS_LABEL[o.applicationStatus] || o.applicationStatus}</span>`}
        </div>
        ${d?.suggestion && html`<p class="sugg">${d.suggestion}</p>`}
        ${(d?.notAccepted || o.notAccepted) && html`<div class="try-else"><b>Not accepted yet. Try someone else at ${o.company}:</b>
          ${(o.backups || []).length ? html`<ul>${o.backups.map((b) => html`<li><a href="${b.url || `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${b.name} ${o.company}`)}`}" target="_blank" rel="noopener">${b.name}</a>${b.title ? html` <span class="muted">${b.title}</span>` : ""}${b.url ? "" : html` <span class="muted">(search)</span>`}</li>`)}</ul>`
            : html` <a href="https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${o.company} recruiter`)}" target="_blank" rel="noopener">Search ${o.company} on LinkedIn</a>`}</div>`}
        ${S.nudgeEdit === o.id ? html`<div class="draft-edit"><textarea class="input" data-nudge-edit="${o.id}" aria-label="Write the next nudge to ${o.person}">${text}</textarea>
            <div class="draft-edit-acts"><button type="button" class="btn sm primary" data-action="nudge-edit-save" data-id="${o.id}">Save</button><button type="button" class="btn sm" data-action="nudge-edit-cancel">Cancel</button><span class="muted">Nothing is sent. You send it yourself.</span></div></div>`
          : text ? html`<p class="draft-msg">${text}</p>` : html`<p class="muted no-link">No nudge drafted yet. Write one, or ask AI for a draft.</p>`}
        ${text && /linkedin/i.test(o.channel) && msgCount(text.trim().length)}
        ${text && S.nudgeEdit !== o.id && panelRow(o, "nudge")}
        <details class="sb-notes draft-notes"><summary>What you sent${o.followUps ? " so far" : ""}</summary><p>${o.message || "(no text saved)"}</p>${(o.nudgesSent || []).map((n) => html`<p><b>Nudge ${n.n}, ${dayLabel(n.at)}:</b> ${n.text || "(text not saved)"}</p>`)}</details>
      </div>
      <div class="acts">
        ${go && html`<a class="btn sm ${d ? "primary" : ""}" href="${go.href}" ${go.blank ? raw('target="_blank" rel="noopener"') : ""} data-action="copy" data-text="${text}" data-msg="Copied. Paste it into ${channelLabel(o.channel)}, then log it with I sent it.">${go.label}</a>`}
        ${text && html`<button class="btn sm ${d && !go ? "primary" : ""}" data-action="copy" data-text="${text}" data-msg="Copied. Paste it into ${channelLabel(o.channel)}.">Copy</button>`}
        <button class="btn sm" data-action="nudge-edit" data-id="${o.id}">${text ? "Edit" : "Write nudge"}</button>
        <button class="btn sm" data-action="out" data-id="${o.id}" data-followed="1" title="I sent ${o.person} this nudge">I sent it</button>
        <button class="btn sm ghost" data-action="out" data-id="${o.id}" data-status="no_reply" data-prev="${o.status}" data-msg="Dropped. It stays in Every touch as No reply." title="Stop following up with ${o.person}">Drop</button>
        <span class="acts-answered" role="group" aria-label="${o.person} answered"><span class="k">They answered:</span>
          ${o.status === "sent" && /linkedin/i.test(o.channel) && html`<button class="btn sm" data-action="out" data-id="${o.id}" data-status="accepted" data-prev="${o.status}" title="${o.person} accepted your connection request but has not replied">Accepted</button>`}
          <button class="btn sm" data-action="out" data-id="${o.id}" data-status="replied" data-prev="${o.status}" title="${o.person} wrote back">Replied</button>
          <button class="btn sm" data-action="out" data-id="${o.id}" data-status="meeting" data-prev="${o.status}" title="A meeting with ${o.person} is set">Meeting</button></span>
      </div>
      ${askOn() && html`<div class="out-ask"><button type="button" class="btn sm ghost" data-action="ask-card" data-key="${key}" data-toggle="1" aria-expanded="${String(open)}">${icon("spark")} Ask AI</button>${outQuick(key)}
        <div data-ask-slot>${open ? askPanel(key, null, true) : ""}</div></div>`}
    </div>`;
  };
  const f = S.outFilter;
  const shown = f === "all" ? list : list.filter((o) => o.status === f);
  const replied = list.filter((o) => o.status === "replied" || o.status === "meeting").length;
  const accepted = list.filter((o) => o.status === "accepted").length;
  const ready = [...sendable, ...held];
  S.outIdx = Math.min(Math.max(0, S.outIdx), ready.length - 1);
  const want = S.route.params.oid;
  if (S.outOne && want) { const i = ready.findIndex((o) => String(o.id) === String(want)); if (i >= 0) S.outIdx = i; }
  const one = S.outOne && ready.length > 1 ? ready[S.outIdx] : null;
  // the re-read advice is said once above the list (the MCP tools keep each draft's full suggestion)
  const stale = drafts.some((o) => (nag.get(o.id)?.daysSinceTouch ?? 0) > 14);
  const draftCard = (o) => {
        const n = nag.get(o.id); // set once the draft has waited long enough to nag
        const app = n?.applicationStatus || o.applicationStatus;
        // one move to send: copy the message and open the person's profile (or a new email to them)
        const url = /^https?:\/\//.test(o.contact || "") ? o.contact : "";
        const mail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.contact || "") ? o.contact : "";
        const go = url ? { href: url, label: /linkedin\.com/i.test(url) || /linkedin/i.test(o.channel) ? "Copy and open LinkedIn" : "Copy and open link", blank: true }
          : mail ? { href: `mailto:${mail}`, label: "Copy and open email" } : null;
        const lead = n?.waitingOn ? "" : "primary";
        const okey = `outreach:${o.id}`, open = S.askCard === okey;
        return html`<div class="due draft" data-row data-oid="${o.id}" data-ask-card="${okey}" ${o === one ? raw('data-one="out"') : ""}>
        <div style="min-width:0">
          <div><span class="who">${personLink(o, true)}</span> <span class="muted">${o.role ? `${o.role}, ` : ""}${o.jobId ? html`<a href="#" data-action="open-job" data-id="${o.jobId}">${o.company}</a>` : o.company} · ${channelLabel(o.channel)}${o.contact ? html` · ${/^https?:/.test(o.contact) ? html`<a href="${o.contact}" target="_blank" rel="noopener">open profile</a>` : o.contact} · <button type="button" class="linkish" data-action="contact-edit" data-id="${o.id}" data-person="${o.person}" data-contact="${o.contact}">edit</button>` : ""}</span></div>
          ${(n || app || o.windowHoursLeft != null) && html`<div class="chips" style="margin-top:6px">
            ${o.windowHoursLeft != null && html`<span class="chip warn">48-hour window: ${o.windowHoursLeft}h left</span>`}
            ${n && o.windowHoursLeft == null && html`<span class="chip">${plural(n.daysSinceTouch ?? 0, "day")} unsent</span>`}
            ${(o.saysApplying || n?.saysApplying) && html`<span class="chip warn">Says 'applying': you already applied</span>`}
            ${n?.waitingOn === "submit" && html`<span class="chip warn">Hold until the application is submitted</span>`}
            ${app && html`<span class="chip outline">Application: ${STATUS_LABEL[app] || app}</span>`}
          </div>`}
          ${!linkedinUrl(o) && html`<p class="no-link">${noProfile(o)}</p>`}
          ${S.outEdit === o.id ? html`<div class="draft-edit"><textarea class="input" data-out-edit="${o.id}" aria-label="Edit the message to ${o.person}">${o.message || ""}</textarea>
            <div class="draft-edit-acts"><button type="button" class="btn sm primary" data-action="out-edit-save" data-id="${o.id}">Save</button><button type="button" class="btn sm" data-action="out-edit-cancel">Cancel</button><span class="muted">Your edits teach Ask AI how you write.</span></div></div>`
            : html`<p class="draft-msg">${o.message}</p>`}
          ${/linkedin/i.test(o.channel) && msgCount(String(o.message || "").trim().length)}
          ${S.outEdit !== o.id && html`<div class="out-fb" role="group" aria-label="Your verdict on this message">
            <button type="button" class="btn sm ghost" data-action="out-fb" data-id="${o.id}" data-verdict="good" aria-pressed="${String(o.feedback?.verdict === "good")}" title="A good one: new drafts will be written more like it">Good</button>
            <button type="button" class="btn sm ghost" data-action="out-fb" data-id="${o.id}" data-verdict="not_quite" aria-pressed="${String(o.feedback?.verdict === "not_quite")}" title="Not quite right: new drafts will steer away from it">Not quite</button>
            ${S.outFb === o.id ? fbWhy(`data-out-fb="${o.id}"`, S.fbDraft?.[`out:${o.id}`] ?? o.feedback?.reason ?? "", `the message to ${o.person}`, html`<button type="button" class="btn sm primary" data-action="out-fb-reason" data-id="${o.id}">Save reason</button><button type="button" class="btn sm ghost" data-action="out-fb-close">Cancel</button>`)
              : o.feedback ? html`<span class="muted fb-said">${o.feedback.verdict === "good" ? "New drafts follow this one." : o.feedback.reason ? html`Not quite: ${o.feedback.reason}` : "New drafts steer away from this."}${o.feedback.verdict === "not_quite" ? html` <button type="button" class="linkish" data-action="out-fb-edit" data-id="${o.id}">${o.feedback.reason ? "Edit reason" : "Say why"}</button>` : ""}</span>` : ""}
          </div>`}
          ${S.outEdit !== o.id && panelRow(o, "message")}
        </div>
        <div class="acts">
          ${go && html`<a class="btn sm ${lead}" href="${go.href}" ${go.blank ? raw('target="_blank" rel="noopener"') : ""} data-action="copy" data-text="${o.message}" data-msg="Copied. Paste it into ${channelLabel(o.channel)}, then mark it sent.">${go.label}</a>`}
          <button class="btn sm ${go ? "" : lead}" data-action="copy" data-text="${o.message}" data-msg="Copied. Paste it into ${channelLabel(o.channel)}.">Copy</button>
          <button class="btn sm" data-action="out-edit" data-id="${o.id}">Edit</button>
          <button class="btn sm" data-action="out-sent" data-id="${o.id}">I sent it</button>
          <button class="btn sm" data-action="out" data-id="${o.id}" data-status="closed">Skip</button>
        </div>
        ${askOn() && html`<div class="out-ask"><button type="button" class="btn sm ghost" data-action="ask-card" data-key="${okey}" data-toggle="1" aria-expanded="${String(open)}">${icon("spark")} Ask AI</button>${outQuick(okey)}
          <div data-ask-slot>${open ? askPanel(okey, null, true) : ""}</div></div>`}
        ${o.notes && html`<details class="sb-notes draft-notes"><summary>Notes on this message</summary><p>${raw(linkedinLinks(o.notes))}</p></details>`}</div>`;
  };
  paint(id, html`
    <div class="head"><div><div class="eyebrow">Outreach</div>
      <h1 class="title">${drafts.length ? `${plural(drafts.length, "message")} ready to send` : nudges.length ? `${plural(nudges.length, "follow-up")} due` : "People, not portals"}</h1>
      <p class="lede">${list.length ? html`${plural(list.length, "person", "people")} contacted, ${accepted ? `${accepted} accepted, ` : ""}<em>${replied} replied</em>. A short note to the person hiring, then a few well-spaced nudges, outperforms another cold application.` : "Track the recruiters and hiring managers you reach out to, and when to nudge them."}</p>
    </div></div>
    ${unavailable ? html`<div class="empty"><h3>Outreach tracking is not on this server yet</h3><p>Update OpenApply to log touches and get follow-up reminders.</p></div>` : html`
    ${drafts.length > 0 && html`<div class="section" style="margin-top:0">
      <div class="section-head"><h2>Ready to send</h2><span class="aside">Copy, send it yourself, then mark it sent</span>
        ${askOn() && drafts.some((o) => !o.grade) && html`<button type="button" class="btn sm ghost" data-action="panel-grade-all" title="The voice panel scores every draft that has no grade yet">${S.gradingAll ? `Grading ${S.gradingAll}` : `Grade ${plural(drafts.filter((o) => !o.grade).length, "draft")}`}</button>`}
        ${ready.length > 1 && html`<div class="one-at-a-time" data-group="out">
          ${one && html`<button type="button" class="btn sm" data-action="out-step" data-d="-1" ${S.outIdx === 0 ? "disabled" : ""}>Previous</button>
          <span class="muted num" aria-live="polite">${S.outIdx + 1} of ${ready.length}</span>
          <button type="button" class="btn sm" data-action="out-step" data-d="1" ${S.outIdx === ready.length - 1 ? "disabled" : ""}>Next</button>`}
          <button type="button" class="btn sm ghost" data-action="out-one" aria-pressed="${String(!!S.outOne)}">Show one at a time</button>
        </div>`}</div>
      ${stale && html`<p class="ready-note">Some of these drafts are more than two weeks old. Re-read each one before you send it so any timing ("just applied") is still true, or skip it.</p>`}
      ${[sendable, held].map((group, i) => (one ? group.includes(one) : group.length > 0) && html`${i === 1 && html`<h3 class="ready-sub">Hold until the application is submitted</h3>`}
      <div class="due-list">${(one ? [one] : group).map(draftCard)}</div>`)}
    </div>`}
    ${parked.length > 0 && html`<div class="section" style="${drafts.length ? "" : "margin-top:0"}">
      <div class="section-head"><h2>On hold</h2><span class="aside">Parked with HOLD in the notes. Take HOLD out to move one up</span></div>
      <div class="due-list">${parked.map(draftCard)}</div>
    </div>`}
    ${lessonsSection()}
    ${closing.length > 0 && html`<div class="section" style="${drafts.length || parked.length ? "" : "margin-top:0"}">
      <div class="section-head"><h2>Roles that closed</h2><span class="aside">Close the outreach, or keep it open on purpose</span></div>
      <div class="due-list">${closing.map((o) => html`<div class="due draft" data-row data-oid="${o.id}">
        <div style="min-width:0">
          <div><span class="who">${personLink(o)}</span> <span class="muted">${o.role ? `${o.role}, ` : ""}${o.jobId ? html`<a href="#" data-action="open-job" data-id="${o.jobId}">${o.company}</a>` : o.company} · ${channelLabel(o.channel)} · ${o.status === "draft" ? "never sent" : `last touch ${ago(o.lastTouchAt || o.sentAt)}`}</span></div>
          ${o.suggestion && html`<p class="sugg">${o.suggestion}</p>`}
        </div>
        <div class="acts">
          <button class="btn sm" data-action="out" data-id="${o.id}" data-status="closed" data-msg="Closed.">Close</button>
        </div></div>`)}</div>
    </div>`}
    <div class="section" style="${drafts.length || parked.length || closing.length ? "" : "margin-top:0"}">
      <div class="section-head"><h2>Nudges</h2><span class="aside">Nudge 1 four days after the note, nudge 2 a week later, the last ten days after that. Then it closes as No reply.</span>
        ${nudgeRows.length > 1 && html`<div class="one-at-a-time" data-group="nudge">
          ${nOne && html`<button type="button" class="btn sm" data-action="out-step" data-group="nudge" data-d="-1" ${S.nudgeIdx === 0 ? "disabled" : ""}>Previous</button>
          <span class="muted num" aria-live="polite">${S.nudgeIdx + 1} of ${nudgeRows.length}</span>
          <button type="button" class="btn sm" data-action="out-step" data-group="nudge" data-d="1" ${S.nudgeIdx === nudgeRows.length - 1 ? "disabled" : ""}>Next</button>`}
          <button type="button" class="btn sm ghost" data-action="nudge-one" aria-pressed="${String(!!S.nudgeOne)}">Show one at a time</button>
        </div>`}</div>
      ${nudges.length || sequence.length || quietDone.length ? html`
        ${(nOne ? dueRows.includes(nOne) : dueRows.length > 0) && html`<h3 class="ready-sub">Due now</h3><div class="due-list">${(nOne ? [nOne] : dueRows).map(nudgeCard)}</div>`}
        ${quietDone.length > 0 && html`<h3 class="ready-sub">Every nudge sent, still quiet</h3><div class="due-list">${quietDone.map((o) => html`<div class="due" data-row data-oid="${o.id}">
          <div class="days"><b>${o.daysSinceTouch ?? "?"}</b><span>days</span></div>
          <div style="min-width:0"><div><span class="who">${personLink(o)}</span> <span class="muted">${o.company} · ${channelLabel(o.channel)} · ${plural(o.followUps, "nudge")} sent</span></div>
            ${o.suggestion && html`<p class="sugg">${o.suggestion}</p>`}</div>
          <div class="acts"><button class="btn sm primary" data-action="out" data-id="${o.id}" data-status="no_reply" data-prev="${o.status}" data-msg="Closed as No reply.">Close as no reply</button>
            <button class="btn sm" data-action="out" data-id="${o.id}" data-status="replied" data-prev="${o.status}">Replied</button></div></div>`)}</div>`}
        ${(nOne ? sequence.includes(nOne) : sequence.length > 0) && html`<h3 class="ready-sub">Coming up</h3><div class="due-list">${(nOne ? [nOne] : sequence).map(nudgeCard)}</div>`}`
        : html`<div class="empty compact"><p>Nobody is waiting on a nudge. ${list.length ? "Nice." : ""}</p>${!list.length ? askAgent("Find the hiring manager for my top 3 matches and draft a short note to each") : ""}</div>`}
    </div>
    <div class="section">
      <div class="section-head"><h2>Every touch</h2>
        <div class="seg" role="group" aria-label="Filter by status">${["all", ...OUT_STATUSES].map((s) => html`<button type="button" aria-pressed="${f === s}" data-action="out-filter" data-v="${s}">${s === "all" ? "All" : OUT_LABEL[s]}</button>`)}</div>
      </div>
      ${shown.length ? html`<div class="table">
        <div class="thead cols-out" aria-hidden="true"><span>Person</span><span>Company</span><span>Channel</span><span>Last touch</span><span>Status</span><span>Nudges</span><span class="right">Update</span></div>
        ${shown.map((o) => html`<div class="row cols-out static">
          <div class="c-main" style="min-width:0"><div class="role">${personLink(o)}</div><div class="sub">${o.role || "contact"}</div>
            ${o.notes && html`<p class="out-notes" id="on-${o.id}">${raw(linkedinLinks(o.notes))}</p><button type="button" class="linkish out-notes-more" data-action="out-notes" aria-expanded="false" aria-controls="on-${o.id}">Show more</button>`}
            <div class="m-line"><span>${o.company}</span><span>${channelLabel(o.channel)}</span><span>${short(o.lastTouchAt || o.sentAt)}</span>${status(o.status, OUT_LABEL)}</div></div>
          <div class="c-hide-m" style="min-width:0">${o.jobId ? html`<a href="#" data-action="open-job" data-id="${o.jobId}">${o.company}</a>` : o.company}</div>
          <div class="c-hide-m ink2">${channelLabel(o.channel)}</div>
          <div class="c-hide-m muted num" title="Sent ${o.sentAt}">${short(o.lastTouchAt || o.sentAt)}</div>
          <div class="c-hide-m">${status(o.status, OUT_LABEL)}</div>
          <div class="c-hide-m"><span class="ftally" title="${plural(o.followUps || 0, "follow-up")}">${[0, 1, 2].map((i) => html`<i class="${i < (o.followUps || 0) ? "on" : ""}"></i>`)}</span>
            ${o.next && html`<div class="muted ftally-next" title="${o.next.step === "close" ? "Closes as No reply if still quiet" : `Nudge ${o.next.step} of ${o.next.of}`}">${o.next.step === "close" ? "closes" : "next"} ${new Date(o.next.dueAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}${o.nudge ? html`<br>drafted` : ""}</div>`}</div>
          <div class="c-act" style="display:flex;gap:6px;justify-content:flex-end">
            <label class="sr" for="os-${o.id}">Status for ${o.person}</label>
            <select class="input" id="os-${o.id}" style="height:30px;font-size:12.5px" data-action="out-status" data-id="${o.id}" data-prev="${o.status}">${OUT_STATUSES.map((s) => html`<option value="${s}" ${s === o.status ? "selected" : ""}>${OUT_LABEL[s]}</option>`)}</select>
            <button class="btn sm" data-action="out" data-id="${o.id}" data-followed="1" aria-label="Log a follow-up to ${o.person}">Log follow-up</button>
          </div>
        </div>`)}
      </div>` : html`<div class="empty compact"><p>${list.length ? "No touches with this status." : "No outreach logged yet."}</p>${!list.length ? askAgent("Who is hiring for my top match? Draft a three-sentence note with one piece of proof") : ""}</div>`}
    </div>`}`);
  // a note that fits in its three lines needs no Show more
  $$(".out-notes").forEach((n) => { if (n.scrollHeight <= n.clientHeight + 1) n.nextElementSibling.hidden = true; });
  // #/outreach?oid=N (from the Scoreboard): select and scroll to that message
  // once: the link's job is done, so later re-renders (an action, the 5-second refresh, Next) stay where the user is
  if (want && id === S.renderId) {
    const i = rowsEls().findIndex((r) => r.dataset.oid === String(want));
    if (i >= 0) { S.sel = i; applySel(true); }
    delete S.route.params.oid;
    history.replaceState(null, "", "#/outreach");
  }
}

/** prev: the status before a status change. When given (and not a draft), the toast offers Undo, which sets it back. */
async function updateOutreach(id, body, msg, prev) {
  const undo = prev && prev !== "draft" && body.status && body.status !== prev
    ? { action: "Undo", ms: 8000, onAction: () => updateOutreach(id, { status: prev }, `Set back to ${OUT_LABEL[prev] || prev}.`) } : {};
  try { await post(`/api/outreach/${enc(id)}`, body); toast(msg, undo); } catch (e) { return toast(e.message, { err: true }); }
  await refreshGlobals();
  if (S.route.name === "outreach" || S.route.name === "scoreboard") await VIEWS[S.route.name]();
}

/** Drop the scoreboard's "name a person" nudge for a company row's applications, for good. Their statuses are untouched. */
async function dropNudge(jobIds) {
  try { for (const jobId of jobIds) await post(jobPath(jobId, "/drop-nudge")); } catch (e) { return toast(e.message, { err: true }); }
  toast("Dropped. No more nudges to name a person there.");
  await VIEWS[S.route.name]();
}

// ---------------------------------------------------------------------------
// Scoreboard: sends and conversations against the strategy (strategy.json). Read-only; actions live in Outreach.

let sbZone = "America/New_York"; // the strategy's zone, set from each scoreboard payload
const DAY_FMT = { weekday: "short", month: "short", day: "numeric" };
// a time with a zone is shown on its date in the strategy's zone; a plain date stays that date
const dayLabel = (d) => (!d ? "" : /(?:Z|[+-]\d{2}:?\d{2})$/.test(d)
  ? new Date(d).toLocaleDateString("en-US", { ...DAY_FMT, timeZone: sbZone })
  : new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", DAY_FMT));
const isoDays = (t) => String(t ?? "").replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (m) => dayLabel(m));
const countdown = (n) => (n === 0 ? "today" : n > 0 ? `in ${plural(n, "day")}` : `${plural(-n, "day")} ago`);
function meter(actual, target, tone = "") {
  const pct = target > 0 ? Math.min(100, Math.round((actual / target) * 100)) : 0;
  return html`<span class="sb-meter ${tone}" role="img" aria-label="${actual} of ${target}"><i style="width:${pct}%"></i></span>`;
}

/** No application (of any status, history included) and no outreach (drafts included): the scoreboard has nothing to count. */
async function nothingSent() {
  const [pipe, out] = await Promise.all([get("/api/pipeline").catch(() => null), get("/api/outreach").catch(() => null)]);
  return !!pipe && Array.isArray(out) && !(pipe.items || []).length && !out.length;
}
function scoreboardEmpty(sb) {
  const t = sb.week?.targets || {};
  return html`<div class="head"><div><div class="eyebrow">Scoreboard</div><h1 class="title">Nothing to count yet</h1></div></div>
    <div class="empty"><h3>Your week, counted</h3>
      <p>The scoreboard counts what goes out each week: warm asks (an introduction, a referral, someone you met), cold notes to people at companies, and applications you send. It never counts drafts or packs.</p>
      <p style="margin-top:10px">The weekly targets are ${plural(t.warmAsks ?? 4, "warm ask")} and ${plural(t.applications ?? 5, "application")}.
        ${sb.configExists ? html`Change them in <code>${sb.configPath}</code>.` : html`To change them, run <code>openapply scoreboard --init-config</code> once, then edit the targets in the strategy.json it writes.`}</p></div>`;
}

/** "Do next" shows this many 48-hour rows; the rest fold into "N more", soonest first. */
const SB_SHOWN = 5;
const pct = (n, d) => (d > 0 ? `${Math.round((n / d) * 100)}%` : "–");
/** The outcomes strip: what came back from everything that went in, in three lanes: warm (someone vouched), a cold note, no note. */
function outcomesSection(o, touches = []) {
  const bs = o.byStatus || {};
  const counts = [["Waiting", o.waiting], ["Interview", (bs.interview || 0)], ["Offer", bs.offer || 0], ["Rejected", bs.rejected || 0], ["Ghosted", bs.ghosted || 0], ["Withdrawn", bs.withdrawn || 0]].filter(([, n]) => n > 0);
  const lane = (k, g, s) => html`<div class="stat sb-stat sb-lane"><div class="k">${k}</div>
    <div class="v">${pct(g.interviews, g.applications)}<span class="of"> ${g.interviews} / ${g.applications}</span></div>
    ${meter(g.interviews, g.applications)}<div class="s">${s}</div></div>`;
  const note = o.note || { applications: 0, interviews: 0 };
  const coldAll = { applications: note.applications + o.cold.applications, interviews: note.interviews + o.cold.interviews };
  const ratio = o.warm.applications >= 3 && coldAll.applications && coldAll.interviews
    ? (o.warm.interviews / o.warm.applications) / (coldAll.interviews / coldAll.applications) : null;
  const OUTCOME = { sent: "waiting", replied: "replied", meeting: "reached a conversation", no_reply: "no reply", closed: "closed" };
  return html`<section class="section" aria-labelledby="sb-out">
    <div class="section-head"><h2 id="sb-out">Is it working</h2><span class="aside">All time, ${plural(o.applications, "application")} in${ratio && ratio >= 1.5 ? ` · warm reaches a conversation ${Math.round(ratio)}x as often` : ""}</span></div>
    <div class="stat-row five">
      ${o.warm.applications
        ? lane("Warm: reached a conversation", o.warm, `intro, referral or met in person · ${plural(o.warm.applications, "company", "companies")}`)
        : html`<div class="stat sb-stat sb-lane"><div class="k">Warm: reached a conversation</div><div class="v">–</div><div class="s">No intros logged yet. Log the ones you have had below.</div></div>`}
      ${lane("Cold note: reached a conversation", note, "a note to a stranger there within 48 hours")}
      ${lane("No note: reached a conversation", o.cold, "applied, nobody contacted")}
      <div class="stat sb-stat"><div class="k">Heard back</div><div class="v">${pct(o.answered, o.applications)}<span class="of"> ${o.answered} / ${o.applications}</span></div>${meter(o.answered, o.applications)}<div class="s">interview, offer or rejection</div></div>
      <div class="stat sb-stat"><div class="k">Ghosted</div><div class="v">${pct(bs.ghosted || 0, o.applications)}<span class="of"> ${bs.ghosted || 0} / ${o.applications}</span></div>${meter(bs.ghosted || 0, o.applications, "warn")}<div class="s">no answer after 3 weeks</div></div>
    </div>
    ${counts.length > 0 && html`<ul class="sb-counts" aria-label="Applications by status">${counts.map(([k, n]) => html`<li><b class="num">${n}</b><span>${k}</span></li>`)}</ul>`}
    <details class="sb-more sb-warm" id="sbWarm" ${S.warmOpen ? raw("open") : ""}>
      <summary>${touches.length ? `${plural(touches.length, "warm intro")} on record` : "Warm intros"} · log one</summary>
      <p class="muted sb-bench">Warm means someone vouched for you or you met the person: an introduction, a referral, a conversation at an event. A LinkedIn note to a stranger is a cold note, however fast it goes out. Past intros count too: give the date and what came of it.</p>
      <form id="warmForm" class="fgrid sb-warm-form" novalidate>
        <div class="f"><label for="wCompany">Company</label><input class="input" id="wCompany" name="company" required autocomplete="off"></div>
        <div class="f"><label for="wPerson">Person there</label><input class="input" id="wPerson" name="person" required autocomplete="off" placeholder="who you talked to"></div>
        <div class="f"><label for="wVia">Introduced by</label><input class="input" id="wVia" name="via" autocomplete="off" placeholder="optional"></div>
        <div class="f"><label for="wKind">How</label><select class="input" id="wKind" name="kind"><option value="intro">Introduction</option><option value="referral">Referral</option><option value="event">Met in person</option></select></div>
        <div class="f"><label for="wDate">When</label><input class="input" id="wDate" name="date" type="date" max="${new Date().toLocaleDateString("en-CA")}"></div>
        <div class="f"><label for="wOutcome">What came of it</label><select class="input" id="wOutcome" name="outcome"><option value="waiting">Still waiting</option><option value="replied">They replied</option><option value="conversation">Reached a conversation</option><option value="no_reply">Went nowhere</option></select></div>
        <div class="full"><button class="btn primary sm" type="submit">Log warm intro</button></div>
      </form>
      ${touches.length > 0 && html`<ul class="sb-weeks sb-warm-list">${touches.map((x) => html`<li>
        <span class="wk">${x.company}<span class="muted"> · ${x.person}</span></span>
        <span class="muted">${channelLabel(x.channel)} · ${dayLabel(x.date)}</span>
        <span class="muted">${x.notes || ""}</span>
        <span class="chip ${x.status === "meeting" ? "accent" : "outline"}">${OUTCOME[x.status] || x.status}</span></li>`)}</ul>`}
    </details>
  </section>`;
}

async function logWarmIntro(form) {
  const body = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()]).filter(([, v]) => v));
  if (!body.company || !body.person) return toast("Add the company and the person.", { err: true });
  try { await post("/api/intros", body); } catch (e) { return toast(e.message, { err: true }); }
  S.warmOpen = true;
  toast(`Logged the warm intro at ${body.company}.`);
  await VIEWS.scoreboard();
}

async function viewScoreboard() {
  const id = ++S.renderId;
  paint(id, skeleton(4));
  let sb;
  try { sb = await get("/api/scoreboard"); } catch (e) {
    if (e.status === 404) return paint(id, html`<div class="empty"><h3>This server does not have the scoreboard yet</h3><p>Restart <code>openapply ui</code> to load the scoreboard route (or start it if it is not running). It reads strategy.json and your outreach and applications.</p></div>`);
    return paint(id, errorState(e));
  }
  if (sb.timeZone) sbZone = sb.timeZone;
  if (await nothingSent()) return paint(id, scoreboardEmpty(sb));
  const w = sb.week;
  const t = w.targets;
  const under = [w.warmAsks < t.warmAsks && `${t.warmAsks - w.warmAsks} more warm ${t.warmAsks - w.warmAsks === 1 ? "ask" : "asks"}`,
    w.applications < t.applications && `${t.applications - w.applications} more ${t.applications - w.applications === 1 ? "application" : "applications"}`].filter(Boolean);
  const flags = sb.personFlags || [];
  const open = flags.filter((f) => f.state !== "sent_late");
  const late = flags.filter((f) => f.state === "sent_late");
  const fu = sb.followUpsDue || [];
  const g = sb.gate;
  const gateName = `${dayLabel(g.date)} gate`;
  const past = sb.weeks.filter((x) => !x.current).reverse();
  // the headline leads with what is urgent: an open 48-hour window outranks a weekly count that is already met
  const due = open.filter((f) => f.state === "due");
  const overdue = open.filter((f) => f.state === "overdue");
  const soonest = due.length ? Math.min(...due.map((f) => f.hoursLeft)) : null;
  const headline = open.length
    ? `Name a person at ${plural(open.length, "company", "companies")}${soonest !== null ? `, next window closes in ${plural(soonest, "hour")}` : ""}`
    : fu.length ? `${plural(fu.length, "follow-up")} due`
    : under.length ? `${under.join(" and ")} this week` : "This week is on target";
  const weekLine = under.length ? `This week: ${under.join(" and ")}.` : "This week's targets are met.";

  const stat = (k, a, target, s) => html`<div class="stat sb-stat ${target && a >= target ? "hot" : ""}">
    <div class="k">${k}</div><div class="v">${fmtN(a)}${target ? html`<span class="of"> / ${target}</span>` : ""}</div>
    ${target ? meter(a, target) : ""}<div class="s">${s}</div></div>`;

  // past the 48 hours, count in days: "12 days" reads at a glance, "301 hours" does not
  const elapsed = (h) => (h > 48 ? plural(Math.floor(h / 24), "day") : plural(h, "hour"));
  const outreachLink = (oid) => (oid ? `#/outreach?oid=${encodeURIComponent(oid)}` : "#/outreach");
  const flagCard = (f) => html`<div class="due sb-flag" data-state="${f.state}">
    <div class="days"><b>${f.state === "due" ? f.hoursLeft : f.hoursElapsed > 48 ? Math.floor(f.hoursElapsed / 24) : f.hoursElapsed}</b><span>${f.state === "due" ? "hours left" : f.hoursElapsed > 48 ? "days" : "hours"}</span></div>
    <div style="min-width:0">
      <div><span class="who">${f.company}</span> <span class="muted">${(f.titles || [f.title]).join(", ")} · applied ${dayLabel(f.submittedAt)}</span></div>
      <div class="chips" style="margin-top:6px">
        ${f.state === "due" ? html`<span class="chip outline">Name a person: window open</span>` : f.state === "overdue" ? html`<span class="chip warn">No person after ${elapsed(f.hoursElapsed)}</span>` : html`<span class="chip outline">Note went out after the window</span>`}
        ${f.draft && html`<span class="chip accent">Draft to ${f.draft.person} ready</span>`}
        ${f.heldDraft && html`<span class="chip">Draft to ${f.heldDraft.person} on hold</span>`}
      </div>
      <p class="sugg" ${!f.draft && !f.heldDraft && f.state !== "sent_late" ? raw("hidden") : ""}>${f.state === "sent_late" ? `${f.sentLate.person} was contacted ${dayLabel(f.sentLate.sentAt)}, after the 48 hours. Counted, nothing to do.`
        : f.draft ? `Send the ${channelLabel(f.draft.channel).replace(/(?<! note)$/, " note")} to ${f.draft.person}${f.state === "due" ? ` within ${plural(f.hoursLeft, "hour")}` : " today"}.`
        : f.heldDraft ? `The draft to ${f.heldDraft.person} waits until the ${f.heldDraft.title} application is submitted. Send it then, or name another person at ${f.company} now.`
        : ""}</p>
    </div>
    <div class="acts">${f.state !== "sent_late" && html`<a class="btn sm ${f.draft ? "primary" : ""}" href="${outreachLink(f.draft?.id ?? f.heldDraft?.id)}">${f.draft ? "Send in Outreach" : "Outreach"}</a>`}
      <button class="btn sm" data-action="open-job" data-id="${f.jobId}">Role</button>
      <button class="btn sm" data-action="drop-nudge" data-ids="${JSON.stringify(f.jobIds || [f.jobId])}" title="Stop this nudge. The applications stay as they are.">Drop</button></div>
  </div>`;

  const fuCard = (f) => html`<div class="due">
    <div class="days"><b>${f.daysSinceTouch}</b><span>days</span></div>
    <div style="min-width:0">
      <div><span class="who">${personLink(f)}</span> <span class="muted">${f.role ? `${f.role}, ` : ""}${f.company} · ${channelLabel(f.channel)} · due ${dayLabel(f.dueSince)}${f.followUps ? ` · ${plural(f.followUps, "nudge")} so far` : ""}</span></div>
      ${f.suggestion && html`<p class="sugg">${f.suggestion}</p>`}
      ${f.notes && html`<details class="sb-notes"><summary>Notes on this message</summary><p>${raw(linkedinLinks(f.notes))}</p></details>`}
    </div>
    <div class="acts"><a class="btn sm primary" href="${outreachLink(f.id)}">Follow up in Outreach</a>
      <button class="btn sm" data-action="out" data-id="${f.id}" data-status="no_reply" data-msg="Dropped. It stays in Every touch as No reply." title="Stop following up with ${f.person}">Drop</button></div>
  </div>`;

  const yes = (b, label) => html`<span class="sb-yn ${b ? "y" : ""}">${b ? icon("tick") : ""}<span>${label}</span></span>`;
  // Ask beside a card line: opens the card's Ask panel with a question to edit. Who is the first person on the path?
  const firstName = (p) => (String(p || "").match(/\b[A-Z][a-z]+\b/) || [])[0];
  const askCardBtn = (c, kind, prompt) => askOn() && html`<button type="button" class="btn sm ghost qa-btn" data-action="ask-card" data-kind="${kind}" data-key="strategy:${c.company}" data-ask="${prompt}" title="Ask about this">${icon("chat")} Ask</button>`;
  const coCard = (c) => html`<article class="card sb-co" data-ask-card="strategy:${c.company}" ${c.nextConversation ? raw('data-live="1"') : ""}>
    <header><h3>${c.company}</h3>${c.applicationStatus ? status(c.applicationStatus) : html`<span class="status"><span class="dot"></span>No application</span>`}</header>
    <p class="seat">${c.seat}</p>
    <div class="sb-yns">${c.inProcess ? yes(true, STAGE_LABEL[c.applicationStatus] ? `In process: ${STAGE_LABEL[c.applicationStatus]}` : "In process")
      : html`${yes(c.applied, c.applied ? `Applied${c.appliedAt ? ` ${dayLabel(c.appliedAt)}` : ""}` : "Not applied")}${yes(c.asked, c.asked ? "Asked" : "Not asked")}`}</div>
    <dl class="sb-facts">
      ${c.applicationTitle && html`<div><dt>On file</dt><dd>${c.applicationTitle}</dd></div>`}
      <div><dt>Person</dt><dd>${c.personNamed ? html`${c.personNamed.person}${c.personNamed.sent ? "" : html` <span class="muted">${c.personNamed.onHold ? "(draft on hold)" : "(draft, unsent)"}</span>`}` : html`<span class="muted">None named</span>`}</dd></div>
      <div><dt>Last touch</dt><dd>${c.lastTouch ? html`<span title="${c.lastTouch}">${dayLabel(c.lastTouch)}</span>` : html`<span class="muted">None</span>`}</dd></div>
    </dl>
    ${!c.closed && html`<p class="sb-next"><span class="k">Next${askCardBtn(c, "next", `What does the plan say about this next step: ${c.nextAction}`)}</span>${isoDays(c.nextAction)}</p>`}
    ${!c.closed && c.firstMove && c.firstMove !== c.nextAction && html`<p class="sb-path"><span class="k">Plan${askCardBtn(c, "plan", `What does the plan say about this move: ${c.firstMove}`)}</span>${c.firstMove}</p>`}
    ${c.path && html`<p class="sb-path"><span class="k">Path${askCardBtn(c, "path", firstName(c.path) ? `Who is ${firstName(c.path)} and how do I know them?` : "Who is on this path and how do I know them?")}</span>${c.path}</p>`}
    ${c.pathNote && html`<p class="sb-path sb-path-note muted">${c.pathNote}</p>`}
    <div data-ask-slot>${S.askCard === `strategy:${c.company}` ? askPanel(`strategy:${c.company}`, null, true) : ""}</div>
  </article>`;

  const progress = [["First conversations held", g.progress.firstConversations], ["Past a first screen", g.progress.pastFirstScreen], ["Warm asks", g.progress.warmAsks], ["Applications", g.progress.applications]];

  paint(id, html`
    <div class="head"><div>
      <div class="eyebrow">Scoreboard · Week ${w.week}, ${dayLabel(w.start)} to ${dayLabel(w.end)}</div>
      <h1 class="title">${headline}</h1>
      <p class="lede">${open.length || fu.length ? html`${weekLine}${overdue.length ? ` ${plural(overdue.length, "company", "companies")} already past 48 hours with nobody contacted.` : ""} ` : ""}<em>${g.liveProcesses ? `${plural(g.liveProcesses, "interview or offer", "interviews or offers")} with recent activity` : "No interview or offer with recent activity"}</em>${g.daysLeft > 0 ? `. ${plural(g.daysLeft, "day")} to the ${dayLabel(g.date)} check-in: ${g.threshold} or more means stay the course, fewer means widen the search.`
        : g.daysLeft === 0 ? `. The ${dayLabel(g.date)} check-in is today and needs ${g.threshold}: ${g.verdict === "hold" ? "stay the course" : "widen the search"}.`
        : html`. The ${dayLabel(g.date)} check-in passed ${plural(-g.daysLeft, "day")} ago (${g.verdict === "hold" ? "stay the course" : "widen the search"}). Set the next one in <code>strategy.json</code>.`}</p>
    </div></div>
    ${(sb.warnings || []).map((x) => html`<div class="stale" role="note">${icon("warn")}<div>${x}</div></div>`)}
    <section class="section" style="margin-top:0" aria-labelledby="sb-week">
      <div class="section-head"><h2 id="sb-week">This week</h2><span class="aside">${w.halved ? `Weekly targets cut in half: ${sb.halving.submittedByWeek1 ? `only ${plural(sb.halving.submittedByWeek1, "lead company", "lead companies")}` : "no lead company"} had an application in by the end of week 1, and ${sb.halving.threshold} were needed` : `Targets: ${t.warmAsks} warm asks, ${t.applications} applications`}</span></div>
      <div class="stat-row five">
        ${stat("Warm asks sent", w.warmAsks, t.warmAsks, "intro, referral or met in person")}
        ${stat("Cold notes sent", w.notes ?? 0, 0, "each to a different person there")}
        ${stat("Applications sent", w.applications, t.applications, "target: a person within 48 hours")}
        ${stat("First conversations", w.firstConversations, 0, `${w.firstConversations - w.firstConversationsBooked} held, ${w.firstConversationsBooked} booked`)}
        ${stat("Rounds passed", w.roundsPassed, 0, w.possibleRounds ? `${plural(w.possibleRounds, "possible next round")}, not logged` : "logged rounds only")}
      </div>
      <p class="muted sb-bench">A round counts only once it is recorded, never guessed from interview dates. When you pass a round, tell your agent, for example "I passed round 2 at [company]".</p>
      ${past.length > 0 && html`<ul class="sb-weeks">${past.map((x) => html`<li>
        <span class="wk">Week ${x.week}<span class="muted"> · ${dayLabel(x.start)}</span></span>
        <span class="num">${x.warmAsks}/${x.targets.warmAsks} warm asks</span><span class="num">${plural(x.notes ?? 0, "cold note")}</span><span class="num">${x.applications}/${x.targets.applications} applications</span>
        <span class="num">${plural(x.firstConversations, "conversation")}</span>
        <span class="chip ${x.slipped ? "outline" : "accent"}">${x.slipped ? "Under target" : "On target"}</span></li>`)}</ul>`}
    </section>
    ${sb.outcomes && (sb.outcomes.applications > 0 || sb.outcomes.warm.applications > 0) && outcomesSection(sb.outcomes, sb.warmTouches || [])}
    <section class="section" aria-labelledby="sb-do">
      <div class="section-head"><h2 id="sb-do">Do next</h2><span class="aside">${open.length || fu.length ? `${plural(open.length, "company", "companies")} without a person, ${plural(fu.length, "follow-up")} due` : ""}</span></div>
      ${open.length || fu.length ? html`<div class="due-list">${fu.map(fuCard)}${open.slice(0, SB_SHOWN).map(flagCard)}</div>
        ${open.length > SB_SHOWN && html`<details class="sb-more"><summary>${plural(open.length - SB_SHOWN, "more company", "more companies")} without a person: ${open.slice(SB_SHOWN).map((f) => f.company).join(", ")}</summary>
          <div class="due-list">${open.slice(SB_SHOWN).map(flagCard)}</div></details>`}`
        : html`<div class="empty compact"><p>Every application has a person on it and nobody is waiting on a nudge.</p></div>`}
      ${late.length > 0 && html`<details class="sb-late"><summary>Late but done: ${late.map((f) => f.company).join(", ")}</summary>
        <ul>${late.map((f) => html`<li>${f.company}: ${f.sentLate.person} contacted ${dayLabel(f.sentLate.sentAt)}, after the 48 hours (applied ${dayLabel(f.submittedAt)}).</li>`)}</ul></details>`}
    </section>
    <section class="section" aria-labelledby="sb-five">
      <div class="section-head"><h2 id="sb-five">${sb.companies.length === 5 ? "The five" : "Lead companies"}</h2><span class="aside">${sb.companies.length ? `${sb.companies.filter((c) => !c.closed && (c.applied || c.asked)).length} of ${sb.companies.length} applied or asked${sb.slotsOpen ? ` · ${plural(sb.slotsOpen, "slot")} open` : ""}` : ""}</span></div>
      ${sb.companies.length ? html`<div class="sb-five">${sb.companies.map(coCard)}</div>` : html`<div class="empty compact"><p>No lead companies yet. List them in strategy.json.</p></div>`}
      ${(sb.bench || []).length > 0 && html`<p class="muted sb-bench">Also watched for the 48-hour rule: ${sb.bench.join(", ")}</p>`}
    </section>
    <section class="section sb-end" aria-labelledby="sb-miles">
      <div>
        <div class="section-head"><h2 id="sb-miles">Milestones</h2><span class="aside">${dayLabel(sb.today)}</span></div>
        ${!sb.milestones.length ? html`<div class="empty compact"><p>No milestones yet. List them in strategy.json.</p></div>` : ""}
        <ol class="sb-miles">${sb.milestones.map((m) => html`<li data-state="${m.state}" class="${m.gate ? "gate" : ""}">
          <div class="when"><b>${countdown(m.daysLeft)}</b><span>${dayLabel(m.date)}</span></div>
          <div style="min-width:0"><div class="t">${m.title}${m.gate ? html` <span class="chip outline">Gate</span>` : ""}</div><div class="d">${m.doneMeans}</div></div>
        </li>`)}</ol>
      </div>
      <section class="card sb-gate" data-v="${g.verdict}" aria-labelledby="sb-gate-h">
        <div class="k" id="sb-gate-h">${gateName} · ${countdown(g.daysLeft)}</div>
        <div class="v">${g.verdict === "hold" ? "Hold" : "Widen"}</div>
        <div class="s">${g.reached ? "" : "If it were today: "}${plural(g.liveProcesses, "live process", "live processes")}; hold needs ${g.threshold}.</div>
        <div class="sb-dots" aria-hidden="true">${Array.from({ length: Math.max(g.threshold, g.liveProcesses) }, (_, i) => html`<i class="${i < g.liveProcesses ? "on" : ""}"></i>`)}</div>
        <p class="act">${g.action}</p>
        ${g.note && html`<p class="note">${g.note}</p>`}
        ${sb.totals?.possibleRounds > 0 && html`<p class="note">${plural(sb.totals.possibleRounds, "held conversation")} after a first may be a next round. If one was, tell your agent "I passed round 2 at [company]".</p>`}
        <ul class="sb-prog">${progress.map(([k, p]) => html`<li><span>${k}</span><span class="num">${p.actual} / ${p.target}</span>${meter(p.actual, p.target)}</li>`)}</ul>
        ${sb.liveProcesses.length > 0 && html`<p class="live">Live: ${sb.liveProcesses.map((p) => `${p.company} (${STAGE_LABEL[p.status] || p.status})`).join(", ")}</p>`}
      </section>
    </section>`);
}

// ---------------------------------------------------------------------------
// Profile

const EEO_OPTS = {
  gender: ["Decline to self-identify", "Female", "Male", "Non-binary"],
  race: ["Decline to self-identify", "American Indian or Alaska Native", "Asian", "Black or African American", "Native Hawaiian or Other Pacific Islander", "White", "Two or more races"],
  hispanic: ["Decline to self-identify", "Yes", "No"],
  veteran: ["Decline to self-identify", "I am not a protected veteran", "I identify as one or more of the classifications of protected veteran"],
  disability: ["Decline to self-identify", "Yes, I have a disability (or previously had one)", "No, I do not have a disability"],
};
const EEO_LABEL = { gender: "Gender", race: "Race", hispanic: "Hispanic or Latino", veteran: "Veteran status", disability: "Disability status" };
// The fill engine's option match (src/apply/fieldmap.ts bestOption), so the page shows the option a form would get.
const fmNorm = (s) => String(s).toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const FM_STOP = new Set(["a", "an", "the", "you", "your", "are", "is", "do", "to", "of", "in", "for", "or", "and", "if", "any", "this", "that", "with", "on", "at", "we", "our", "us", "please", "be", "have", "will", "what"]);
const FM_NEG = /\b(no|not|dont|don t|do not|wont|will not|cannot|cant|never|n t)\b/;
const FM_DECLINE = /decline|prefer not|(dont|do not) (wish|want)|not wish|choose not|rather not|not to (say|answer|disclose|self|specify)|no answer/;
function fmSimilarity(a, b) {
  const na = fmNorm(a), nb = fmNorm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if ((na.length >= 8 && nb.includes(na)) || (nb.length >= 8 && na.includes(nb))) return 0.9;
  const tok = (s) => new Set(fmNorm(s).split(" ").filter((t) => t && !FM_STOP.has(t)));
  const ta = tok(a), tb = tok(b);
  if (!ta.size || !tb.size) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return hit / Math.max(ta.size, tb.size);
}
function fmOption(options, value) {
  const v = fmNorm(value);
  if (!v) return undefined;
  const yn = /^(yes|y|true)$/.test(v) ? true : /^(no|n|false)$/.test(v) ? false : null;
  if (yn !== null) {
    const n = options.map(fmNorm);
    const lead = n.findIndex((o) => (yn ? /^yes\b/ : /^no\b/).test(o));
    if (lead >= 0) return options[lead];
    const cands = options.filter((_, i) => !FM_DECLINE.test(n[i]) && FM_NEG.test(n[i]) !== yn);
    return cands.length === 1 ? cands[0] : undefined;
  }
  let best, score = 0.5;
  for (const o of options) {
    const no = fmNorm(o);
    let s = fmSimilarity(o, value);
    if (no && (no.startsWith(v) || v.startsWith(no))) s = Math.max(s, 0.85);
    if (s > score) { best = o; score = s; }
  }
  return best;
}
/** EEO select options: the stored value ("Man|Male") stays the selected option's value, shown as the option it matches, else as its first alternate. */
function eeoOptions(k, stored) {
  const opts = EEO_OPTS[k];
  if (!stored) return opts.map((o, i) => ({ label: o, value: o, on: i === 0 }));
  const hit = stored.split("|").map((v) => fmOption(opts, v.trim())).find(Boolean);
  const list = hit ? opts : [stored.split("|")[0].trim(), ...opts];
  return list.map((o, i) => (hit ? o === hit : i === 0) ? { label: o, value: stored, on: true } : { label: o, value: o, on: false });
}

/** Region presets (mirror src/regions.ts): a checked region's countries count as target locations. */
const REGION_OPTS = [
  ["europe", "Europe"], ["north-america", "North America"], ["latin-america", "Latin America"],
  ["asean", "Southeast Asia (ASEAN)"], ["asia", "Asia (East & South)"], ["middle-east", "Middle East"],
  ["africa", "Africa"], ["oceania", "Oceania (ANZ)"],
];

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Ask this browser for a push subscription with the server's VAPID key. Throws a plain reason the user can act on. */
async function ensurePushSubscription(publicKey) {
  if (!pushSupported()) throw new Error("Push needs this page over https (Tailscale) in a browser that supports it.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser, then try again.");
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
}

async function viewSettings() {
  const id = ++S.renderId;
  paint(id, skeleton(3));
  let s, p;
  try { [s, p] = await Promise.all([get("/api/settings"), get("/api/push")]); } catch (e) { return paint(id, errorState(e)); }
  const mode = s?.applyMode === "direct" ? "direct" : "all";
  const row = ([val, label, on]) => html`<input type="radio" id="am-${val}" name="applyMode" value="${val}" ${on ? "checked" : ""}><label for="am-${val}">${label}</label>`;
  const prow = ([val, label, on]) => html`<input type="radio" id="pu-${val}" name="pushEnabled" value="${val}" ${on ? "checked" : ""}><label for="pu-${val}">${label}</label>`;
  const pushOn = p?.enabled === true;
  const canPush = pushSupported();
  paint(id, html`
    <div class="head"><div><div class="eyebrow">Settings</div><h1 class="title">How OpenApply applies</h1>
      <p class="lede">Direct forms are the employer's own application page (Greenhouse, Lever, Ashby and the generic filler). Easy Apply is a site-hosted wizard, like LinkedIn's.</p></div></div>
    <section class="card panel">
      <h3>Application forms</h3>
      <p class="help">Saved to <code>ask.json</code> on this machine. It changes what OpenApply fills; it never sends anything.</p>
      <span class="lbl" id="lb-apply">Which forms to fill</span>
      <div class="tri" role="radiogroup" aria-labelledby="lb-apply" data-path="applyMode">
        ${[["direct", "Direct forms only", mode === "direct"], ["all", "Allow Easy Apply too", mode === "all"]].map(row)}
      </div>
      <ul class="help">
        <li><b>Direct forms only</b> — fill the employer's own application form; skip LinkedIn Easy Apply and any other site-hosted wizard everywhere.</li>
        <li><b>Allow Easy Apply too</b> — also fill LinkedIn's Easy Apply wizard (you still click its final Submit yourself).</li>
      </ul>
      <p class="hint" id="settings-msg" role="status" hidden></p>
    </section>
    <section class="card panel">
      <h3>Phone notifications</h3>
      <p class="help">When a run stops and needs you — a CAPTCHA to clear, a form to review — OpenApply pushes your phone. Saved to <code>ask.json</code>; nothing is sent until a run actually needs you.</p>
      <span class="lbl" id="lb-push">Push to my phone</span>
      <div class="tri" role="radiogroup" aria-labelledby="lb-push" data-path="pushEnabled">
        ${[["on", "On", pushOn], ["off", "Off", !pushOn]].map(prow)}
      </div>
      <ul class="help">
        <li>Needs this page open over <b>https on your Tailnet</b> (for example <code>tailscale serve</code>) and added to your home screen — a browser only allows notifications in a secure context.</li>
        <li>${p?.subscriptions ? html`<b>${plural(p.subscriptions, "device", "devices")}</b> subscribed.` : "No device is subscribed yet."}${canPush ? "" : " This browser can't subscribe here."}</li>
      </ul>
      <div class="chips">
        <button type="button" class="btn sm" data-action="push-test" ${p?.subscriptions ? "" : "disabled"}>Send a test</button>
      </div>
      <p class="hint" id="push-msg" role="status" hidden></p>
    </section>`);
  $('.tri[data-path="applyMode"]', view)?.addEventListener("change", async (e) => {
    const msg = $("#settings-msg");
    try {
      await api("PUT", "/api/settings", { applyMode: e.target.value });
      if (msg) { msg.textContent = e.target.value === "direct" ? "Saved. Easy Apply is off." : "Saved. Easy Apply is allowed."; msg.hidden = false; }
    } catch (err) {
      if (msg) { msg.textContent = err.message; msg.hidden = false; }
    }
  });
  $('.tri[data-path="pushEnabled"]', view)?.addEventListener("change", async (e) => {
    const msg = $("#push-msg");
    const say = (text, err) => { if (msg) { msg.textContent = text; msg.hidden = false; msg.classList.toggle("bad", !!err); } };
    if (e.target.value === "on") {
      try {
        const local = await ensurePushSubscription(p?.publicKey);
        await api("POST", "/api/push/subscribe", { subscription: local.toJSON(), label: (navigator.platform || "").slice(0, 40) });
        await api("PUT", "/api/push", { enabled: true });
        await viewSettings();
      } catch (err) {
        // The setting is not on after all: put the radios back.
        $$('.tri[data-path="pushEnabled"] input', view).forEach((r) => { r.checked = r.value === "off"; });
        say(err.message, true);
      }
      return;
    }
    try {
      await api("PUT", "/api/push", { enabled: false });
      const reg = await navigator.serviceWorker.getRegistration?.();
      const local = await reg?.pushManager.getSubscription();
      if (local) { await api("POST", "/api/push/unsubscribe", { endpoint: local.endpoint }).catch(() => {}); await local.unsubscribe().catch(() => {}); }
      await viewSettings();
    } catch (err) { say(err.message, true); }
  });
}

/** The revisit list: challenges a run met and left for the user to clear (src/captchas.ts). OpenApply never solves one. */
const CAPTCHA_KIND = { recaptcha: "reCAPTCHA", hcaptcha: "hCaptcha", turnstile: "Cloudflare Turnstile", cloudflare: "Cloudflare", other: "Bot check" };
const captchaKind = (k) => CAPTCHA_KIND[k] || human(k || "other");

async function viewCaptchas() {
  const id = ++S.renderId;
  paint(id, skeleton(3));
  let d;
  try { d = await get("/api/captchas?status=pending"); } catch (e) { return paint(id, errorState(e)); }
  S.captchaPending = d?.pending || 0;
  const rows = d?.captchas || [];
  const card = (r) => html`<section class="card panel" data-cap="${r.jobId}">
    <div class="section-head" style="margin-top:0">
      <div style="min-width:0">
        <div class="eyebrow">${captchaKind(r.kind)}${r.ats ? ` · ${r.ats}` : ""}</div>
        <h3 style="margin:2px 0 0">${r.title || "Application"}</h3>
        <p class="muted" style="margin:2px 0 0">${r.company || "Unknown company"} · seen ${ago(r.lastSeen)}${r.attempts > 1 ? ` · ${plural(r.attempts, "try", "tries")}` : ""}</p>
      </div>
      <span class="chip warn">${icon("warn")} Waiting</span>
    </div>
    <div class="chips" style="margin-top:12px">
      <button type="button" class="btn sm primary" data-action="cap-solve" data-id="${r.jobId}">Solve on this phone</button>
      <button type="button" class="btn sm" data-action="cap-reopen" data-id="${r.jobId}">Reopen the form</button>
      <button type="button" class="btn sm" data-action="cap-solved" data-id="${r.jobId}">${icon("ok")} I cleared it</button>
      <button type="button" class="btn sm ghost" data-action="cap-skip" data-id="${r.jobId}">Skip</button>
      ${r.url && html`<a class="btn sm ghost" href="${r.url}" target="_blank" rel="noopener">Open the page ${icon("ext")}</a>`}
    </div>
    <p class="hint" data-cap-msg role="status" hidden></p>
    <div class="solver" data-solver data-id="${r.jobId}" hidden></div>
  </section>`;
  paint(id, html`
    <div class="head"><div><div class="eyebrow">Captchas</div><h1 class="title">Challenges to clear yourself</h1>
      <p class="lede">A bot check or login wall stopped a run and left the browser open. OpenApply never answers one for you — but you can clear it from your phone: tap where you would click on your Mac (or drag the slider, or type the text) and those exact taps are replayed in the Mac's browser. Reopen the form here, solve it on the phone, then mark it cleared so the application moves on.</p></div></div>
    ${rows.length ? html`<div class="stack">${rows.map(card)}</div>`
      : html`<div class="empty"><h3>Nothing waiting</h3><p>When a CAPTCHA, login wall or bot check stops a run, it lands here so you can come back and clear it yourself.</p></div>`}`);
}

// ---- solve a challenge from the phone (src/apply/remote-solve.ts) ----
// The Mac's browser is screenshotted and shown here as a picture. A tap becomes a click at the same page coordinate,
// a drag becomes a slider drag, typed text is typed into the machine — all replayed in the browser on the Mac. The
// user makes every move; OpenApply only relays it. A pointer that moves less than this is a tap, not a drag.
const SOLVE_TAP_PX = 8;
const solverHost = (a) => { const card = a.closest("[data-cap]"); return card ? $("[data-solver]", card) : null; };
const shotSrc = (c) => `data:${c.mediaType || "image/jpeg"};base64,${c.image}`;

function solverMarkup(jobId, c) {
  const vw = c.viewport?.width || 1, vh = c.viewport?.height || 1;
  // The picture is the challenge alone, shot from the Mac; `crop` is where it sits in the viewport, so a tap on the
  // picture maps back to a page coordinate. data-c* carries that region to wireSolver.
  const crop = c.crop || { x: 0, y: 0, width: vw, height: vh };
  return html`<div class="solve" data-solve-body data-id="${jobId}"
      data-cx="${crop.x}" data-cy="${crop.y}" data-cw="${crop.width}" data-ch="${crop.height}">
    <div class="solve-hero">
      <div class="solve-lede">
        <div class="eyebrow">Solve on your Mac</div>
        <p class="hint">${c.hint || "Tap where you would click on your Mac."}</p>
      </div>
      <button type="button" class="btn sm ghost" data-action="cap-solve-close" data-id="${jobId}">Close</button>
    </div>
    <div class="solve-stage">
      <img class="solve-shot" src="${shotSrc(c)}" alt="The challenge from your Mac's browser; tap the pictures it asks for" draggable="false">
    </div>
    ${c.mode === "text" ? html`<div class="solve-row">
      <input class="input" data-solve-input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type the answer shown">
      <button type="button" class="btn sm primary" data-action="cap-solve-text" data-id="${jobId}">Send answer</button>
    </div>` : ""}
    <div class="chips">
      ${c.mode === "text" ? "" : html`<button type="button" class="btn sm primary" data-action="cap-solve-verify" data-id="${jobId}">Verify</button>`}
      <button type="button" class="btn sm ghost" data-action="cap-solve-refresh" data-id="${jobId}">Refresh image</button>
      <span class="muted solve-status" data-solve-status role="status"></span>
    </div>
  </div>`;
}

/** Fetch the challenge from the Mac and paint the solver into the card. */
async function mountSolver(host, jobId) {
  const body = $("[data-solve-body]", host);
  if (body) { body.dataset.busy = "1"; const s = $("[data-solve-status]", host); if (s) s.textContent = "Loading the challenge from your Mac…"; }
  else host.innerHTML = html`<p class="hint">Loading the challenge from your Mac…</p>`;
  let c;
  try { c = (await get(`/api/captchas/${enc(jobId)}/challenge`))?.challenge; }
  catch (e) {
    host.innerHTML = html`<p class="hint bad">${e.message}</p>
      <div class="chips" style="margin-top:8px">
        <button type="button" class="btn sm" data-action="cap-reopen" data-id="${jobId}">Reopen the form</button>
        <button type="button" class="btn sm ghost" data-action="cap-solve" data-id="${jobId}">Try again</button>
      </div>`;
    return;
  }
  if (!c) { host.innerHTML = html`<p class="hint">Nothing to solve right now.</p>`; return; }
  host.innerHTML = solverMarkup(jobId, c);
  wireSolver(host, jobId);
}

/** Turn a pointer on the picture into a click or a drag, in viewport CSS px. */
function wireSolver(host, jobId) {
  const body = $("[data-solve-body]", host);
  const img = body && $(".solve-shot", host);
  if (!body || !img) return;
  const cx = Number(body.dataset.cx) || 0, cy = Number(body.dataset.cy) || 0;
  const cw = Number(body.dataset.cw) || 1, ch = Number(body.dataset.ch) || 1;
  const clamp01 = (n) => Math.min(1, Math.max(0, n));
  const at = (ev) => {
    const r = img.getBoundingClientRect();
    const fx = r.width ? clamp01((ev.clientX - r.left) / r.width) : 0;
    const fy = r.height ? clamp01((ev.clientY - r.top) / r.height) : 0;
    return { x: Math.round(cx + fx * cw), y: Math.round(cy + fy * ch) };
  };
  let start = null;
  img.addEventListener("pointerdown", (ev) => {
    if (body.dataset.busy === "1") return;
    start = at(ev);
    try { img.setPointerCapture(ev.pointerId); } catch { /* older Safari */ }
    ev.preventDefault();
  });
  img.addEventListener("pointerup", async (ev) => {
    if (!start || body.dataset.busy === "1") { start = null; return; }
    const from = start; start = null;
    const to = at(ev);
    const action = Math.hypot(to.x - from.x, to.y - from.y) < SOLVE_TAP_PX
      ? { kind: "click", x: from.x, y: from.y }
      : { kind: "drag", x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    await sendSolve(host, jobId, [action]);
  });
  img.addEventListener("pointercancel", () => { start = null; });
}

/** Send one round of actions and repaint with whatever the Mac's browser shows next. */
async function sendSolve(host, jobId, actions) {
  const body = $("[data-solve-body]", host);
  const status = $("[data-solve-status]", host);
  if (body) body.dataset.busy = "1";
  if (status) { status.textContent = "Sending to your Mac…"; status.classList.remove("bad"); }
  let r;
  try { r = await post(`/api/captchas/${enc(jobId)}/solve`, { actions }); }
  catch (e) { if (status) { status.textContent = e.message; status.classList.add("bad"); } if (body) body.dataset.busy = ""; return; }
  if (r?.cleared) { toast("Cleared. The challenge is gone."); await refreshGlobals(); await VIEWS.captchas(); return; }
  await mountSolver(host, jobId);
}

async function viewProfile() {
  const id = ++S.renderId;
  paint(id, skeleton(4));
  let d;
  try { d = await get("/api/profile"); } catch (e) { return paint(id, errorState(e)); }
  S.profileData = d;
  S.ask.config = S.demo ? null : await get("/api/ask/config").catch(() => null);
  S.profileDirty = false;
  const p = d?.profile || {};
  const t = p.targets || {};
  const missing = d?.status?.missing || [];
  const text = (path, label, v, o = {}) => html`<div class="f ${o.full ? "full" : ""}"><label for="pf-${path}">${label}</label>
    <input class="input" id="pf-${path}" type="${o.type || "text"}" data-path="${path}" data-kind="${o.type === "number" ? "num" : o.opt ? "opt" : "text"}" value="${v ?? ""}" ${o.ph ? raw(`placeholder="${esc(o.ph)}"`) : ""} autocomplete="${o.ac || "off"}">
    ${o.hint && html`<span class="hint">${o.hint}</span>`}</div>`;
  const tri = (path, label, v) => html`<div class="f"><span class="lbl" id="lb-${path}">${label}</span>
    <div class="tri" role="radiogroup" aria-labelledby="lb-${path}" data-path="${path}" data-kind="tri">
      ${[["yes", "Yes", v === true], ["no", "No", v === false], ["", "Not set", v == null]].map(([val, l, on]) => html`<input type="radio" id="pf-${path}-${val || "unset"}" name="${path}" value="${val}" ${on ? "checked" : ""}><label for="pf-${path}-${val || "unset"}">${l}</label>`)}
    </div></div>`;
  const tags = (path, label, arr, hint) => html`<div class="f full"><span class="lbl" id="lb-${path}">${label}</span>
    <div class="tags" data-path="${path}" data-kind="tags" data-values="${JSON.stringify(arr || [])}" aria-labelledby="lb-${path}">
      ${(arr || []).map((x) => tagChip(x))}<input aria-label="Add to ${label}" placeholder="${(arr || []).length ? "" : "Type and press Enter"}">
    </div>${hint && html`<span class="hint">${hint}</span>`}</div>`;

  paint(id, html`
    <div class="head"><div><div class="eyebrow">Profile</div><h1 class="title">${[p.preferredName || p.firstName, p.lastName].filter(Boolean).join(" ") || "Your profile"}</h1>
      <p class="lede">What your agent puts on every form, and what it looks for. Your agent reads this; you have the final say.</p>
      ${missing.length > 0 && html`<div class="profile-missing"><span class="chip warn">Missing</span>${missing.map((m) => MISSING_FIELD[m] ? html`<button type="button" class="chip" data-action="jump-field" data-target="${MISSING_FIELD[m][1]}">${MISSING_FIELD[m][0]}</button>` : html`<span class="chip">${human(m)}</span>`)}</div>`}
    </div></div>
    <div class="profile">
      <form id="profileForm" novalidate>
        <fieldset class="fs"><legend>Contact</legend><p class="help">Used verbatim on applications.</p>
          <div class="fgrid">
            ${text("firstName", "First name", p.firstName, { ac: "given-name" })}${text("lastName", "Last name", p.lastName, { ac: "family-name" })}
            ${text("email", "Email", p.email, { type: "email", ac: "email" })}${text("phone", "Phone", p.phone, { type: "tel", ac: "tel" })}
            ${text("location", "Location", p.location, { ph: "City, region, country", hint: "Written exactly as you want it on forms." })}${text("pronouns", "Pronouns", p.pronouns, { ph: "Optional" })}
            ${text("preferredName", "Preferred first name", p.preferredName, { opt: true, ph: "Optional", hint: "Used when a form asks what to call you. Forms still get your legal first name." })}
          </div></fieldset>
        <fieldset class="fs"><legend>Home address</legend><p class="help">Only used when a form asks for it.</p>
          <div class="fgrid">${text("address.street", "Street", p.address?.street, { opt: true, full: true, ac: "street-address" })}
            ${text("address.city", "City", p.address?.city, { opt: true, ac: "address-level2" })}${text("address.state", "State", p.address?.state, { opt: true, ac: "address-level1" })}
            ${text("address.zip", "ZIP code", p.address?.zip, { opt: true, ac: "postal-code" })}</div></fieldset>
        <fieldset class="fs"><legend>Links</legend><p class="help">Only links you add here are ever used.</p>
          <div class="fgrid">${text("linkedin", "LinkedIn", p.linkedin, { type: "url", full: true })}${text("github", "GitHub", p.github, { type: "url" })}${text("website", "Website or portfolio", p.website, { type: "url" })}</div></fieldset>
        <fieldset class="fs"><legend>Work authorization</legend><p class="help">Asked on nearly every US form. Leave unset and your agent will stop and ask.</p>
          <div class="fgrid">${tri("workAuthorizedUS", "Authorized to work in the US", p.workAuthorizedUS)}${tri("needsSponsorship", "Needs visa sponsorship", p.needsSponsorship)}${tri("willingToRelocate", "Willing to relocate", p.willingToRelocate)}
            ${tri("nonCompete", "Bound by a non-compete", p.nonCompete)}${tri("relativesAtEmployers", "Relatives at companies you apply to", p.relativesAtEmployers)}</div></fieldset>
        <fieldset class="fs"><legend>Compensation and timing</legend><p class="help">Your agent never invents a number. If these are empty, salary questions stop for you.</p>
          <div class="fgrid">${text("salaryExpectation", "Salary expectation", p.salaryExpectation, { ph: "e.g. $190,000 base, flexible on equity" })}${text("noticePeriod", "Notice period", p.noticePeriod, { ph: "e.g. Two weeks" })}</div></fieldset>
        <fieldset class="fs"><legend>What you're looking for</legend><p class="help">Drives match scores. Press Enter or comma to add.</p>
          <div class="fgrid">
            ${tags("targets.titles", "Titles", t.titles)}${tags("targets.keywords", "Keywords", t.keywords)}${tags("targets.locations", "Locations", t.locations)}
            <div class="f full"><span class="lbl" id="lb-targets.regions">Regions</span>
              <div class="checks" data-path="targets.regions" data-kind="regions" aria-labelledby="lb-targets.regions">
                ${REGION_OPTS.map(([k, l]) => html`<label class="check"><input type="checkbox" value="${k}" ${(t.regions || []).includes(k) ? "checked" : ""}> ${l}</label>`)}
              </div><span class="hint">Countries in a checked region count as your target locations, alongside the places above.</span>
            </div>
            ${tags("targets.seniority", "Seniority", t.seniority)}
            ${tags("targets.allowCompanies", "Always show roles at", t.allowCompanies, "Companies whose other roles still show after you withdraw from one of their roles.")}
            ${text("targets.minSalary", "Minimum salary (USD)", t.minSalary, { type: "number", hint: "Roles that post a lower maximum are ranked down." })}
            <div class="f"><span class="lbl">Remote</span><label class="check"><input type="checkbox" data-path="targets.remoteOk" data-kind="bool" ${t.remoteOk ? "checked" : ""}> Remote roles are fine</label></div>
          </div></fieldset>
        <fieldset class="fs"><legend>Exclusions</legend><p class="help">Never shown, never applied to.</p>
          <div class="fgrid">${tags("targets.excludeCompanies", "Companies", t.excludeCompanies)}${tags("targets.excludeKeywords", "Keywords", t.excludeKeywords)}</div></fieldset>
        <fieldset class="fs"><legend>Voluntary self-identification</legend><p class="help">Declined by default. Your agent never guesses these.</p>
          <div class="fgrid">${Object.keys(EEO_OPTS).map((k) => {
            return html`<div class="f"><label for="pf-eeo-${k}">${EEO_LABEL[k]}</label><select class="input" id="pf-eeo-${k}" data-path="eeo.${k}" data-kind="text">${eeoOptions(k, p.eeo?.[k]).map((o) => html`<option value="${o.value}" ${o.on ? "selected" : ""}>${o.label}</option>`)}</select></div>`;
          })}</div></fieldset>
        <fieldset class="fs"><legend>Things to avoid</legend><p class="help">Your agent checks every letter and answer against these and warns you before anything goes out.</p>
          <div class="qa-edit">
            <div class="f full"><span class="lbl">Numbers and claims never to use</span><span class="hint">Things your records do not back, like a figure an old resume overstated.</span></div>
            <div class="qa-edit" id="avoid-claims">${(p.avoidClaims || []).map((x) => avoidClaimRow(x))}</div>
            <div><button type="button" class="btn sm ghost" data-action="avoid-add" data-v="claim">Add a claim</button></div>
            <div class="f full"><span class="lbl">Employers to describe, not name</span><span class="hint">Kept out of cover letters and answers, with what to say instead. Your resume still names them.</span></div>
            <div class="qa-edit" id="avoid-names">${(p.avoidNamesInProse || []).map((x) => avoidNameRow(x))}</div>
            <div><button type="button" class="btn sm ghost" data-action="avoid-add" data-v="name">Add an employer</button></div>
          </div></fieldset>
        ${Object.keys(p.savedAnswers || {}).length > 0 && html`<fieldset class="fs"><legend>Saved answers</legend><p class="help">Answers you gave once, reused on later forms. Your agent adds to these when you answer a new question.</p>${savedAnswersEditor(p.savedAnswers)}</fieldset>`}
        <div class="savebar" id="savebar" role="region" aria-label="Unsaved changes"><span>Unsaved changes</span>
          <button type="button" class="btn ghost sm" data-action="profile-reset">Discard</button>
          <button type="submit" class="btn primary sm">Save profile</button></div>
      </form>
      <aside class="resume-side" id="resume-side">
        <div class="section-head" style="margin-top:0"><h2>Master resume</h2><span class="aside">${d?.resume ? "Read only" : ""}</span></div>
        <p class="muted" style="font-size:12.5px;margin:-4px 0 12px">The source of truth. Every tailored resume is checked against it, so new numbers, titles or employers get flagged.</p>
        ${S.resumeImported && d?.resume && html`<div class="nudge" role="status"><span class="ic">i</span><div><b>Imported.</b> Check the names, dates and bullets below. If something is off, fix the file and import it again, or ask your agent to correct it.</div></div>`}
        ${d?.resume ? resumePaper(d.resume) : resumeImport()}
      </aside>
    </div>
    ${S.demo ? "" : askSetupCard()}`);
  S.resumeImported = false;
  if (S.route.params.resume) $("#resume-side")?.scrollIntoView({ block: "start" });
  if (S.route.params.ai) $("#ai-setup")?.scrollIntoView({ block: "start" });
}

/**
 * The Ask/Draft settings, so a provider can be chosen without editing ~/.openapply/ask.json by hand. The saved API
 * key is never shown: the field is blank and only overwrites when filled. Writes through PUT /api/ask/config.
 */
function askSetupCard() {
  const c = S.ask.config;
  const st = c?.status;
  const p = c?.provider || "";
  const det = c?.detected || {};
  const opt = (v, l) => html`<option value="${v}" ${p === v ? "selected" : ""}>${l}</option>`;
  return html`<section class="card panel" id="ai-setup" aria-labelledby="ai-h"><h3 id="ai-h">AI assistant (Ask &amp; Draft)</h3>
    <p class="muted">${st?.available ? html`Ready: ${st.label}${st.model ? ` (${st.model})` : ""}. Answers are sent to ${st.sendsTo}.` : html`Not set up yet. ${st?.reason || "Pick a provider below."}`}</p>
    <form id="askForm" class="fgrid">
      <div class="f"><label for="ai-provider">Provider</label>
        <select class="input" id="ai-provider">
          ${opt("", "Automatic (use what's installed)")}
          ${opt("claude-cli", `Claude Code${det.claude ? " — installed" : ""}`)}
          ${opt("trae-cli", `TraeCode CLI${det.trae ? " — installed" : ""}`)}
          ${opt("anthropic", `Claude API${det.anthropicKey ? " — ANTHROPIC_API_KEY set" : ""}`)}
          ${opt("openai", `OpenAI-compatible${det.openaiKey ? " — OPENAI_API_KEY set" : ""}`)}
        </select></div>
      <div class="f"><label for="ai-model">Model</label><input class="input" id="ai-model" value="${c?.model || ""}" placeholder="Default for the provider"></div>
      <div class="f"><label for="ai-key">API key</label><input class="input" id="ai-key" type="password" value="" autocomplete="off" placeholder="${c?.hasApiKey ? "•••••• saved — leave blank to keep" : "Needed for the Claude/OpenAI API"}"></div>
      <div class="f"><label for="ai-base">API base URL</label><input class="input" id="ai-base" value="${c?.baseUrl || ""}" placeholder="Optional, e.g. http://localhost:11434/v1"></div>
      <div class="f full"><button type="submit" class="btn primary sm">Save AI settings</button>
        ${c?.hasApiKey && html`<button type="button" class="btn sm ghost" data-action="ask-clear-key">Remove saved key</button>`}</div>
    </form>
    <p class="hint">Saved to ~/.openapply/ask.json. The local CLIs (Claude Code, TraeCode) need no key. The panel's skills (voice, fact bank, research) are set in the same file.</p>
  </section>`;
}
async function saveAskSettings() {
  const payload = { provider: $("#ai-provider").value, model: $("#ai-model").value.trim(), baseUrl: $("#ai-base").value.trim() };
  const key = $("#ai-key").value.trim();
  if (key) payload.apiKey = key;
  try { S.ask.config = await api("PUT", "/api/ask/config", payload); }
  catch (e) { toast(e.message, { err: true }); return; }
  S.ask.status = S.ask.config.status;
  toast(S.ask.status.available ? "AI settings saved." : `Saved. ${S.ask.status.reason || "Still not ready."}`);
  viewProfile();
}
/** profileStatus().missing keys: the form's own label and the element to scroll to. */
const MISSING_FIELD = {
  firstName: ["First name", "pf-firstName"], lastName: ["Last name", "pf-lastName"], email: ["Email", "pf-email"], phone: ["Phone", "pf-phone"],
  resume: ["Résumé", "resume-side"], workAuthorizedUS: ["Authorized to work in the US", "pf-workAuthorizedUS-yes"], needsSponsorship: ["Needs visa sponsorship", "pf-needsSponsorship-yes"],
};
/** A missing field's Profile label, lower-cased for use mid-sentence (Today's "Missing ..." line). */
const fieldLabel = (k) => { const l = MISSING_FIELD[k]?.[0]; return l ? l[0].toLowerCase() + l.slice(1) : human(k); };
function jumpField(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  ($("#ri-file", el) || el).focus({ preventScroll: true });
}
/** Add the master resume without an agent: a file or pasted text, sent to POST /api/resume (import_resume's code path). */
const resumeImport = () => html`<form class="resume-import" id="resumeImport">
  <p>No resume yet. Add it here, or ask your agent to import it.</p>
  <label for="ri-file">Resume file</label>
  <input class="input" id="ri-file" type="file" accept=".pdf,.docx,.txt,.md,.tex,.json">
  <span class="hint">PDF, Word (.docx), text, Markdown, LaTeX or JSON Resume, up to 5 MB.</span>
  <label for="ri-text">Or paste the text</label>
  <textarea class="input" id="ri-text" rows="6" placeholder="Paste your resume here"></textarea>
  <button type="submit" class="btn primary">Import resume</button>
</form>`;
async function importResume(form) {
  const file = $("#ri-file", form).files[0];
  const text = $("#ri-text", form).value;
  if (!file && !text.trim()) return toast("Choose a file or paste your resume first.", { err: true });
  if (file && file.size > 5_000_000) return toast("Resume files can be up to 5 MB.", { err: true });
  const btn = $('button[type="submit"]', form);
  btn.disabled = true;
  try {
    const body = file ? { name: file.name, data: await new Promise((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""));
      r.onerror = () => fail(r.error);
      r.readAsDataURL(file);
    }) } : { text };
    try { await post("/api/resume", body); } catch (e) {
      // a resume arrived since this page loaded (an agent, another tab): replacing it is the user's call
      if (e.status !== 409) throw e;
      const r = await confirmModal({ title: "Replace your saved resume?", body: html`<p>${e.message}</p>`, ok: "Replace", cancel: "Keep the saved one" });
      if (!r.ok) { btn.disabled = false; return viewProfile(); }
      await post("/api/resume", { ...body, replace: true });
    }
    S.resumeImported = true;
    await viewProfile();
    $("#resume-side")?.scrollIntoView({ block: "start" });
    refreshGlobals();
  } catch (e) { toast(e.message, { err: true }); btn.disabled = false; }
}
/** Saved answers, editable in place. Remove hides the row; Save sends it as null, which deletes it. */
const savedAnswersEditor = (a) => html`<div class="qa-edit">${Object.entries(a).map(([q, v], i) => html`<div class="qa-row" data-saved-row>
  <div class="qa-head"><label for="pf-sa${i}">${q}</label><button type="button" class="btn sm ghost qa-btn" data-action="answer-rm" aria-label="Remove the saved answer to ${q}">${icon("x")} Remove</button></div>
  <textarea class="input" id="pf-sa${i}" rows="1" data-saved-q="${q}">${v}</textarea></div>`)}</div>`;
/** One avoidClaims entry, a row like a saved answer: Remove hides it, Save sends the rows still shown. */
const avoidClaimRow = (x = "") => html`<div class="qa-row" data-avoid-row="claim">
  <div class="qa-head"><input class="input" aria-label="Claim never to use" data-avoid-claim value="${x}" placeholder="e.g. 160 compute operators"><button type="button" class="btn sm ghost qa-btn" data-action="answer-rm" aria-label="Remove ${x || "this claim"}">${icon("x")} Remove</button></div></div>`;
/** One avoidNamesInProse entry; data-orig keeps any other keys the agent stored on it, so a save never drops them. */
const avoidNameRow = (x = {}) => html`<div class="qa-row" data-avoid-row="name" data-orig="${JSON.stringify(x)}">
  <div class="qa-head"><input class="input" aria-label="Employer name" data-avoid-name value="${x.name || ""}" placeholder="Employer">
    <input class="input" aria-label="Say instead" data-avoid-say value="${x.sayInstead || ""}" placeholder="Say instead, e.g. a cross-chain protocol">
    <button type="button" class="btn sm ghost qa-btn" data-action="answer-rm" aria-label="Remove ${x.name || "this employer"}">${icon("x")} Remove</button></div></div>`;
const tagChip = (x) => html`<span class="tag" data-v="${x}">${x}<button type="button" aria-label="Remove ${x}" data-action="tag-rm">${icon("x")}</button></span>`;

function collectProfile() {
  const patch = {};
  const set = (path, v) => {
    const keys = path.split(".");
    let o = patch;
    keys.slice(0, -1).forEach((k) => { o[k] = o[k] || {}; o = o[k]; });
    o[keys[keys.length - 1]] = v;
  };
  for (const el of $$("#profileForm [data-path]")) {
    const kind = el.dataset.kind, path = el.dataset.path;
    if (kind === "text") set(path, el.value.trim());
    else if (kind === "opt") { if (el.value.trim() || el.defaultValue) set(path, el.value.trim()); } // never writes an empty field that was never set
    else if (kind === "num") { if (el.value !== "") set(path, Number(el.value)); }
    else if (kind === "bool") set(path, el.checked);
    else if (kind === "tags") set(path, JSON.parse(el.dataset.values || "[]"));
    else if (kind === "regions") set(path, $$("input:checked", el).map(x => x.value));
    else if (kind === "tri") { const c = $("input:checked", el); if (c && c.value) set(path, c.value === "yes"); }
  }
  // Saved answers: only the changed ones; a removed or emptied answer goes as null, which deletes it.
  for (const el of $$("#profileForm [data-saved-q]")) {
    const v = el.closest("[data-saved-row]").hidden ? "" : el.value.trim();
    if (v !== el.defaultValue.trim()) (patch.savedAnswers ||= {})[el.dataset.savedQ] = v || null;
  }
  // Things to avoid: the rows still shown, sent only when they differ from what was loaded.
  const before = S.profileData?.profile || {};
  const claims = $$("#profileForm [data-avoid-row=claim]:not([hidden]) [data-avoid-claim]").map((el) => el.value.trim()).filter(Boolean);
  if (JSON.stringify(claims) !== JSON.stringify(before.avoidClaims || [])) patch.avoidClaims = claims;
  const names = $$("#profileForm [data-avoid-row=name]:not([hidden])").map((row) => ({ ...JSON.parse(row.dataset.orig || "{}"),
    name: $("[data-avoid-name]", row).value.trim(), sayInstead: $("[data-avoid-say]", row).value.trim() })).filter((x) => x.name);
  if (JSON.stringify(names) !== JSON.stringify(before.avoidNamesInProse || [])) patch.avoidNamesInProse = names;
  return patch;
}
async function saveProfile() {
  const btn = $('#profileForm button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await api("PUT", "/api/profile", collectProfile());
    S.profileDirty = false;
    $("#savebar")?.classList.remove("on");
    toast("Profile saved. Your agent uses it from the next form on.");
    await refreshGlobals();
  } catch (e) { toast(e.message, { err: true }); }
  if (btn) btn.disabled = false;
}
function markDirty() { S.profileDirty = true; $("#savebar")?.classList.add("on"); }
function addTag(box, v) {
  v = v.trim().replace(/,$/, "").trim();
  if (!v) return;
  const vals = JSON.parse(box.dataset.values || "[]");
  if (vals.some((x) => x.toLowerCase() === v.toLowerCase())) return;
  vals.push(v);
  box.dataset.values = JSON.stringify(vals);
  $("input", box).insertAdjacentHTML("beforebegin", String(tagChip(v)));
  $("input", box).placeholder = "";
  markDirty();
}

// ---------------------------------------------------------------------------
// Drawer

async function openJob(jobId, refresh = false) {
  if (S.drawer) savePackEdits(S.drawer.id); // never drop typed text on a re-render
  const root = $("#drawerRoot");
  const isNew = !S.drawer || S.drawer.id !== jobId;
  if (isNew) S.drawer = { id: jobId, returnFocus: S.drawer?.returnFocus || document.activeElement };
  $(".shell").inert = true; // the drawer is modal: keyboard and screen readers stay in it
  // Tab past either end wraps inside the drawer instead of leaving the page.
  root.onkeydown = (e) => {
    if (e.key !== "Tab") return;
    const f = $$('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])', root).filter((el) => !el.disabled && el.getClientRects().length);
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1]?.focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0]?.focus(); }
  };
  if (isNew && !refresh) {
    root.innerHTML = String(html`<div class="scrim" data-action="close-drawer"></div>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="Job details">
        <div class="drawer-top"><span class="crumbs">Loading</span><button class="icon-btn" data-action="close-drawer" aria-label="Close">${icon("x")}</button></div>
        <div class="drawer-body"><div class="skel" style="height:28px;width:60%"></div><div class="skel" style="height:220px;margin-top:20px"></div></div>
      </aside>`);
    $(".drawer .icon-btn").focus();
  }
  let d, intel = null;
  await S.packSaves.get(jobId); // a save still landing for this job updates the cache first, so the drawer never shows older text
  try {
    const [dd, ii] = await Promise.allSettled([jobDetail(jobId, refresh), get(`/api/intel/${enc(jobId)}`)]);
    if (dd.status === "rejected") throw dd.reason;
    d = dd.value;
    intel = ii.status === "fulfilled" ? ii.value : null;
  } catch (e) {
    if (S.drawer?.id === jobId) $(".drawer-body").innerHTML = String(errorState(e));
    return;
  }
  if (S.drawer?.id !== jobId) return;
  const j = d.job || {};
  const app = d.application;
  const pack = d.pack;
  const run = d.run;
  const busy = runBusy(run);
  const sal = salary(j);
  const scrollTop = $(".drawer-body")?.scrollTop || 0;
  const drawer = $(".drawer");
  if (!drawer) return;
  drawer.setAttribute("aria-label", `${j.title} at ${j.company}`);
  const askFocused = document.activeElement?.matches?.("[data-ask-input]");
  drawer.innerHTML = String(html`
    <div class="drawer-top"><span class="crumbs">${j.company} · ${j.ats}${j.open === false ? " · closed" : ""}</span>
      ${d.website && html`<a class="btn sm ghost" href="${d.website}" target="_blank" rel="noopener noreferrer" title="${j.company}'s website">${host(d.website)} ${icon("ext")}</a>`}
      ${j.url && html`<a class="btn sm ghost" href="${j.url}" target="_blank" rel="noopener">Posting ${icon("ext")}</a>`}
      <button class="icon-btn" data-action="close-drawer" aria-label="Close (Esc)">${icon("x")}</button></div>
    <div class="drawer-body">
      <div class="eyebrow">${j.company}${j.department ? ` · ${j.department}` : ""}</div>
      <h2>${j.title}</h2>
      <div class="meta"><span>${locLine(j)}</span>${j.employmentType && html`<span>${j.employmentType}</span>`}${app && status(app.status)}${app?.submittedAt && html`<span title="Submitted ${app.submittedAt.slice(0, 10)}">Applied ${ago(app.submittedAt)}</span>`}${priorChip(d.priorApplications)}${staleNote(j)}</div>
      ${d.priorApplications?.length > 0 && html`<ul class="prior-list">${d.priorApplications.map((p) => html`<li class="${p.similarTitle ? "dup" : ""}">${p.similarTitle ? "Same role" : "Other role"}: ${p.title} · <span class="num">${pday(p.appliedAt)}</span> · ${STAGE_LABEL[p.status] || human(p.status)}${p.imported ? " · imported" : ""}</li>`)}</ul>`}
      <div class="drawer-actions">${drawerActions(j, app, pack, busy, d.held)}</div>
      <div data-dupe>${dupeBlock(j.id)}</div>
      ${!busy && app && notHeld({ ...app, held: d.held }) ? heldNote(j.id, app.status) : runLine(run)}
      ${elsewhereNote(app, d.events)}
      <div class="facts">
        <div><div class="k">Salary</div><div class="v">${sal || "Not listed"}</div></div>
        <div><div class="k">Posted</div><div class="v">${j.postedAt ? ago(j.postedAt) : `seen ${ago(j.firstSeen)}`}</div></div>
        <div><div class="k">Source</div><div class="v">${host(j.url) || j.ats}</div></div>
      </div>
      ${app?.notes && html`<p class="outreach-quote">${app.notes}</p>`}
      ${pack && html`<section class="dsec" id="pack"><h3>Application pack <span class="aside">${pack.needsTailoredCut || pack.baseResume ? `Drafted ${ago(pack.createdAt)} on your base résumé` : `tailored ${ago(pack.createdAt)}`}${pack.updatedAt ? `, edited ${ago(pack.updatedAt)}` : ""}</span></h3>${(app?.status === "filled" || app?.status === "approved") && html`<p class="muted">Editing re-opens the filled form: fill again before you approve.</p>`}${packTabs(pack, j.id, { edit: !busy && !EDIT_LOCKED.has(app?.status), whyUs: d.whyUs, suggested: d.suggested })}</section>`}
      ${askPanel(j.id, pack)}
      ${intel && intelPanel(intel, j)}
      <section class="dsec"><h3>About the role</h3>
        <div class="desc ${String(j.description || "").length > 900 ? "clamp" : ""}" id="desc">${j.description || "No description captured."}</div>
        ${String(j.description || "").length > 900 && html`<button class="btn sm" style="margin-top:10px" data-action="expand-desc">Read the full posting</button>`}
      </section>
      ${(d.events || []).length > 0 && html`<section class="dsec"><h3>Activity</h3><ul class="timeline">${d.events.map((e) => html`<li><span>${describeEvent(e)}</span><time datetime="${e.at}">${short(e.at)}</time></li>`)}</ul></section>`}
    </div>`);
  initPackEditors(drawer);
  $$("[data-ask-input]", drawer).forEach(autosize);
  if (askFocused) $("[data-ask-input]", drawer)?.focus();
  restoreUnsaved(jobId, $(".packtabs[data-edit]", drawer));
  if (refresh) $(".drawer-body").scrollTop = scrollTop;
  if (busy) pollRun(jobId, run);
}
function drawerActions(j, app, pack, busy, held) {
  return html`${app?.status === "filled" && html`<button class="btn ${held === false ? "" : "primary"}" data-action="approve" data-id="${j.id}">${approveLabel(held)}</button><button class="btn danger-ghost" data-action="reject" data-id="${j.id}">Not this one</button>`}
    ${!app && html`<button class="btn primary" data-action="save" data-id="${j.id}">${icon("bookmark")} Save to pipeline</button>`}
    ${j.applyUrl && j.applyUrl !== j.url && html`<a class="btn" href="${j.applyUrl}" target="_blank" rel="noopener">Application form ${icon("ext")}</a>`}
    ${!pack && !busy && html`<button class="btn ${app ? "primary" : ""}" data-action="draft" data-id="${j.id}">${icon("spark")} Draft pack</button>`}
    ${pack && app?.status === "drafted" && !busy && fillButton(j.id, pack, j.open === false)}`;
}
/** Fill stays unavailable while the pack has TODO answers; it says which, and a click takes you to the first one. */
function fillButton(id, pack, gone = false) {
  const todos = packTodoList(pack);
  if (!todos.length) return html`<button class="btn ${gone ? "" : "primary"}" data-action="fill" data-id="${id}">Fill form</button>`;
  const why = `Finish ${todoPhrase(todos)} first. Click to go to the first one.`;
  return html`<button class="btn" data-action="fill" data-id="${id}" aria-disabled="true" aria-describedby="fillWhy" title="${why}">Fill form <span class="chip warn">${todoPhrase(todos)} to finish</span></button><span class="sr" id="fillWhy">${why}</span>`;
}

// ---------------------------------------------------------------------------
// Ask: questions about the open job, answered by a model the user already has (GET /api/ask says which).
// Read-only. A drafted answer goes into the pack only when the user puts it in the field and saves it.

const askOn = () => !S.demo && !!S.ask.status?.available;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Where an Ask thread is drawn: the open drawer for a job, or the strategy card ("strategy:<company>") it belongs to. */
const askRoot = (key) => (S.drawer?.id === key ? $(".drawer") : isCardKey(key) ? $(`[data-ask-card="${CSS.escape(key)}"]`) : null);
/** An Ask thread that lives on a card (a strategy card or a Ready to send message) rather than in the job drawer. */
const isCardKey = (key) => /^(strategy|outreach|nudge):/.test(key || "");
/** LinkedIn's connection-note limit with Premium, and the cap a note should stay under for breathing room (server: outreach.ts). */
const LINKEDIN_NOTE_MAX = 300, LINKEDIN_NOTE_SOFT = 270, LINKEDIN_NOTE_TARGET = 200;
/** The message an outreach Ask thread works on: an unsent draft ("outreach:<id>"), or the next nudge on a sent row ("nudge:<id>"). */
const outDraft = (key) => {
  if (String(key).startsWith("nudge:")) { const o = S.sent?.find((x) => `nudge:${x.id}` === key); return o && { ...o, message: o.nudge || "", nudgeFor: o }; }
  return S.drafts?.find((o) => `outreach:${o.id}` === key);
};
const isOutKey = (key) => /^(outreach|nudge):/.test(key || "");
const outLimit = (o) => (o && /linkedin/i.test(o.channel) ? LINKEDIN_NOTE_SOFT : null);
/** The thread an Ask control or field belongs to, read off its panel. */
const askKey = (el) => el?.closest?.(".askp")?.dataset.ask;
function askThread(jobId) {
  if (!S.ask.threads.has(jobId)) S.ask.threads.set(jobId, { turns: [], draft: "", focus: null, busy: false, ctl: null, loaded: false });
  return S.ask.threads.get(jobId);
}

/** Tokens a thread holds, by the same ~4-chars-per-token estimate the server uses for compaction. */
const askTokens = (turns) => turns.reduce((n, m) => n + Math.ceil((m.content || "").length / 4), 0);
/** A token count for display: 340, 1.2k, 24k. */
const fmtTokens = (n) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** Bring a saved thread back into the panel: its turns from the database, once, when the panel first shows. */
async function askRestore(key) {
  const t = S.ask.threads.get(key);
  if (!t || t.loaded) return;
  t.loaded = true;
  try {
    const r = await fetch(`/api/ask/thread?key=${encodeURIComponent(key)}`);
    if (!r.ok) return;
    const { session } = await r.json();
    const msgs = session?.messages;
    if (!Array.isArray(msgs) || !msgs.length) return;
    const cur = S.ask.threads.get(key);
    if (!cur || cur.turns.length || cur.busy) return;
    const od = isOutKey(key) ? outDraft(key) : null;
    const out = od ? { id: od.id, limit: outLimit(od), nudge: !!od.nudgeFor, saved: new Set() } : null;
    cur.turns = msgs.map((m) => (m.role === "assistant" ? { role: "assistant", content: m.content, state: "done", ...(out ? { out } : {}) } : { role: "user", content: m.content }));
    askRender(key);
  } catch { /* an older server: no saved threads */ }
}
/** Save a thread's turns to the database (fire and forget; a failure just means no restore next visit). */
function askPersist(key) {
  const t = S.ask.threads.get(key);
  if (S.demo || !t) return;
  const messages = t.turns.filter((m) => m.content && m.state !== "error").map(({ role, content }) => ({ role, content }));
  if (!messages.length) return;
  api("PUT", "/api/ask/thread", { key, messages }).catch(() => {});
}
/** Forget a thread on the server (the New button). */
function askClear(key) {
  if (S.demo) return;
  api("DELETE", `/api/ask/thread?key=${encodeURIComponent(key)}`).catch(() => {});
}
/**
 * Fold a long thread's older turns into a summary, keeping the recent turns — the standard /compact. Runs by hand from
 * the header button, and on its own once a reply pushes the thread past the server's threshold (ask.status.compactAt).
 */
async function askCompact(key, auto) {
  const t = S.ask.threads.get(key);
  if (S.demo || !t || t.busy || t.turns.length < 2) return;
  const messages = t.turns.filter((m) => m.content && m.state !== "error").map(({ role, content }) => ({ role, content }));
  if (!messages.length) return;
  t.busy = true; askRender(key);
  try {
    const { messages: packed } = await post("/api/ask/compact", { messages });
    if (Array.isArray(packed) && packed.length) {
      const od = isOutKey(key) ? outDraft(key) : null;
      const out = od ? { id: od.id, limit: outLimit(od), nudge: !!od.nudgeFor, saved: new Set() } : null;
      t.turns = packed.map((m) => (m.role === "assistant" ? { role: "assistant", content: m.content, state: "done", ...(out ? { out } : {}) } : { role: "user", content: m.content }));
      askPersist(key);
    }
    if (!auto) toast("Compacted: the older turns are now one summary.");
  } catch (e) {
    if (!auto) toast(`Could not compact: ${e.message}`);
  } finally {
    t.busy = false; askRender(key);
  }
}

const mdInline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
  .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
const qKey = (q) => String(q || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** The pack question a draft is for: the one the model named on the block, else the question the user asked from. */
function askTarget(named, turn, questions) {
  const k = qKey(named);
  if (!k) return turn.focus || "";
  return questions.find((q) => qKey(q) === k) || questions.find((q) => qKey(q).startsWith(k) || k.startsWith(qKey(q))) || "";
}
/**
 * The box for why a message is not quite right: a few lines that grow with the text, so a long reason stays readable.
 * Enter saves, Shift+Enter starts a new line, Escape closes; leaving the box with text in it saves too, so a reason
 * typed and never sent is not lost.
 */
function fbWhy(attr, value, what, acts) {
  return html`<div class="fb-why"><label class="fb-why-k">What’s off? <span class="muted">New drafts will avoid it.</span>
      <textarea class="input" ${raw(attr)} rows="3" maxlength="500" placeholder="e.g. The question isn’t about their own job. Ask what their week looks like." aria-label="What is off about ${what}">${value}</textarea></label>
    <div class="fb-why-acts">${acts}<span class="muted">Enter saves · Shift+Enter for a new line</span></div></div>`;
}
/** Good / Not quite on one Ask AI version of a message; the verdict lives on the turn, the example on the server. */
function askFb(turn, text) {
  const v = turn.rated?.get(text);
  return html`<span class="out-fb ask-fb" role="group" aria-label="Your verdict on this version">
    <button type="button" class="btn sm ghost" data-action="ask-out-fb" data-verdict="good" aria-pressed="${String(v === "good")}" title="A good one: new drafts will be written more like it">Good</button>
    <button type="button" class="btn sm ghost" data-action="ask-out-fb" data-verdict="not_quite" aria-pressed="${String(v === "not_quite")}" title="Not quite right: new drafts will steer away from it">Not quite</button>
    ${turn.fbOpen === text && fbWhy("data-ask-fb", S.fbDraft?.ask ?? "", "this version", html`<button type="button" class="btn sm primary" data-action="ask-out-fb" data-verdict="not_quite" data-reason="1">Save reason</button>`)}</span>`;
}
/** A reply as HTML: paragraphs, lists, bold and code. A fenced "answer" block becomes a draft card. */
function askMarkdown(text, turn, questions = []) {
  const out = [];
  let msgN = 0;
  text.split("```").forEach((part, i) => {
    if (i % 2) {
      const nl = part.indexOf("\n");
      const head = (nl < 0 ? part : part.slice(0, nl)).trim();
      const body = (nl < 0 ? "" : part.slice(nl + 1)).replace(/\s+$/, "");
      if (/^message\b/i.test(head) && turn.out) {
        const len = body.trim().length, lim = turn.out.limit, saved = turn.saved?.has(body.trim());
        const score = Number(/\bscore=([\d.]+)/.exec(head)?.[1]), pg = turn.panel?.[msgN++];
        out.push(String(html`<div class="ask-draft ask-msg"><div class="ask-draft-k">Draft message${lim ? html` <span class="msg-count ${len > lim ? "over" : ""}">${len}/${lim}</span>` : ""}${score > 0 ? html` <span class="chip panel-score ${panelTone(score)}" title="The voice panel's score: five judges read it in your voice">Panel ${panelScore(score)}/10</span>` : ""}</div>
          <div class="ask-draft-text">${body}</div>
          ${pg && !pg.error && pg.judges.length > 0 && html`<details class="ask-panel"><summary>${pg.rounds ? `Rewritten ${pg.rounds === 1 ? "once" : `${pg.rounds} times`} by the panel, from ${panelScore(pg.from)} to ${panelScore(pg.score)}` : `The panel's read`}${pg.passed ? "" : `. Below ${pg.target}: edit it or ask again`}</summary>
            <ul>${pg.judges.map((j) => html`<li><b>${j.name}: ${j.score}/10.</b> ${j.why}</li>`)}</ul>${pg.breaks.length > 0 && html`<p class="muted">Capped by a rule: ${pg.breaks.join(" · ")}</p>`}</details>`}
          ${pg?.error && html`<p class="muted">The panel could not check this one: ${pg.error}</p>`}
          ${turn.state !== "streaming" && html`<div class="ask-draft-acts">${lim && len > lim ? html`<span class="ask-used">${icon("warn")} Over the limit: ask for a shorter one</span>`
            : html`<button type="button" class="btn sm ${saved ? "" : "primary"}" data-action="ask-out-use">${saved ? (turn.out.nudge ? "Saved as the nudge" : "Saved as the message") : turn.out.nudge ? "Use as the nudge" : "Use this message"}</button>`}<button type="button" class="btn sm" data-action="ask-copy">Copy</button>${askFb(turn, body.trim())}</div>`}</div>`));
        return;
      }
      const named = head.match(/^answer\b[:\s]*(.*)$/i);
      if (!named) { out.push(`<pre>${esc(body)}</pre>`); return; }
      const q = askTarget(named[1], turn, questions), label = q || named[1];
      const used = turn.used?.has(q);
      out.push(String(html`<div class="ask-draft" data-q="${q}"><div class="ask-draft-k">Draft${label ? html` for “${clip(label, 90)}”` : ""}</div>
        <div class="ask-draft-text">${body}</div>
        ${turn.state !== "streaming" && html`<div class="ask-draft-acts">${q && html`<button type="button" class="btn sm ${used ? "" : "primary"}" data-action="ask-use">${used ? "Put in field again" : "Put in answer field"}</button>`}<button type="button" class="btn sm" data-action="ask-copy">Copy</button>${used && html`<span class="ask-used">${icon("tick")} Placed in its field</span>`}</div>`}</div>`));
      return;
    }
    let list = null, para = [];
    const endList = () => { if (list) out.push(`<${list.tag}>${list.items.map((x) => `<li>${mdInline(x)}</li>`).join("")}</${list.tag}>`); list = null; };
    const endPara = () => { if (para.length) out.push(`<p>${para.map(mdInline).join("<br>")}</p>`); para = []; };
    for (const line of part.split("\n")) {
      const ul = line.match(/^\s*[-*•]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/), h = line.match(/^#{1,4}\s+(.*)/);
      if (ul || ol) {
        endPara();
        const tag = ul ? "ul" : "ol";
        if (list && list.tag !== tag) endList();
        (list ||= { tag, items: [] }).items.push((ul || ol)[1]);
      } else if (h) { endPara(); endList(); out.push(`<p class="ask-h">${mdInline(h[1])}</p>`); }
      else if (!line.trim()) { endPara(); endList(); }
      else { endList(); para.push(line.trim()); }
    }
    endPara(); endList();
  });
  return raw(out.join(""));
}

function askLog(t, jobId) {
  let about = null;
  const questions = Object.keys(S.cache.get(jobId)?.pack?.answers || {});
  const many = (m) => m.state === "done" && m.content.split("```answer").length > 2;
  return html`${t.turns.map((m, i) => {
    if (m.role === "user") {
      const show = m.focus && m.focus !== about;
      about = m.focus;
      return html`<div class="ask-q">${show && html`<span class="ask-q-about">${clip(m.focus, 90)}</span>`}${m.content}</div>`;
    }
    return html`<div class="ask-a ${m.state}">${m.content ? askMarkdown(m.content, m, questions) : m.state === "streaming" && html`<span class="ask-wait" role="status" aria-label="Thinking"><i></i><i></i><i></i></span>`}
      ${m.state === "streaming" && m.status && html`<p class="ask-meta ask-panel-status" role="status"><span class="ask-wait" aria-hidden="true"><i></i><i></i><i></i></span> ${m.status}</p>`}
      ${m.state === "error" && html`<p class="ask-err">${icon("warn")}<span>${m.error}</span></p>`}
      ${m.state === "stopped" && html`<p class="ask-meta">Stopped.</p>`}
      ${m.state === "done" && html`<p class="ask-meta">${many(m) && html`<button type="button" class="btn sm" data-action="ask-use-all">Put all in their fields</button>`}<button type="button" class="linkish" data-action="ask-copy" data-i="${i}">Copy reply</button>${m.usage && html`<span class="ask-usage" title="Tokens this answer used: ${m.usage.input} in${m.usage.cached ? ` (${m.usage.cached} cached)` : ""}, ${m.usage.output} out">${fmtTokens(m.usage.total)} tokens</span>`}</p>`}</div>`;
  })}`;
}

const HELP_ASK = "What should I say here, and what in my background backs it up?";
function askStarters(pack) {
  const todos = packTodoList(pack).filter((q) => q !== "Cover letter").slice(0, 2);
  return [
    ...todos.map((q) => ({ label: `Help with: ${clip(q, 62)}`, ask: HELP_ASK, q })),
    { label: "What is this role, day to day?", ask: "What is this role, day to day, going by the posting?" },
    { label: "What should I lead with?", ask: "What from my background should I lead with for this role, and why?" },
    { label: "Where am I a weak fit?", ask: "Where am I a weak fit for this role, and how would you handle each gap?" },
  ];
}

/** A LinkedIn note's length against the hard limit, flagged past the breathing-room cap. */
function msgCount(len) {
  const over = len > LINKEDIN_NOTE_MAX, tight = !over && len > LINKEDIN_NOTE_SOFT;
  return html`<span class="msg-count ${over || tight ? "over" : ""}" title="LinkedIn notes hold ${LINKEDIN_NOTE_MAX} characters. Aim for about ${LINKEDIN_NOTE_TARGET}, ${LINKEDIN_NOTE_SOFT} at most.">${len}/${LINKEDIN_NOTE_MAX}${over ? " · over LinkedIn's limit" : tight ? ` · over ${LINKEDIN_NOTE_SOFT}, trim for breathing room` : ""}</span>`;
}

/** Starter chips on an outreach message's Ask AI panel. */
function outStarters(o) {
  const lim = outLimit(o), fit = lim ? ` Aim for about ${LINKEDIN_NOTE_TARGET} characters, ${lim} at most.` : "";
  if (o.nudgeFor) return [
    { label: o.message ? "Redraft this nudge" : "Draft this nudge", ask: `Draft the next nudge to ${o.person}: open warm, add one thing my first message did not say, and ask one specific question they can answer in a reply.${fit}` },
    { label: "Give me three versions", ask: `Write three different versions of the next nudge to ${o.person}, each with a different opening.${fit}` },
    { label: "Shorter", ask: `Make the nudge two short lines, keeping one question they can answer in a reply.${fit}` },
  ];
  return [
    { label: "Make it more personal", ask: `Redraft this so it opens with one specific thing about ${o.person} or their team, then one true thing I did that connects to it.${fit}` },
    { label: "Give me three versions", ask: `Write three different versions of this message, each with a different opening.${fit}` },
    ...(lim && String(o.message || "").trim().length > lim ? [{ label: `Cut it to ${lim}`, ask: `Cut this to ${lim} characters or fewer without losing the ask.` }] : [{ label: "Tighten it", ask: `Tighten this: cut filler, keep the ask.${fit}` }]),
  ];
}

/**
 * One-click improvements beside Ask AI on an outreach or nudge card ("Make it more personal", "Tighten it", ...).
 * A click opens the card's Ask AI panel and sends that ask, so a better version is one click away.
 */
function outQuick(key) {
  const o = outDraft(key);
  if (S.demo || !S.ask.status || !o) return "";
  return html`<span class="out-quick" role="group" aria-label="Improve this message">${outStarters(o).map((x) => html`<button type="button" class="ask-chip" data-action="out-improve" data-key="${key}" data-ask="${x.ask}">${x.label}</button>`)}</span>`;
}

function askPanel(jobId, pack, card = false) {
  const st = S.ask.status;
  if (S.demo || !st) return "";
  const out = isOutKey(jobId) ? outDraft(jobId) : null;
  const title = out ? "Ask AI" : "Ask";
  if (!st.available) return html`<section class="dsec askp" ${card ? "" : raw('id="ask"')}><h3>${title}</h3><p class="ask-off">${st.reason}</p></section>`;
  const t = askThread(jobId);
  if (!t.loaded && !t.busy) askRestore(jobId);
  const used = t.turns.reduce((n, m) => n + (m.usage?.total || 0), 0);
  const lim = outLimit(out);
  const voice = st.voiceSamples ? ` It also sends ${plural(Math.min(st.voiceSamples, 8), "example")} of how you write, from messages and answers you edited or sent.` : "";
  const facts = st.factBank ? `, your ${st.factBank === 1 ? "fact-bank file" : `${st.factBank} fact-bank files`}` : "";
  const research = out && st.research ? ` It first looks up recent news on the company (${st.research === "exa" ? "Exa" : "web search"}, kept for a week).` : "";
  const note = out?.nudgeFor ? `Asking sends the message you sent, any nudges so far, the posting it is about, your outreach rules${facts}${st.about ? ", your resume and your background notes" : " and your resume"} to ${st.sendsTo}.${voice}${research} Every version is then graded by the voice panel in your voice and rewritten until it scores well. Nothing changes until you pick a version.`
    : out ? `Asking sends this message, the posting it is about, your outreach rules${facts}${st.about ? ", your resume and your background notes" : " and your resume"} to ${st.sendsTo}.${voice}${research} Every version is then graded by the voice panel in your voice and rewritten until it scores well, which adds about a minute. Nothing changes until you pick a version. Edit a message yourself and Ask AI learns from the change.`
    : card ? `Asking sends this card, the plan document it came from${st.about ? ", your resume and your background notes" : " and your resume"} to ${st.sendsTo}.${st.provider === "claude-cli" ? " It can also read the files beside the plan." : ""}${st.reads?.length ? ` It can also read ${st.reads.join(" and ")}.` : ""} Nothing in OpenApply is changed.`
    : `Asking sends this posting, your pack${st.about ? ", your resume and your background notes" : " and your resume"} to ${st.sendsTo}.${voice}${st.reads?.length ? ` It can also read ${st.reads.join(" and ")}.` : ""} Nothing in OpenApply is changed.`;
  const placeholder = t.turns.length ? "Ask a follow-up" : out?.nudgeFor ? `What should the nudge say?${lim ? ` Aim for about ${LINKEDIN_NOTE_TARGET} characters, ${lim} at most.` : ""}` : out ? `How should it change?${lim ? ` Drafts aim for about ${LINKEDIN_NOTE_TARGET} characters, ${lim} at most.` : ""}` : card ? "Ask about this card: who someone is, how you know them" : "Ask about this role, your answers, or what to lead with";
  return html`<section class="dsec askp ${out ? "askp-out" : ""}" ${card ? "" : raw('id="ask"')} data-ask="${jobId}">
    <h3>${title} <span class="aside">${st.label}${st.model ? ` · ${st.model}` : ""}${used ? ` · ${fmtTokens(used)} tokens this chat` : ""}</span>${t.turns.length >= 2 && !t.busy && html`<button type="button" class="linkish ask-compact" data-action="ask-compact" title="Summarize the older turns to save room in this conversation">Compact</button>`}${t.turns.length > 0 && !t.busy && html`<button type="button" class="linkish ask-new" data-action="ask-new">New conversation</button>`}${card && html`<button type="button" class="icon-btn" data-action="ask-card-close" aria-label="Close Ask">${icon("x")}</button>`}</h3>
    <div class="ask-log" data-ask-log aria-live="polite">${askLog(t, jobId)}</div>
    ${!card && t.turns.length === 0 && html`<div class="ask-starters">${(out ? outStarters(out) : askStarters(pack)).map((x) => html`<button type="button" class="ask-chip" data-action="ask-suggest" data-ask="${x.ask}" data-q="${x.q || ""}">${x.label}</button>`)}</div>`}
    <form class="ask-form" data-ask-form>
      ${t.focus && html`<div class="ask-focus"><span>About: ${clip(t.focus, 110)}</span><button type="button" data-action="ask-unfocus" aria-label="Ask about the whole job instead" title="Ask about the whole job instead">${icon("x")}</button></div>`}
      <div class="ask-box">
        <textarea class="input" data-ask-input rows="1" aria-label="${out?.nudgeFor ? "Ask AI to draft the next nudge" : out ? "Ask AI to redraft this message" : card ? "Ask a question about this card" : "Ask a question about this job"}" placeholder="${placeholder}">${t.draft}</textarea>
        ${t.busy ? html`<button type="button" class="btn ask-send" data-action="ask-stop" aria-label="Stop" title="Stop">${icon("stop")}</button>`
          : html`<button type="submit" class="btn primary ask-send" aria-label="Send" title="Send (Enter)">${icon("up")}</button>`}
      </div>
    </form>
    <p class="ask-note">${note}</p>
  </section>`;
}

/** Redraw the open drawer's Ask section from its thread; the unsent text and the caret stay. */
function askRender(jobId, focus = false) {
  const root = askRoot(jobId);
  const sec = root && $(".askp", root);
  if (!sec) return;
  const had = focus || document.activeElement?.matches?.("[data-ask-input]");
  sec.outerHTML = String(askPanel(jobId, S.cache.get(jobId)?.pack, isCardKey(jobId)));
  const input = $("[data-ask-input]", root);
  if (!input) return;
  autosize(input);
  if (had) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
}
let askTimer = 0;
/** While a reply streams, only the log is redrawn, a few times a second. */
function askTick(jobId) {
  if (askTimer) return;
  askTimer = setTimeout(() => {
    askTimer = 0;
    const root = askRoot(jobId);
    const log = root && $("[data-ask-log]", root);
    if (log) log.innerHTML = String(askLog(askThread(jobId), jobId));
  }, 60);
}

async function askSend(jobId, text, focus) {
  text = String(text || "").trim();
  if (!jobId || !text || !askOn()) return;
  const t = askThread(jobId);
  if (t.busy) return;
  if (focus !== undefined) t.focus = focus;
  const history = t.turns.filter((m) => m.content && m.state !== "error").map(({ role, content }) => ({ role, content })).slice(-20);
  while (history.length && history[0].role !== "user") history.shift();
  const od = isOutKey(jobId) ? outDraft(jobId) : null;
  const turn = { role: "assistant", content: "", state: "streaming", focus: t.focus, ...(od ? { out: { id: od.id, limit: outLimit(od), nudge: !!od.nudgeFor } } : {}) };
  t.turns.push({ role: "user", content: text, focus: t.focus }, turn);
  Object.assign(t, { draft: "", busy: true, ctl: new AbortController() });
  const ctl = t.ctl;
  askRender(jobId, true);
  const root = askRoot(jobId);
  if (root) $(".ask-form", root)?.scrollIntoView({ block: "nearest" });
  // A strategy card asks about its card (POST /api/strategy/ask); a job asks about the job.
  // An outreach draft asks about its message (POST /api/outreach/:id/ask).
  const card = jobId.startsWith("strategy:") ? jobId.slice("strategy:".length) : null;
  const nudge = jobId.startsWith("nudge:");
  const oid = jobId.startsWith("outreach:") ? jobId.slice("outreach:".length) : nudge ? jobId.slice("nudge:".length) : null;
  try {
    const messages = [...history, { role: "user", content: text }];
    const res = await fetch(oid ? `/api/outreach/${enc(oid)}/ask` : card ? "/api/strategy/ask" : jobPath(jobId, "/ask"), {
      method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", "X-OpenApply": "1" },
      body: JSON.stringify(oid ? { messages, ...(nudge ? { target: "nudge" } : {}) } : card ? { company: card, messages } : { messages, ...(t.focus ? { question: t.focus } : {}) }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `${res.status} ${res.statusText}`);
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const m = JSON.parse(line);
        if (m.error) throw new Error(m.error);
        if (m.done) turn.state = "done";
        if (m.text) { turn.content += m.text; askTick(jobId); }
        // the voice panel: a progress line while it grades and rewrites, then the reply with each version swapped for its best
        if (m.status) { turn.status = m.status; askRender(jobId); }
        // what this answer cost, when the provider reports it, shown under the reply and added to the session total
        if (m.usage) turn.usage = m.usage;
        if (m.final !== undefined) { Object.assign(turn, { content: m.final, panel: m.panel || [], status: null }); askRender(jobId); }
      }
    }
    if (turn.state !== "done") throw new Error("The answer was cut off. Ask again.");
  } catch (e) {
    turn.state = ctl.signal.aborted ? "stopped" : "error";
    if (turn.state === "error") turn.error = e.message;
  } finally {
    Object.assign(t, { busy: false, ctl: null });
    askRender(jobId);
    // a finished answer is saved for the next visit; a long thread is compacted on its own, like /compact
    if (turn.state === "done") {
      askPersist(jobId);
      if (S.ask.status?.compactAt && askTokens(t.turns) > S.ask.status.compactAt) askCompact(jobId, true);
    }
  }
}

/**
 * The Ask button beside a form question: asks what the "Help with" chip asks, about that question. A draft for it
 * goes straight into its field, unsaved, unless the user is typing there; a reply without one leaves the field alone.
 */
async function askAbout(q) {
  const jobId = S.drawer?.id;
  if (!jobId || !q || askThread(jobId).busy) return;
  const sent = askSend(jobId, HELP_ASK, q);
  $(".drawer #ask .ask-a:last-child")?.scrollIntoView({ block: "center", behavior: "smooth" });
  await sent;
  if (S.drawer?.id !== jobId || askThread(jobId).turns.at(-1)?.state !== "done") return;
  const reply = $$(".drawer .ask-a").at(-1);
  const card = reply && $$(".ask-draft", reply).find((c) => c.dataset.q === q);
  const field = $$(".drawer textarea[data-pack-q]").find((x) => x.dataset.packQ === q);
  if (!card || !field || field === document.activeElement || !askPlace(card)) return;
  askMarkUsed([card]);
  toast("Draft in the answer field, not saved yet. Edit it, then leave the field to save.");
}

/**
 * Ask on a card: opens the Ask panel inside a strategy card ("strategy:<company>") or a Ready to send message
 * ("outreach:<id>"), with a question he can edit before sending. One card panel is open at a time; the thread is kept
 * in the database and comes back on the next visit, like a job's.
 */
function askCard(key, prompt) {
  if (!key) return;
  if (S.askCard && S.askCard !== key) askCardClose();
  S.askCard = key;
  const t = askThread(key);
  if (!t.busy && prompt) t.draft = prompt;
  const root = askRoot(key), slot = root && $("[data-ask-slot]", root);
  if (!slot) return;
  slot.innerHTML = String(askPanel(key, null, true));
  const input = $("[data-ask-input]", slot);
  if (input) { autosize(input); input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  $(".askp", slot)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function askCardClose() {
  const root = S.askCard && askRoot(S.askCard);
  S.askCard = null;
  if (root) $("[data-ask-slot]", root).innerHTML = "";
}

/** Save a drafted message from Ask AI as the outreach draft's text (POST /api/outreach/:id), then repaint Outreach. */
async function askOutUse(btn) {
  const key = askKey(btn), o = outDraft(key);
  const text = ($(".ask-draft-text", btn.closest(".ask-draft"))?.textContent || "").trim();
  if (!o || !text) return;
  const lim = outLimit(o);
  if (lim && text.length > lim) return toast(`That version is ${text.length} characters, over the ${lim} limit.`, { err: true });
  btn.disabled = true;
  let r;
  try { r = await post(`/api/outreach/${enc(o.id)}`, o.nudgeFor ? { nudge: text, source: "ask" } : { message: text, source: "ask" }); } catch (e) { btn.disabled = false; return toast(e.message, { err: true }); }
  const t = askThread(key), turns = t.turns.filter((m) => m.role === "assistant"), els = $$(".ask-a", btn.closest(".askp"));
  (turns[els.indexOf(btn.closest(".ask-a"))].saved ||= new Set()).add(text);
  toast(r?.warnings?.length ? `Saved. ${r.warnings[0]}` : o.nudgeFor ? "Saved as the next nudge. Copy it when it is due." : "Saved as the message. Copy it when you are ready to send.");
  await refreshGlobals();
  if (S.route.name === "outreach") await VIEWS.outreach();
}

async function askOutFb(btn) {
  const key = askKey(btn), o = outDraft(key), card = btn.closest(".ask-draft");
  const text = ($(".ask-draft-text", card)?.textContent || "").trim();
  if (!o || !text) return;
  const turn = askThread(key).turns.filter((m) => m.role === "assistant")[$$(".ask-a", btn.closest(".askp")).indexOf(btn.closest(".ask-a"))];
  const withReason = btn.dataset.reason === "1", v = btn.dataset.verdict;
  const off = !withReason && btn.getAttribute("aria-pressed") === "true";
  try { await post(`/api/outreach/${enc(o.id)}/feedback`, { verdict: off ? null : v, text, ...(withReason ? { reason: $("[data-ask-fb]", card)?.value || "" } : {}) }); } catch (e) { return toast(e.message, { err: true }); }
  turn.rated ||= new Map();
  if (off) turn.rated.delete(text); else turn.rated.set(text, v);
  turn.fbOpen = !off && !withReason && v === "not_quite" ? text : null;
  if (withReason) delete (S.fbDraft ||= {}).ask;
  toast(off ? "Verdict removed." : withReason ? "Saved. New drafts will steer away from it." : v === "good" ? "Marked good. New drafts will be written more like it." : "Marked not quite. Say what is off if you like.");
  if (S.route.name === "outreach") await VIEWS.outreach();
  if (turn.fbOpen) $("[data-ask-fb]")?.focus();
}

/** Put one drafted answer into its pack field, unsaved. Returns the field, or null when it can't be edited now. */
function askPlace(card) {
  const wrap = $(".drawer .packtabs[data-edit]");
  const field = wrap && card.dataset.q && $$("textarea[data-pack-q]", wrap).find((x) => x.dataset.packQ === card.dataset.q);
  if (!field) return null;
  const panel = field.closest('[role="tabpanel"]');
  if (panel?.hidden) $(`[data-tab="${panel.id}"]`, wrap)?.click();
  field.value = $(".ask-draft-text", card)?.textContent || "";
  field.dataset.ai = field.value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  return field;
}
/** Remember which drafts of a reply went into fields, then redraw the log so their cards say so. */
function askMarkUsed(cards) {
  const t = askThread(S.drawer.id), turns = t.turns.filter((m) => m.role === "assistant");
  const els = $$(".drawer .ask-a");
  for (const c of cards) (turns[els.indexOf(c.closest(".ask-a"))].used ||= new Set()).add(c.dataset.q);
  $(".drawer [data-ask-log]").innerHTML = String(askLog(t, S.drawer.id));
}
/** One draft into its field for the user to edit; it saves like any other edit, when they leave the field. */
async function askUse(btn) {
  const card = btn.closest(".ask-draft");
  const field = askPlace(card);
  if (!field) {
    try { await navigator.clipboard.writeText($(".ask-draft-text", card)?.textContent || ""); toast("That answer can't be edited right now. Copied instead."); } catch { toast("That answer can't be edited right now."); }
    return;
  }
  askMarkUsed([card]);
  field.scrollIntoView({ block: "center", behavior: "smooth" });
  field.focus();
  toast("In the answer field, not saved yet. Edit it, then leave the field to save.");
}
/** Every draft of one reply into its own field. Drafts with no matching question stay where they are. */
function askUseAll(btn) {
  const cards = $$(".ask-draft", btn.closest(".ask-a")).filter((c) => askPlace(c));
  if (!cards.length) { toast("None of these match an answer you can edit right now."); return; }
  askMarkUsed(cards);
  const first = $$("textarea[data-pack-q]", $(".drawer .packtabs[data-edit]")).find((x) => x.dataset.packQ === cards[0].dataset.q);
  first.scrollIntoView({ block: "center", behavior: "smooth" });
  first.focus();
  toast(`${cards.length} answers in their fields, not saved yet. Read them through, then leave the field to save.`);
}

// ---------------------------------------------------------------------------
// Pack editing (drawer): answers and cover letter text, saved on blur, ⌘↵ or close

function autosize(t) {
  if (!t.offsetParent) return; // hidden tab: sized when shown
  t.style.height = "auto";
  t.style.height = `${t.scrollHeight + 2}px`;
}
function initPackEditors(root) {
  for (const t of $$(PACK_FIELDS, root)) { t.dataset.orig = t.value; autosize(t); }
}
const packDirty = () => $$(PACK_FIELDS).some((t) => t.value !== t.dataset.orig)
  || $$(TODO_FIELDS).some((t) => t.value !== t.dataset.orig && t.value.trim() && t.value !== t.dataset.known); // an empty field or an untouched known answer loses nothing
const packUnsaved = () => packDirty() || S.packSaves.size > 0 || S.packFailed.size > 0;
function saveState(t, state, msg = "") {
  const el = t.closest("[data-field]")?.querySelector(".save-state");
  if (!el) return;
  el.dataset.s = state;
  el.textContent = { saving: msg ? `${msg}…` : "Saving…", saved: "Saved", error: `Not saved: ${msg}`, "": "" }[state];
}
/**
 * Sends every edited field of the open drawer's pack, chained after this job's earlier saves. Edits are collected
 * now, so closing right after loses nothing. A field counts as saved (data-orig) only once the server took it.
 * Resolves to null when everything for this job saved, else the error message.
 */
function savePackEdits(jobId) {
  const wrap = $(".drawer .packtabs[data-edit]");
  const fields = wrap && wrap.dataset.job === jobId
    ? $$(PACK_FIELDS, wrap).filter((t) => t.value !== t.dataset.orig && t.value !== t.dataset.pending) : [];
  if (!fields.length) return (S.packSaves.get(jobId) || Promise.resolve(null)).then((err) => err || S.packFailed.get(jobId)?.error || null);
  const patch = {};
  const sent = fields.map((t) => t.value);
  for (const t of fields) {
    if ("packCover" in t.dataset) patch.coverLetter = t.value;
    else {
      (patch.answers ||= {})[t.dataset.packQ] = t.value;
      if (t.dataset.ai !== undefined && t.value === t.dataset.ai) (patch.fromAsk ||= []).push(t.dataset.packQ); // Ask's words, not the user's
    }
  }
  fields.forEach((t) => { t.dataset.pending = t.value; saveState(t, "saving"); });
  const settle = (t, i) => { if (t.dataset.pending === sent[i]) delete t.dataset.pending; };
  const run = async () => {
    let r;
    try { r = await api("PUT", jobPath(jobId, "/pack"), patch); }
    catch (e) {
      fields.forEach(settle);
      const gone = fields.filter((t) => !t.isConnected);
      fields.filter((t) => t.isConnected).forEach((t) => saveState(t, "error", e.message));
      if (gone.length) { // the drawer closed: keep the text so reopening the job puts it back
        const lost = S.packFailed.get(jobId) || { answers: {} };
        for (const t of gone) { if ("packCover" in t.dataset) lost.coverLetter = t.value; else lost.answers[t.dataset.packQ] = t.value; }
        S.packFailed.set(jobId, { ...lost, error: e.message });
      }
      toast(`Edits not saved: ${e.message}`, { err: true });
      return e.message;
    }
    fields.forEach((t, i) => { t.dataset.orig = sent[i]; settle(t, i); });
    const lost = S.packFailed.get(jobId); // drop only what this save sent: other failed edits stay kept
    if (lost) {
      if ("coverLetter" in patch) delete lost.coverLetter;
      for (const q of Object.keys(patch.answers || {})) delete lost.answers[q];
      if (lost.coverLetter === undefined && !Object.keys(lost.answers).length) S.packFailed.delete(jobId);
    }
    try { onPackSaved(jobId, r, fields); } catch (e) { console.error(e); } // saved either way: a redraw slip must not read as a failed save
    return null;
  };
  const chain = (S.packSaves.get(jobId) || Promise.resolve()).then(run);
  S.packSaves.set(jobId, chain);
  chain.then(() => { if (S.packSaves.get(jobId) === chain) S.packSaves.delete(jobId); });
  return chain;
}
/** Put edits whose save failed after the drawer closed back into the reopened editor, still unsaved. */
function restoreUnsaved(jobId, wrap) {
  const lost = S.packFailed.get(jobId);
  if (!lost || !wrap) return;
  S.packFailed.delete(jobId);
  for (const t of $$(PACK_FIELDS, wrap)) {
    const v = "packCover" in t.dataset ? lost.coverLetter : lost.answers[t.dataset.packQ];
    if (v === undefined || v === t.value) continue;
    t.value = v;
    autosize(t);
    saveState(t, "error", lost.error);
  }
}
function onPackSaved(jobId, r, fields) {
  const d = S.cache.get(jobId);
  if (d && r.status && r.status !== d.application?.status) { // the edit voided a filled form: drafted, Fill again
    S.cache.delete(jobId);
    toast("Saved. The filled form no longer matches, so fill it again before you approve.");
    return afterMutation();
  }
  const before = d?.pack ? packTodoList(d.pack).length : 0;
  if (d) d.pack = r.pack;
  const wrap = $(".drawer .packtabs[data-edit]");
  if (!wrap || wrap.dataset.job !== jobId || !d) {
    toast("Edits saved.");
    return;
  }
  const pack = r.pack, k = wrap.dataset.k;
  fields.forEach((t) => saveState(t, t.value === t.dataset.orig ? "saved" : ""));
  for (const t of $$("textarea[data-pack-q]", wrap)) {
    const row = t.closest(".qa-row"), q = t.dataset.packQ, st = qaState(pack, q);
    for (const c of ["todo", "review", "rewrite"]) row.classList.toggle(c, c === st);
    $(".qa-badges", row).innerHTML = String(qaBadges(pack, q, d.whyUs));
    $("[data-note]", row).innerHTML = String(qaNote(pack, q));
    $("[data-warns]", row).innerHTML = String(fieldWarns(pack, `the answer to "${q}"`));
  }
  const cw = $(".cover-edit [data-warns]", wrap);
  if (cw) cw.innerHTML = String(fieldWarns(pack, "the cover letter"));
  if (fields.some((t) => "packCover" in t.dataset)) $(".cover-preview", wrap).innerHTML = String(coverPreview(pack, jobId, `?v=${Date.now()}`));
  $("[data-todo-sum]", wrap).innerHTML = String(todoSummary(pack, k, d.whyUs));
  for (const b of $$("[data-tabname]", wrap)) { const n = $(".n", b); n?.remove(); b.insertAdjacentHTML("beforeend", String(tabCount(b.dataset.tabname, pack))); }
  $('[data-panel="checks"]', wrap).innerHTML = String(checksBlock(pack));
  syncFillButton(pack);
  if (before && !r.todos.length) toast("All to-dos done. Fill form is ready.");
}
/** Update the drawer's Fill button in place: replacing it mid-click (a save landing on blur) would swallow the click. */
function syncFillButton(pack) {
  const b = $('.drawer-actions [data-action="fill"]');
  if (!b) return;
  const todos = packTodoList(pack);
  const why = todos.length ? `Finish ${todoPhrase(todos)} first. Click to go to the first one.` : "";
  b.classList.toggle("primary", !todos.length);
  for (const [attr, v] of [["aria-disabled", "true"], ["aria-describedby", "fillWhy"], ["title", why]]) {
    if (todos.length) b.setAttribute(attr, v); else b.removeAttribute(attr);
  }
  const chip = $(".chip", b);
  if (!todos.length) chip?.remove();
  else if (chip) chip.textContent = `${todoPhrase(todos)} to finish`;
  else b.insertAdjacentHTML("beforeend", ` <span class="chip warn">${todoPhrase(todos)} to finish</span>`);
  let sr = $("#fillWhy");
  if (!sr) { b.insertAdjacentHTML("afterend", '<span class="sr" id="fillWhy"></span>'); sr = $("#fillWhy"); }
  sr.textContent = why;
}
/** Show one pack field: switch to its tab (and the letter's edit mode), scroll to it, focus it. */
function jumpPack(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const panel = el.closest('[role="tabpanel"]');
  if (panel?.hidden) $(`[data-tab="${panel.id}"]`)?.click();
  if (el.closest(".cover-edit")?.hidden) coverMode(panel, "edit");
  autosize(el);
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.focus({ preventScroll: true });
}
function coverMode(panel, v) {
  $$('[data-action="cover-mode"]', panel).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  $(".cover-preview", panel).hidden = v !== "preview";
  $(".cover-edit", panel).hidden = v !== "edit";
  if (v === "edit") { const t = $("textarea", panel); autosize(t); t.focus(); }
}
/** Fill asked for while TODOs remain: open the job and put the cursor in the first one instead of an error. */
async function showTodos(jobId) {
  if (S.drawer?.id !== jobId) { S.cache.delete(jobId); await openJob(jobId); }
  const first = $('.drawer [data-todo-sum] [data-action="jump-pack"]');
  const n = packTodoList(S.cache.get(jobId)?.pack).length;
  if (first) jumpPack(first.dataset.target);
  toast(n ? `Finish ${plural(n, "answer")} first. Only you can write ${n === 1 ? "it" : "them"}; then Fill form unlocks.` : "Finish the to-do answers first.");
}

// ---------------------------------------------------------------------------
// Draft / fill runs (started from the drawer or a pipeline row; neither ever submits)

const runBusy = (r) => r && (r.state === "queued" || r.state === "running");
/** The server refused a draft or fill as a repeat application (409): say why, and only an explicit click sends force. */
function dupeBlock(jobId) {
  const b = S.blocked.get(jobId);
  if (!b) return "";
  return html`<div class="dupe" role="alert">${icon("warn")}<div>
    <p><b>You already applied to this role.</b> ${b.kind === "draft" ? "Drafting" : "Filling"} stopped so it doesn't go in twice.</p>
    <ul>${b.priors.map((p) => html`<li>${priorLine(p)}</li>`)}</ul>
    <div class="dupe-acts"><button class="btn sm" data-action="force-run" data-id="${jobId}" data-kind="${b.kind}">Apply anyway</button><button class="btn sm ghost" data-action="unblock" data-id="${jobId}">Cancel</button></div>
  </div></div>`;
}
async function setBlocked(jobId, b) {
  if (b) S.blocked.set(jobId, b); else S.blocked.delete(jobId);
  if (S.drawer?.id === jobId) await openJob(jobId, true);
  if (S.route.name === "pipeline") {
    // The re-render starts from a skeleton and would leave the page at the top, the notice out of sight.
    const y = window.scrollY;
    await viewPipeline();
    window.scrollTo(0, y);
    if (b) $$(".dupe").find((el) => el.closest("[data-row]")?.dataset.id === jobId)?.scrollIntoView({ block: "nearest" });
  }
}
const RUN_VERB = { draft: "Drafting the pack with Claude", whyus: "Drafting your why-us answer from the posting and your resume", fill: "Filling the form in the browser", submit: "Submitting the form" };
function runLine(r) {
  if (!r) return "";
  if (runBusy(r)) return html`<div class="runline" role="status" aria-live="polite"><span class="spin" aria-hidden="true"></span><span>${RUN_VERB[r.kind]}<span class="muted"> · started ${ago(r.startedAt)}${r.kind === "draft" || r.kind === "whyus" ? ", usually a few minutes" : ""}</span></span></div>`;
  if (r.state === "failed") return html`<div class="runline bad" role="status">${icon("warn")}<span>${{ draft: "Draft", whyus: "Why-us draft", fill: "Fill", submit: "Submit" }[r.kind]} failed: ${r.error || "unknown error"}</span></div>`;
  if (r.kind === "submit") return html`<div class="runline ok" role="status">${icon("ok")}<span><b>Submitted.</b></span></div>`;
  if (r.kind === "fill" && r.result) {
    const x = r.result;
    return html`<div class="runline ok" role="status">${icon("ok")}<span><b>${plural(x.filled, "field")} filled</b>${x.missing.length ? html`, <b class="warn-t">${x.missing.length} required missing</b>: ${x.missing.join(", ")}` : ", nothing required missing"}.
      ${x.warnings.length > 0 && html`<span class="muted"> ${x.warnings.join(" · ")}</span>`} Check it in the browser window, then approve. Nothing is submitted until you do.</span></div>`;
  }
  return "";
}
function pollRun(jobId, prev) {
  clearTimeout(S.runPoll);
  S.runPoll = setTimeout(async () => {
    if (S.drawer?.id !== jobId) return;
    let r;
    try { r = (await get(jobPath(jobId, "/run"))).run; } catch { return pollRun(jobId, prev); }
    if (S.drawer?.id !== jobId) return;
    if (runBusy(r)) { const el = $(".runline"); if (el) el.outerHTML = String(runLine(r)); return pollRun(jobId, r); }
    S.cache.delete(jobId);
    if (r?.state === "done") toast(r.kind === "draft" ? "Pack drafted. Review the why-us draft and any to-dos, then fill the form." : r.kind === "whyus" ? "Why-us drafted. Read it, edit or keep it, then fill the form." : "Form filled. Review it, then approve.");
    else if (r?.state === "failed") toast(`${{ draft: "Draft", whyus: "Why-us draft" }[r.kind] || "Fill"} failed: ${r.error}`, { err: true });
    await afterMutation();
  }, 3000);
}
async function startRun(jobId, kind, force = false) {
  if (kind === "draft" && !force) {
    const d = await jobDetail(jobId).catch(() => null);
    const j = d?.job || {};
    const r = await confirmModal({
      title: "Draft a pack with Claude?",
      body: html`<p>Sonnet reads the posting and company brief for <b>${j.title || "this role"}</b> and writes a cover letter and answers in your voice. It runs in the background, usually a few minutes.</p>
        <p style="margin-top:10px">It attaches your base resume PDF as is and drafts <b>why us</b> from one true link between the company and your work, for you to review. Nothing is filled or sent.</p>`,
      ok: "Draft pack",
    });
    if (!r.ok) return;
  }
  if (kind === "fill") {
    const err = await savePackEdits(jobId);
    if (err) return toast(`Not filling: your edits did not save (${err}). Open the job, check them and save again.`, { err: true });
    const pack = S.cache.get(jobId)?.pack;
    if (pack && packTodoList(pack).length) return showTodos(jobId);
  }
  try { await post(jobPath(jobId, `/${kind}`), force ? { force: true } : {}); }
  catch (e) {
    if (e.status === 409 && e.data?.priorApplications?.length) return setBlocked(jobId, { kind, priors: e.data.priorApplications });
    if (kind === "fill" && /TODOs to finish/.test(e.message)) return showTodos(jobId);
    return toast(e.message, { err: true });
  }
  S.blocked.delete(jobId);
  S.cache.delete(jobId);
  toast(kind === "draft" ? "Drafting. You can close this; it keeps going." : "Opening the form in the browser. It fills, then stops before Submit.");
  await afterMutation();
}
/** Draft one why-us answer in the background (pending edits save first); it lands as a draft to review. */
async function draftWhyUs(jobId, q) {
  if (!jobId) return;
  const err = await savePackEdits(jobId);
  if (err) return toast(`Not drafting: your edits did not save (${err}).`, { err: true });
  try { await post(jobPath(jobId, "/why-us"), { question: q }); }
  catch (e) { return toast(e.message, { err: true }); }
  S.cache.delete(jobId);
  toast("Drafting your why-us answer. Nothing is filled or sent.");
  await afterMutation();
}
/**
 * Dismiss a review flag ("Fix before filling") from the job drawer or the Answers page: it stops blocking Fill and stays
 * dismissed when the review runs again. The toast's Undo brings it back.
 */
async function dismissProblem(btn, ref, undo = false, job = "") {
  const arow = btn?.closest(".arow");
  const jobId = job || btn?.closest(".packtabs")?.dataset.job || (arow && $(TODO_FIELDS, arow)?.dataset.todoJob);
  if (!jobId) return;
  let r;
  try { r = await api("PUT", jobPath(jobId, "/pack"), undo ? { undismiss: [ref] } : { dismiss: [ref] }); }
  catch (e) { return toast(`${undo ? "Not restored" : "Not dismissed"}: ${e.message}`, { err: true }); }
  const wrap = $(".drawer .packtabs[data-edit]");
  if (arow && document.contains(arow)) {
    // Answers page: redraw this row's flags from the fresh review; a row with nothing left to fix is done.
    S.cache.delete(jobId);
    $("[data-problems]", arow).innerHTML = "";
    $("[data-warns]", arow).innerHTML = String(fieldWarns(r.pack, `the answer to "${ref.question}"`));
    arow.classList.toggle("done", !r.todos.includes(ref.question));
    await refreshGlobals();
    const left = todoCount(), title = $("#view .title");
    if (title) title.textContent = left ? `${plural(left, "answer")} to write` : "Every answer is written";
  } else if (wrap?.dataset.job === jobId && S.cache.get(jobId)) onPackSaved(jobId, r, []);
  else { S.cache.delete(jobId); afterMutation(); }
  if (!undo) toast("Flag dismissed. Fill won't stop on it.", { action: "Undo", onAction: () => dismissProblem(arow && document.contains(arow) ? arow : null, ref, true, jobId) });
}
/** Keep a drafted answer as written: it stops counting as unfinished. */
async function keepDraft(jobId, q) {
  if (!jobId) return;
  const err = await savePackEdits(jobId); // an edit to this answer already reviews it
  if (err) return toast(`Not kept: your edits did not save (${err}).`, { err: true });
  const d = S.cache.get(jobId);
  if (d?.pack && !d.pack.drafted?.[q]) return;
  let r;
  try { r = await api("PUT", jobPath(jobId, "/pack"), { reviewed: [q] }); }
  catch (e) { return toast(`Not kept: ${e.message}`, { err: true }); }
  const wrap = $(".drawer .packtabs[data-edit]");
  onPackSaved(jobId, r, wrap ? $$("textarea[data-pack-q]", wrap).filter((t) => t.dataset.packQ === q) : []);
  if (r.todos.length) toast("Kept.");
}
function closeDrawer() {
  if (!S.drawer) return;
  savePackEdits(S.drawer.id); // collects pending edits before the panel goes; the save lands after
  const rf = S.drawer.returnFocus;
  S.drawer = null;
  clearTimeout(S.runPoll);
  $("#drawerRoot").innerHTML = "";
  $("#drawerRoot").onkeydown = null;
  $(".shell").inert = false; // before returning focus: an inert element cannot take it
  if (rf && document.contains(rf)) rf.focus({ preventScroll: true });
}

function intelPanel(intel, j) {
  const s = intel?.signals || {};
  const dept = Object.entries(s.byDepartment || {}).filter(([, n]) => typeof n === "number" && n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = Math.max(1, ...dept.map(([, n]) => n));
  const list = (arr) => (Array.isArray(arr) ? arr.filter(Boolean) : []);
  const why = list(intel.whyNow), proof = list(intel.proofOfWorkIdeas), qs2 = list(intel.questionsToAsk), notes = list(s.notes);
  const net = typeof s.newLast30d === "number" && typeof s.closedLast30d === "number" ? s.newLast30d - s.closedLast30d : null;
  if (!why.length && !proof.length && !dept.length && s.openRoles == null) return "";
  // Sections that hold only the same defaults for every company go last, under a closed disclosure.
  const generic = new Set(list(intel.generic));
  const whyCard = why.length > 0 && html`<div class="card wide"><h4>Why they're hiring now</h4><ul class="whynow">${why.map((w) => html`<li>${w}</li>`)}</ul></div>`;
  const proofCard = proof.length > 0 && html`<div class="card"><h4>Proof of work ideas</h4><ul>${proof.map((p) => html`<li>${p}</li>`)}</ul></div>`;
  const qsCard = qs2.length > 0 && html`<div class="card ${proof.length && generic.has("proofOfWorkIdeas") === generic.has("questionsToAsk") ? "wide" : ""}"><h4>Questions to ask</h4><ul>${qs2.map((q) => html`<li>${q}</li>`)}</ul></div>`;
  const later = [["whyNow", whyCard], ["proofOfWorkIdeas", proofCard], ["questionsToAsk", qsCard]].filter(([k, c]) => c && generic.has(k)).map(([, c]) => c);
  return html`<section class="dsec"><h3>Company intel <span class="aside">from ${j.company}'s public board</span></h3>
    <div class="intel">
      ${!generic.has("whyNow") && whyCard}
      <div class="card ${generic.has("proofOfWorkIdeas") && generic.has("questionsToAsk") ? "wide" : ""}"><h4>Hiring momentum</h4>
        <div class="momentum">
          ${s.openRoles != null && html`<div><b>${fmtN(s.openRoles)}</b><span>open roles</span></div>`}
          ${s.newLast30d != null && html`<div><b class="${net > 0 ? "up" : ""}">+${fmtN(s.newLast30d)}</b><span>new in 30 days</span></div>`}
          ${typeof s.remoteShare === "number" && html`<div><b>${Math.round(s.remoteShare * 100)}%</b><span>remote</span></div>`}
        </div>
        ${dept.length > 0 && html`<div class="bars" aria-label="Open roles by department">${dept.map(([k, n]) => html`<div class="bar"><span class="lbl" title="${k}">${k}</span><span class="trk"><span class="fill" style="display:block;width:${((n / max) * 100).toFixed(0)}%"></span></span><span class="n">${n}</span></div>`)}</div>`}
        ${notes.length > 0 && html`<ul style="margin-top:12px;font-size:12.5px">${notes.map((n) => html`<li>${n}</li>`)}</ul>`}
      </div>
      ${!generic.has("proofOfWorkIdeas") && proofCard}
      ${!generic.has("questionsToAsk") && qsCard}
    </div>
    ${later.length > 0 && html`<details class="intel-generic"><summary>General ideas, not specific to ${j.company}</summary><div class="intel">${later}</div></details>`}</section>`;
}

// ---------------------------------------------------------------------------
// modal, toast, zoom

let modalOpen = false;
function confirmModal({ title, body, ok = "Confirm", cancel = "Cancel", input, danger = false }) {
  return new Promise((resolve) => {
    modalOpen = true;
    const prev = document.activeElement;
    const root = $("#modalRoot");
    root.innerHTML = String(html`<div class="modal-wrap"><div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="mh" aria-describedby="mb">
      <div class="modal-body"><h2 id="mh">${title}</h2><div id="mb">${body}</div>
        ${input && html`<label class="sr" for="mtext">${input}</label><textarea class="input" id="mtext" rows="3" placeholder="${input}"></textarea>`}</div>
      <div class="modal-foot">${cancel && html`<button class="btn" data-m="cancel">${cancel}</button>`}<button class="btn ${danger ? "" : "primary"}" data-m="ok">${ok} <kbd>↵</kbd></button></div></div></div>`);
    const done = (okv) => {
      const text = $("#mtext")?.value.trim() || "";
      root.innerHTML = "";
      modalOpen = false;
      document.removeEventListener("keydown", onKey, true);
      if (prev && document.contains(prev)) prev.focus({ preventScroll: true });
      resolve({ ok: okv, text });
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === "Enter" && !(e.target.tagName === "TEXTAREA" && !e.metaKey && !e.ctrlKey) && !(e.target.tagName === "BUTTON" && e.target.dataset.m === "cancel")) { e.preventDefault(); e.stopPropagation(); done(true); }
      else if (e.key === "Tab") {
        const f = $$("button, textarea", root);
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      } else e.stopPropagation();
    };
    document.addEventListener("keydown", onKey, true);
    root.querySelector(".modal-wrap").addEventListener("click", (e) => {
      if (e.target.classList.contains("modal-wrap")) done(false);
      const m = e.target.closest("[data-m]");
      if (m) done(m.dataset.m === "ok");
    });
    ($("#mtext") || $('[data-m="ok"]', root)).focus();
  });
}

function toast(msg, { action, onAction, err = false, ms = 5200 } = {}) {
  const box = $("#toasts");
  const el = document.createElement("div");
  el.className = `toast ${err ? "err" : ""}`;
  el.innerHTML = String(html`<span>${msg}</span>${action && html`<button type="button">${action}</button>`}`);
  box.append(el);
  const kill = () => { el.classList.add("out"); setTimeout(() => el.remove(), 200); };
  const t = setTimeout(kill, ms);
  if (action) $("button", el).addEventListener("click", async () => { clearTimeout(t); kill(); try { await onAction(); } catch (e) { toast(e.message, { err: true }); } });
}

function zoom(src) {
  const root = $("#modalRoot");
  modalOpen = true;
  root.innerHTML = String(html`<div class="zoom-wrap" role="dialog" aria-modal="true" aria-label="Form screenshot" tabindex="-1"><img src="${src}" alt="Form screenshot, enlarged"></div>`);
  const w = $(".zoom-wrap", root);
  const close = () => { root.innerHTML = ""; modalOpen = false; document.removeEventListener("keydown", k, true); };
  const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", k, true);
  w.addEventListener("click", close);
  w.focus();
}

function shortcuts() {
  const rows = [[[IS_MAC ? "⌘" : "Ctrl", "K"], "Find anything: people, companies, applications, answers"], [["/"], "Search every role"], [["j"], "Next item"], [["k"], "Previous item"], [["↵"], "Open selected"], [["a"], "Approve selected application"], [["x"], "Not this one"], [["s"], "Save selected role"], [["g", "t"], "Today"], [["g", "b"], "Scoreboard"], [["g", "r"], "Review"], [["g", "w"], "Answers to write"], [["g", "m"], "Matches"], [["g", "o"], "Outreach"], [["g", "p"], "Pipeline"], [["g", "f"], "Profile"], [["g", "e"], "Settings"], [["g", "c"], "Captchas"], [["Esc"], "Close panel"]];
  confirmModal({ title: "Keyboard shortcuts", body: html`<dl class="shortcuts">${rows.map(([keys, l]) => html`<dt>${keys.map((k) => html`<kbd>${k}</kbd>`)}</dt><dd>${l}</dd>`)}</dl>`, ok: "Got it", cancel: "Close" });
}

// ---------------------------------------------------------------------------
// sync

async function syncNow() {
  if (S.syncing) return;
  try { await post("/api/sync"); } catch (e) { return toast(e.message, { err: true }); }
  S.syncing = true;
  renderChrome();
  if (S.route.name === "today") await viewToday();
  toast("Syncing every board in the background.");
  let st = { running: true };
  for (let i = 0; i < 400 && st.running; i++) {
    await sleep(1500);
    try { st = await get("/api/sync"); } catch { break; }
  }
  S.syncing = false;
  const r = st?.lastReport;
  toast(r ? `Sync done: ${plural(r.newJobs ?? 0, "new role")}, ${fmtN(r.closed ?? 0)} closed${r.failed ? `, ${r.failed} boards failed` : ""}.` : "Sync finished.");
  await refreshGlobals();
  if (["today", "matches", "search"].includes(S.route.name)) await VIEWS[S.route.name]();
}

// ---------------------------------------------------------------------------
// selection + keyboard

/** Outreach one at a time: show the next (1) or previous (-1) card of Ready to send (group "out") or Nudges ("nudge"). False at either end. */
async function stepOne(d, group = "out") {
  const idx = group === "nudge" ? "nudgeIdx" : "outIdx";
  const n = $$(`.one-at-a-time[data-group="${group}"] .num`)[0]?.textContent.match(/of (\d+)/);
  if (!n || S[idx] + d < 0 || S[idx] + d >= Number(n[1])) return false;
  S[idx] += d;
  await viewOutreach();
  const i = rowsEls().findIndex((r) => r.dataset.one === group);
  if (i >= 0) { S.sel = i; applySel(false); }
  return true;
}
function rowsEls() { return $$("#view [data-row]"); }
function applySel(scroll = true) {
  const rows = rowsEls();
  if (!rows.length) return;
  S.sel = Math.min(Math.max(0, S.sel), rows.length - 1);
  rows.forEach((r, i) => r.classList.toggle("is-sel", i === S.sel));
  if (scroll) rows[S.sel].scrollIntoView({ block: "nearest", behavior: "smooth" });
}
async function moveSel(delta) {
  const rows = rowsEls();
  if (!rows.length) return;
  S.sel = Math.min(Math.max(0, S.sel + delta), rows.length - 1);
  if (S.route.name === "review") { await pickReview(S.sel); return; }
  applySel(true);
}
async function pickReview(i) {
  S.reviewSel = i;
  S.sel = i;
  $$(".rail-item").forEach((el, k) => { el.classList.toggle("is-sel", k === i); el.setAttribute("aria-selected", String(k === i)); });
  $$(".rail-item")[i]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  await renderSheet();
}
function selected() {
  if (S.drawer) {
    const d = S.cache.get(S.drawer.id);
    return { id: S.drawer.id, status: d?.application?.status || "" };
  }
  const r = rowsEls()[S.sel];
  return r ? { id: r.dataset.id, status: r.dataset.status, el: r } : null;
}

let gPending = 0;
document.addEventListener("keydown", async (e) => {
  if (modalOpen) return;
  const tag = e.target.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target.isContentEditable;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && S.route.name === "profile") { e.preventDefault(); if (S.profileDirty) saveProfile(); return; }
  // the why box under Not quite: Enter saves, Shift+Enter is a new line, Escape closes without saving
  if (e.target.matches?.("[data-out-fb], [data-ask-fb]") && !e.isComposing) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); fbSkipUntil = Date.now() + 1000; e.target.closest(".fb-why")?.querySelector('[data-reason="1"], [data-action="out-fb-reason"]')?.click(); return; }
    if (e.key === "Escape") {
      e.preventDefault(); fbSkipUntil = Date.now() + 1000;
      if (e.target.matches("[data-out-fb]")) { delete (S.fbDraft ||= {})[`out:${e.target.dataset.outFb}`]; S.outFb = null; await VIEWS.outreach(); }
      else { delete (S.fbDraft ||= {}).ask; for (const t of Object.values(S.ask || {})) for (const m of t.turns || []) m.fbOpen = null; if (S.route.name === "outreach") await VIEWS.outreach(); }
      return;
    }
  }
  if (e.key === "Escape") {
    if (S.drawer) { e.preventDefault(); closeDrawer(); return; }
    if (typing) e.target.blur();
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (gPending && Date.now() - gPending < 1200) {
    gPending = 0;
    const map = { t: "today", b: "scoreboard", r: "review", w: "answers", m: "matches", o: "outreach", p: "pipeline", s: "search", f: "profile", e: "settings", c: "captchas" };
    if (map[k]) { e.preventDefault(); closeDrawer(); go(map[k]); }
    return;
  }
  if (k === "g") { gPending = Date.now(); return; }
  if (k === "/") {
    e.preventDefault();
    closeDrawer();
    const local = S.route.name === "search" ? $("#sq") : S.route.name === "matches" ? $("#mq") : null;
    (local || $("#q")).focus();
    (local || $("#q")).select();
    return;
  }
  if (k === "?") { e.preventDefault(); shortcuts(); return; }
  if (S.drawer && (k === "j" || k === "k")) return;
  // Outreach one at a time: j/k on the shown Ready to send card step through the drafts, then move on past either end
  if ((k === "j" || k === "k") && S.route.name === "outreach" && rowsEls()[S.sel]?.dataset.one && await stepOne(k === "j" ? 1 : -1, rowsEls()[S.sel].dataset.one)) return;
  if (k === "j" || k === "ArrowDown" && !S.drawer && rowsEls().length) { if (k === "ArrowDown") e.preventDefault(); return moveSel(1); }
  if (k === "k" || k === "ArrowUp" && !S.drawer && rowsEls().length) { if (k === "ArrowUp") e.preventDefault(); return moveSel(-1); }
  const cur = selected();
  if (k === "Enter" && cur?.el && !S.drawer && document.activeElement === document.body) {
    e.preventDefault();
    if (cur.el.dataset.open === "review") go("review", { job: cur.id });
    else if (cur.el.dataset.open === "drawer") openJob(cur.id);
    return;
  }
  if (k === "a" && cur) {
    if (cur.status === "filled") { e.preventDefault(); return approveJob(cur.id); }
    if (cur.status) toast(`Only filled applications can be approved. This one is ${(STATUS_LABEL[cur.status] || cur.status).toLowerCase()}.`);
    return;
  }
  if (k === "x" && cur?.status === "filled") { e.preventDefault(); return rejectJob(cur.id); }
  if (k === "s" && cur && !cur.status && (S.drawer || ["matches", "search"].includes(S.route.name))) { e.preventDefault(); return saveJob(cur.id); }
});

// ---------------------------------------------------------------------------
// delegated events

document.addEventListener("click", async (e) => {
  const a = e.target.closest("[data-action]");
  const row = e.target.closest("[data-row]");
  if (!a && row && !e.target.closest("a, button, select, input, label, summary")) {
    S.sel = rowsEls().indexOf(row);
    applySel(false);
    if (row.dataset.open === "drawer") openJob(row.dataset.id);
    else if (row.dataset.open === "review") go("review", { job: row.dataset.id });
    return;
  }
  if (!a) return;
  const act = a.dataset.action;
  if (a.tagName === "SELECT") return;
  if (row) { S.sel = rowsEls().indexOf(row); }
  switch (act) {
    case "open-job": e.preventDefault(); openJob(a.dataset.id); break;
    case "close-drawer": closeDrawer(); break;
    case "approve": approveJob(a.dataset.id); break;
    case "draft": case "fill": e.stopPropagation(); startRun(a.dataset.id, act); break;
    case "out-improve": if (S.askCard !== a.dataset.key) askCard(a.dataset.key); askSend(a.dataset.key, a.dataset.ask); break;
    case "ask-suggest": askSend(askKey(a) || S.drawer?.id, a.dataset.ask, a.dataset.q || null); break;
    case "ask-about": askAbout(a.dataset.q); break;
    case "ask-unfocus": { const k = askKey(a); if (k) { askThread(k).focus = null; askRender(k, true); } break; }
    case "ask-stop": { const k = askKey(a); if (k) askThread(k).ctl?.abort(); break; }
    case "ask-new": { const k = askKey(a); if (k) { S.ask.threads.delete(k); askClear(k); askRender(k, true); } break; }
    case "ask-compact": { const k = askKey(a); if (k) askCompact(k, false); break; }
    case "ask-card": if (S.askCard === a.dataset.key && a.dataset.toggle) askCardClose(); else askCard(a.dataset.key, a.dataset.ask); break;
    case "ask-out-use": askOutUse(a); break;
    case "ask-out-fb": askOutFb(a); break;
    case "ask-card-close": askCardClose(); break;
    case "ask-use": askUse(a); break;
    case "ask-use-all": askUseAll(a); break;
    case "ask-copy": {
      const text = a.dataset.i !== undefined ? askThread(askKey(a)).turns[Number(a.dataset.i)]?.content : $(".ask-draft-text", a.closest(".ask-draft"))?.textContent;
      try { await navigator.clipboard.writeText(text || ""); toast("Copied."); } catch { toast("Copy failed. Select the text and copy it."); }
      break;
    }
    case "pack-draft": {
      const t = $(`textarea[data-pack-q="${CSS.escape(a.dataset.q)}"]`, a.closest(".qa-row"));
      if (t) draftTodo(t, a.closest(".packtabs")?.dataset.job);
      break;
    }
    case "whyus": draftWhyUs(a.closest(".packtabs")?.dataset.job || a.dataset.job, a.dataset.q); break;
    case "use-suggested": { // put the profile's value in the field and save it through the pack PUT, like a typed edit
      const t = $(`textarea[data-pack-q="${CSS.escape(a.dataset.q)}"]`, a.closest(".qa-row"));
      if (t) { t.value = a.dataset.v; savePackEdits(a.closest(".packtabs")?.dataset.job); }
      break;
    }
    case "dismiss-problem": dismissProblem(a, { question: a.dataset.q, problem: a.dataset.p }); break;
    case "keep-draft": keepDraft(a.closest(".packtabs")?.dataset.job, a.dataset.q); break;
    case "refill": e.stopPropagation(); e.preventDefault(); refill(a.dataset.id); break;
    case "todo-all": useForAll(a); break;
    case "todo-known": saveKnown(a); break;
    case "todo-draft-all": draftAllTodos(a); break;
    case "todo-draft": draftTodo($(TODO_FIELDS, a.closest(".arow"))); break;
    case "todo-restore": restoreTodo(a); break;
    case "todo-opt": pickOpt(a); break;
    case "force-run": e.stopPropagation(); startRun(a.dataset.id, a.dataset.kind, true); break;
    case "unblock": e.stopPropagation(); setBlocked(a.dataset.id, null); break;
    case "reject": rejectJob(a.dataset.id); break;
    case "withdraw": e.stopPropagation(); setStatus(a.dataset.id, "withdrawn", "posting closed"); break;
    case "save": e.stopPropagation(); saveJob(a.dataset.id); break;
    case "sync": syncNow(); break;
    case "shortcuts": shortcuts(); break;
    case "reload": route(); break;
    case "pick": pickReview(Number(a.dataset.i)); break;
    case "zoom": zoom(a.dataset.src); break;
    case "more": S.sf.offset = (S.searchJobs || []).length; viewSearch(true); break;
    case "pipe-filter": S.pipeFilter = a.dataset.v || null; history.replaceState(null, "", "#/pipeline"); S.route.params = {}; viewPipeline(); break;
    case "out-filter": S.outFilter = a.dataset.v; viewOutreach(); break;
    case "out-one": S.outOne = !S.outOne; localStorage.setItem("openapply.outreach.oneAtATime", S.outOne ? "1" : "0"); viewOutreach(); break;
    case "nudge-one": S.nudgeOne = !S.nudgeOne; localStorage.setItem("openapply.outreach.nudgesOneAtATime", S.nudgeOne ? "1" : "0"); viewOutreach(); break;
    case "out-step": stepOne(Number(a.dataset.d), a.dataset.group || "out"); break;
    case "out-notes": {
      const open = document.getElementById(a.getAttribute("aria-controls"))?.classList.toggle("open");
      a.setAttribute("aria-expanded", String(!!open)); a.textContent = open ? "Show less" : "Show more"; break;
    }
    case "out":
      if (a.dataset.followed) updateOutreach(a.dataset.id, { followedUp: true }, "Nudge logged. The next one shows up in Nudges.");
      else updateOutreach(a.dataset.id, { status: a.dataset.status }, a.dataset.status === "meeting" ? "Meeting logged. Nice." : a.dataset.status === "accepted" ? "Marked accepted. Nudges now read as a message to a connection." : a.dataset.status === "closed" || a.dataset.status === "no_reply" ? (a.dataset.msg || "Skipped.") : "Marked as replied.", a.dataset.prev);
      break;
    case "drop-nudge": dropNudge(JSON.parse(a.dataset.ids)); break;
    case "out-edit": S.outEdit = Number(a.dataset.id); await VIEWS.outreach(); { const t = $(`[data-out-edit="${a.dataset.id}"]`); if (t) { autosize(t); t.focus(); t.setSelectionRange(t.value.length, t.value.length); } } break;
    case "out-edit-cancel": S.outEdit = null; await VIEWS.outreach(); break;
    case "out-fb": {
      // Good / Not quite on a draft. Pressing the one that is already set takes it back.
      const id = Number(a.dataset.id), v = a.dataset.verdict, on = a.getAttribute("aria-pressed") === "true";
      try { await post(`/api/outreach/${enc(id)}/feedback`, { verdict: on ? null : v }); } catch (e) { toast(e.message, { err: true }); break; }
      S.outFb = !on && v === "not_quite" ? id : null;
      toast(on ? "Verdict removed." : v === "good" ? "Marked good. New drafts will be written more like it." : "Marked not quite. Say what is off if you like.");
      await VIEWS.outreach();
      if (S.outFb) { const t = $(`[data-out-fb="${id}"]`); if (t) { autosize(t); t.focus(); } }
      break;
    }
    case "panel-open": { const st = panelState(a.dataset.key); st.open = !st.open; await VIEWS.outreach(); break; }
    case "panel-grade": {
      a.disabled = true; a.textContent = "Grading…";
      await panelGrade(a.dataset.id, a.dataset.target, !!a.dataset.fresh);
      await VIEWS.outreach();
      break;
    }
    case "panel-grade-all": {
      if (S.gradingAll) break;
      const todo = S.drafts.filter((o) => !o.grade);
      let done = 0;
      S.gradingAll = `0 of ${todo.length}`; a.textContent = `Grading ${S.gradingAll}`; a.disabled = true;
      const queue = [...todo];
      const worker = async () => { for (let o; (o = queue.shift());) { await panelGrade(o.id, "message"); done++; S.gradingAll = `${done} of ${todo.length}`; const b = $('[data-action="panel-grade-all"]'); if (b) b.textContent = `Grading ${S.gradingAll}`; } };
      await Promise.all([worker(), worker()]);
      S.gradingAll = null;
      toast(`Graded ${plural(done, "draft")}.`);
      await VIEWS.outreach();
      break;
    }
    case "panel-run": await panelRun(a); break;
    case "panel-dismiss": { const st = panelState(a.dataset.key); st.result = null; await VIEWS.outreach(); break; }
    case "panel-use": {
      const key = `${a.dataset.target}:${a.dataset.id}`, st = panelState(key), text = st.result?.best?.text;
      if (!text) break;
      try { await post(`/api/outreach/${enc(a.dataset.id)}`, a.dataset.target === "nudge" ? { nudge: text, source: "ask" } : { message: text, source: "ask" }); } catch (e) { toast(e.message, { err: true }); break; }
      st.result = null;
      toast("Saved the panel's version. Edit it if anything is off: your edits teach the lessons.");
      await VIEWS.outreach();
      break;
    }
    case "lesson-keep": case "lesson-drop": {
      const keep = a.dataset.action === "lesson-keep", t = $(`[data-lesson="${a.dataset.id}"]`);
      try { await post(`/api/lessons/${enc(a.dataset.id)}`, { keep, ...(keep && t ? { text: t.value } : {}) }); } catch (e) { toast(e.message, { err: true }); break; }
      toast(keep ? "Kept. New drafts and the panel follow it." : "Dropped.");
      await VIEWS.outreach();
      break;
    }
    case "out-fb-reason": {
      const id = Number(a.dataset.id), t = $(`[data-out-fb="${id}"]`);
      try { await post(`/api/outreach/${enc(id)}/feedback`, { verdict: "not_quite", reason: (t?.value || "").trim() }); } catch (e) { toast(e.message, { err: true }); break; }
      delete (S.fbDraft ||= {})[`out:${id}`];
      S.outFb = null; toast("Reason saved. New drafts will steer away from it."); await VIEWS.outreach();
      break;
    }
    case "out-fb-edit": {
      S.outFb = Number(a.dataset.id); await VIEWS.outreach();
      const t = $(`[data-out-fb="${a.dataset.id}"]`); if (t) { autosize(t); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
      break;
    }
    case "out-fb-close": S.outFb = null; await VIEWS.outreach(); break;
    case "nudge-edit": S.nudgeEdit = Number(a.dataset.id); await VIEWS.outreach(); { const t = $(`[data-nudge-edit="${a.dataset.id}"]`); if (t) { autosize(t); t.focus(); t.setSelectionRange(t.value.length, t.value.length); } } break;
    case "nudge-edit-cancel": S.nudgeEdit = null; await VIEWS.outreach(); break;
    case "nudge-edit-save": {
      const t = $(`[data-nudge-edit="${a.dataset.id}"]`);
      if (!t) break;
      let r;
      try { r = await post(`/api/outreach/${enc(a.dataset.id)}`, { nudge: t.value.trim() }); } catch (e) { toast(e.message, { err: true }); break; }
      S.nudgeEdit = null;
      toast(r?.warnings?.length ? `Saved. ${r.warnings[0]}` : t.value.trim() ? "Nudge saved. Copy it when it is due." : "Nudge cleared.");
      await VIEWS.outreach();
      break;
    }
    case "out-edit-save": {
      const t = $(`[data-out-edit="${a.dataset.id}"]`);
      if (!t) break;
      const text = t.value.trim();
      if (!text) { toast("A message can't be empty.", { err: true }); break; }
      try { await post(`/api/outreach/${enc(a.dataset.id)}`, { message: text }); } catch (e) { toast(e.message, { err: true }); break; }
      S.outEdit = null;
      toast("Saved. Ask AI will learn from your edit.");
      await refreshGlobals();
      await VIEWS.outreach();
      break;
    }
    case "contact-edit": {
      // metadata only: where to reach the person. The message, status and clock stay as they are.
      const v = prompt(`LinkedIn profile URL for ${a.dataset.person} (leave empty to clear)`, a.dataset.contact || "");
      if (v == null || v.trim() === (a.dataset.contact || "")) break;
      updateOutreach(a.dataset.id, { contact: v.trim() }, v.trim() ? "Profile saved." : "Profile cleared.");
      break;
    }
    case "out-sent": updateOutreach(a.dataset.id, { status: "sent" }, "Logged as sent. Nudge 1 is due in four days."); break;
    case "mf-withdrawn": S.mfShowWithdrawn = !S.mfShowWithdrawn; viewMatches(); break;
    case "mf-applied": S.mf.applied = !S.mf.applied; a.setAttribute("aria-pressed", String(S.mf.applied)); viewMatches(); break;
    case "mf-remote": S.mf.remote = a.dataset.v === "1"; $$('[data-action="mf-remote"]').forEach((b) => b.setAttribute("aria-pressed", String(b === a))); viewMatches(); break;
    case "sf-remote": S.sf.remote = a.dataset.v === "1"; S.sf.anywhere = a.dataset.v === "any"; $$('[data-action="sf-remote"]').forEach((b) => b.setAttribute("aria-pressed", String(b === a))); viewSearch(); break;
    case "sf-eu": S.sf.eu = !S.sf.eu; viewSearch(); break;
    case "pf-kind": S.pf.kind = a.dataset.v; viewPipeline(true); break;
    case "sf-sort-score": S.sf.sort = S.sf.sort === "score" ? "best" : "score"; viewSearch(); break;
    case "sf-show": {
      const v = a.dataset.v;
      if (v === "anywhere") S.sf.anywhere = true; else if (v === "min") S.sf.min = ""; else if (v === "interns") S.sf.interns = true;
      viewSearch();
      break;
    }
    case "jump-pack": jumpPack(a.dataset.target); break;
    case "jump-field": jumpField(a.dataset.target); break;
    case "cover-mode": coverMode(a.closest('[role="tabpanel"]'), a.dataset.v); break;
    case "expand-desc": $("#desc")?.classList.remove("clamp"); a.remove(); break;
    case "copy": {
      const text = a.dataset.text || "";
      try { await navigator.clipboard.writeText(text); toast(a.dataset.msg || "Copied. Paste it to your agent."); }
      catch { toast("Copy failed. Select the text and copy it."); }
      break;
    }
    case "tag-rm": {
      const box = a.closest(".tags");
      const v = a.closest(".tag").dataset.v;
      box.dataset.values = JSON.stringify(JSON.parse(box.dataset.values || "[]").filter((x) => x !== v));
      a.closest(".tag").remove();
      markDirty();
      break;
    }
    case "answer-rm": a.closest("[data-saved-row], [data-avoid-row]").hidden = true; markDirty(); break;
    case "avoid-add": {
      const list = $(a.dataset.v === "claim" ? "#avoid-claims" : "#avoid-names");
      list.insertAdjacentHTML("beforeend", String(a.dataset.v === "claim" ? avoidClaimRow() : avoidNameRow()));
      $("input", list.lastElementChild).focus();
      markDirty();
      break;
    }
    case "profile-reset": S.profileDirty = false; viewProfile(); break;
    case "ask-clear-key":
      try { S.ask.config = await api("PUT", "/api/ask/config", { apiKey: "" }); }
      catch (err) { toast(err.message, { err: true }); break; }
      S.ask.status = S.ask.config.status;
      toast("Saved API key removed.");
      viewProfile();
      break;
    case "cap-reopen": {
      a.disabled = true;
      try { await post(`/api/captchas/${enc(a.dataset.id)}/reopen`); toast("Reopened the form in the browser. Clear the challenge there, then mark it cleared."); }
      catch (e) { toast(e.message, { err: true }); a.disabled = false; break; }
      await refreshGlobals(); await VIEWS.captchas();
      break;
    }
    case "cap-solve": {
      const host = solverHost(a);
      if (!host) break;
      host.hidden = false;
      host.classList.add("open");
      a.disabled = true;
      await mountSolver(host, a.dataset.id);
      a.disabled = false;
      break;
    }
    case "cap-solve-close": {
      const host = solverHost(a);
      if (host) { host.hidden = true; host.classList.remove("open"); host.innerHTML = ""; }
      break;
    }
    case "cap-solve-refresh": {
      const host = solverHost(a);
      if (host) await mountSolver(host, a.dataset.id);
      break;
    }
    case "cap-solve-verify": {
      const host = solverHost(a);
      if (host) await sendSolve(host, a.dataset.id, [{ kind: "verify" }]);
      break;
    }
    case "cap-solve-text": {
      const host = solverHost(a);
      if (!host) break;
      const value = ($("[data-solve-input]", host)?.value || "").trim();
      if (!value) { toast("Type the answer first.", { err: true }); break; }
      await sendSolve(host, a.dataset.id, [{ kind: "text", value }, { kind: "verify" }]);
      break;
    }
    case "cap-solved": case "cap-skip": {
      const next = act === "cap-solved" ? "solved" : "skipped";
      try { await post(`/api/captchas/${enc(a.dataset.id)}`, { status: next }); } catch (e) { toast(e.message, { err: true }); break; }
      toast(next === "solved" ? "Marked cleared. The application can move on." : "Skipped. It stays out of the list.");
      await refreshGlobals(); await VIEWS.captchas();
      break;
    }
    case "push-test": {
      const msg = $("#push-msg");
      a.disabled = true;
      try {
        const r = await post("/api/push/test");
        const text = r?.sent ? "Test sent. Check your phone." : "No device is subscribed yet.";
        if (msg) { msg.textContent = text; msg.hidden = false; msg.classList.toggle("bad", !r?.sent); }
      } catch (err) { if (msg) { msg.textContent = err.message; msg.hidden = false; msg.classList.add("bad"); } }
      a.disabled = false;
      break;
    }
  }
  if (e.target.closest("[data-tab]")) { /* handled below */ }
});

// tabs
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab]");
  if (!t) return;
  const wrap = t.closest(".packtabs");
  $$("[data-tab]", wrap).forEach((b) => b.setAttribute("aria-selected", String(b === t)));
  $$('[role="tabpanel"]', wrap).forEach((p) => { p.hidden = p.id !== t.dataset.tab; });
  $$(PACK_FIELDS, wrap).forEach(autosize);
});
document.addEventListener("keydown", (e) => {
  const t = e.target.closest?.("[data-tab]");
  if (!t || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
  const tabs = $$("[data-tab]", t.closest(".tabs"));
  const n = tabs[(tabs.indexOf(t) + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
  n.focus(); n.click();
});
document.addEventListener("click", (e) => { const t = e.target.closest(".tags"); if (t && e.target === t) $("input", t).focus(); });
document.addEventListener("toggle", (e) => { if (e.target.matches?.("[data-history]")) S.historyOpen = e.target.open; }, true);

// Ask composer: Enter sends, Shift+Enter starts a new line; the unsent text survives a re-render
document.addEventListener("submit", (e) => {
  if (!e.target.matches?.("[data-ask-form]")) return;
  e.preventDefault();
  const k = askKey(e.target);
  if (k) askSend(k, $("[data-ask-input]", e.target).value);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing || !e.target.matches?.("[data-ask-input]")) return;
  e.preventDefault();
  const k = askKey(e.target);
  if (k) askSend(k, e.target.value);
});
document.addEventListener("input", (e) => {
  const k = e.target.matches?.("[data-ask-input]") && askKey(e.target);
  if (!k) return;
  askThread(k).draft = e.target.value;
  autosize(e.target);
});

// Editing a Ready to send message: its LinkedIn count follows the text as it is typed
document.addEventListener("input", (e) => {
  if (!e.target.matches?.("[data-out-edit]")) return;
  autosize(e.target);
  const c = $(".msg-count", e.target.closest("[data-oid]"));
  if (c) c.outerHTML = String(msgCount(e.target.value.trim().length));
});

// pack editors: grow with the text, save on blur or ⌘↵ / Ctrl+Enter
document.addEventListener("input", (e) => { if (e.target.matches?.(`${PACK_FIELDS}, ${TODO_FIELDS}`)) { autosize(e.target); saveState(e.target, ""); if (e.target.matches(TODO_FIELDS)) markOpts(e.target); } });
document.addEventListener("focusout", (e) => { if (e.target.matches?.(TODO_FIELDS)) saveTodo(e.target); });
// the why box: keep what is typed across re-renders, and save it when the user leaves the box with text in it
let fbSkipUntil = 0;
// a press on the box's own buttons keeps focus in the box (Safari does not focus buttons), so leaving it never races them
document.addEventListener("mousedown", (e) => { if (e.target.closest?.(".fb-why button")) e.preventDefault(); });
document.addEventListener("input", (e) => {
  if (!e.target.matches?.("[data-out-fb], [data-ask-fb]")) return;
  autosize(e.target);
  (S.fbDraft ||= {})[e.target.matches("[data-out-fb]") ? `out:${e.target.dataset.outFb}` : "ask"] = e.target.value;
});
document.addEventListener("focusout", (e) => {
  const t = e.target;
  if (!t.matches?.("[data-out-fb], [data-ask-fb]") || Date.now() < fbSkipUntil) return;
  const box = t.closest(".fb-why");
  if (box && e.relatedTarget && box.contains(e.relatedTarget)) return; // going to Save or Cancel: that button decides
  if (!t.value.trim()) return;
  box?.querySelector('[data-reason="1"], [data-action="out-fb-reason"]')?.click();
});
document.addEventListener("focusout", (e) => { if (e.target.matches?.(PACK_FIELDS) && S.drawer) savePackEdits(S.drawer.id); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.target.matches?.(PACK_FIELDS) && S.drawer) { e.preventDefault(); savePackEdits(S.drawer.id); }
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.target.matches?.(TODO_FIELDS)) { e.preventDefault(); saveTodo(e.target); }
});

let debounce;
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.closest("#profileForm")) { if (!el.closest(".tags")) markDirty(); return; }
  const b = el.dataset.bind;
  if (!b) return;
  const [obj, key] = b.split(".");
  S[obj][key] = el.value;
  clearTimeout(debounce);
  debounce = setTimeout(() => (obj === "mf" ? viewMatches() : null), 220);
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.closest("#profileForm")) { markDirty(); return; }
  if (el.dataset.action === "set-status") return setStatus(el.dataset.id, el.value);
  if (el.dataset.action === "out-status") return updateOutreach(el.dataset.id, { status: el.value }, `Marked ${OUT_LABEL[el.value].toLowerCase()}.`, el.dataset.prev);
  const b = el.dataset.bind;
  if (!b) return;
  const [obj, key] = b.split(".");
  S[obj][key] = el.value;
  if (obj === "mf") viewMatches();
  if (obj === "sf") {
    // A filter change re-runs the search with the keywords in the box, typed or not, so the repaint never drops them.
    const q = $("#sq")?.value.trim() ?? "";
    S.sf.q = q;
    S.route.params = q ? { q } : {};
    history.replaceState(null, "", q ? `#/search?${new URLSearchParams({ q })}` : "#/search");
    viewSearch();
  }
});
document.addEventListener("keydown", (e) => {
  const box = e.target.closest?.(".tags");
  if (!box || e.target.tagName !== "INPUT") return;
  if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(box, e.target.value); e.target.value = ""; }
  else if (e.key === "Backspace" && !e.target.value) {
    const last = $$(".tag", box).pop();
    if (last) { last.querySelector("button").click(); }
  }
});
document.addEventListener("focusout", (e) => {
  const box = e.target.closest?.(".tags");
  if (box && e.target.tagName === "INPUT" && e.target.value.trim()) { addTag(box, e.target.value); e.target.value = ""; }
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "profileForm") { e.preventDefault(); saveProfile(); }
  if (e.target.id === "askForm") { e.preventDefault(); saveAskSettings(); }
  if (e.target.id === "warmForm") { e.preventDefault(); logWarmIntro(e.target); }
  if (e.target.id === "resumeImport") { e.preventDefault(); importResume(e.target); }
  if (e.target.id === "searchForm") { e.preventDefault(); const q = $("#sq").value.trim(); S.sf.q = q; go("search", q ? { q } : undefined); }
  if (e.target.id === "globalSearch") { e.preventDefault(); const q = $("#q").value.trim(); $("#q").blur(); closeDrawer(); S.sf.q = q; go("search", q ? { q } : undefined); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList?.contains("shot-frame")) zoom(e.target.dataset.src);
});
window.addEventListener("scroll", () => $(".top").classList.toggle("scrolled", window.scrollY > 4), { passive: true });
window.addEventListener("beforeunload", (e) => { if (S.profileDirty || packUnsaved()) { e.preventDefault(); e.returnValue = ""; } });

// ---------------------------------------------------------------------------
// Cmd+K: find anything (people, lead companies, applications, answers, history, roles) from any page

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const PAL_KEY = IS_MAC ? "⌘K" : "Ctrl K";
const FIND_LABEL = { person: "People", company: "Lead companies", application: "Applications", answer: "Answers", note: "History and notes", role: "Open roles" };
const FIND_ICON = { person: "user", company: "target", application: "columns", answer: "pen", note: "chat", role: "search" };
const FIELD_LABEL = { contact: "LinkedIn or contact", notes: "notes", message: "message", path: "path", "path note": "path note", "first move": "first move", "bench note": "bench note", answer: "answer", question: "question", role: "role", title: "title", "job id": "job id" };
const PAL = { open: false, q: "", seq: 0, items: [], sel: 0, timer: 0, result: null, prevFocus: null };

/** The view names Cmd+K can jump to, matched on their label. */
const palNav = (q) => {
  const f = q.trim().toLowerCase();
  return NAV.filter(([, label]) => !f || label.toLowerCase().startsWith(f)).map(([name, label, , ic]) => ({ kind: "nav", name, label, ic }));
};

/** Wraps each searched word, where it starts a word, in <mark>. */
function palMark(text, terms) {
  const s = String(text ?? "");
  const ts = (terms || []).filter((t) => t.length > 0 && !/^https?$|^www$|^linkedin$|^com$|^in$/.test(t));
  if (!ts.length) return esc(s);
  // match on an accent-folded copy, same length per code unit for Latin text
  const folded = s.normalize("NFKD").length === s.length ? s.normalize("NFKD").replace(/[̀-ͯ]/g, "_").toLowerCase() : s.toLowerCase();
  const marks = new Array(s.length).fill(false);
  for (const t of ts) {
    let i = folded.indexOf(t);
    while (i >= 0) { for (let k = i; k < i + t.length; k++) marks[k] = true; i = folded.indexOf(t, i + t.length); }
  }
  let out = "", on = false;
  for (let i = 0; i < s.length; i++) {
    if (marks[i] !== on) { out += marks[i] ? "<mark>" : "</mark>"; on = marks[i]; }
    out += esc(s[i]);
  }
  return on ? out + "</mark>" : out;
}

function openPalette(prefill = "") {
  if (PAL.open) { const i = $("#palInput"); i.focus(); i.select(); return; }
  PAL.open = true;
  PAL.prevFocus = document.activeElement;
  modalOpen = true; // the page's own shortcuts (j, k, a, x, s, g ...) stay off while it is open
  const root = document.createElement("div");
  root.id = "paletteRoot";
  root.innerHTML = String(html`<div class="modal-wrap pal-wrap" data-pal-backdrop>
    <div class="modal palette" role="dialog" aria-modal="true" aria-label="Find anything">
      <div class="pal-in">${icon("search")}
        <input id="palInput" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="palList" aria-autocomplete="list"
          placeholder="Find a person, company, LinkedIn URL, role or answer" value="${prefill}">
        <kbd>Esc</kbd></div>
      <div class="pal-list" id="palList" role="listbox" aria-label="Results"></div>
      <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>${PAL_KEY}</kbd> close</span><span class="pal-scope">People · lead companies · applications · answers · history · open roles</span></div>
    </div></div>`);
  document.body.appendChild(root);
  const input = $("#palInput");
  input.focus();
  input.select();
  input.addEventListener("input", () => palQuery(input.value));
  input.addEventListener("keydown", palKey);
  root.addEventListener("mousedown", (e) => { if (e.target.matches("[data-pal-backdrop]")) { e.preventDefault(); closePalette(); } });
  root.addEventListener("click", (e) => { const it = e.target.closest("[data-pal-i]"); if (it) palPick(Number(it.dataset.palI), e); });
  root.addEventListener("mousemove", (e) => { const it = e.target.closest("[data-pal-i]"); if (it && Number(it.dataset.palI) !== PAL.sel) palSel(Number(it.dataset.palI), false); });
  palQuery(prefill, true);
}

function closePalette(restore = true) {
  if (!PAL.open) return;
  PAL.open = false;
  clearTimeout(PAL.timer);
  PAL.seq++;
  $("#paletteRoot")?.remove();
  modalOpen = false;
  if (restore && PAL.prevFocus?.focus && document.contains(PAL.prevFocus)) PAL.prevFocus.focus();
}

function palQuery(q, now = false) {
  PAL.q = q;
  clearTimeout(PAL.timer);
  if (!q.trim()) { PAL.result = null; return palRender(); }
  const seq = ++PAL.seq;
  PAL.timer = setTimeout(async () => {
    let r;
    try { r = await get(`/api/find?q=${enc(q.trim())}`); }
    catch (e) { r = { error: e.status === 404 ? "This server is older than Cmd+K search. Restart the dashboard to turn it on." : e.message }; }
    if (seq !== PAL.seq || !PAL.open) return;
    PAL.result = r;
    palRender();
  }, now ? 0 : 140);
}

function palActions(q) {
  const t = q.trim();
  if (!t) return [];
  const li = /linkedin\.com\/(in|pub)\//i.test(t);
  const acts = [];
  if (li) acts.push({ kind: "act", act: "link", url: /^https?:/i.test(t) ? t : `https://${t}`, label: "Open this LinkedIn profile", ic: "ext" });
  else acts.push({ kind: "act", act: "link", url: `https://www.linkedin.com/search/results/people/?keywords=${enc(t)}`, label: html`Look up “${t}” on LinkedIn`, ic: "ext" });
  if (!li) acts.push({ kind: "act", act: "roles", q: t, label: html`Search every role for “${t}”`, ic: "search" });
  return [...acts, ...palNav(t).map((n) => ({ ...n, label: `Go to ${n.label}` }))];
}

function palRender() {
  const list = $("#palList");
  if (!list) return;
  const r = PAL.result;
  const q = PAL.q.trim();
  const items = [];
  let body = "";
  const row = (it, inner) => { const i = items.push(it) - 1; return html`<div class="pal-item" role="option" id="pal-${i}" data-pal-i="${i}" aria-selected="false">${inner}</div>`; };
  if (!q) {
    body = html`<div class="pal-hint">Type a name, a company, a LinkedIn profile URL, a job title or words from a note or answer. Paste a name from a message to see if they are anywhere in OpenApply.</div>
      <div class="pal-group"><div class="pal-gh">Go to</div>${palNav("").map((n) => row(n, html`<span class="pal-ic">${icon(n.ic)}</span><span class="pal-t">${n.label}</span>`))}</div>`;
  } else if (!r) {
    body = html`<div class="pal-hint"><span class="spin"></span> Searching</div>`;
  } else if (r.error) {
    body = html`<div class="pal-hint err">${r.error}</div>`;
  } else {
    const groups = Object.keys(FIND_LABEL).map((k) => [k, r.hits.filter((h) => h.kind === k)]).filter(([, hs]) => hs.length);
    if (!groups.length) {
      const s = r.searched || {};
      body = html`<div class="pal-none" role="status"><b>“${q}” is not anywhere in OpenApply.</b>
        <p>Checked ${plural(s.people || 0, "person", "people")} in outreach, ${plural(s.companies || 0, "lead company", "lead companies")}, ${plural(s.applications || 0, "application")}, ${plural(s.answers || 0, "answer")}, ${plural(s.notes || 0, "history note")} and ${plural(s.roles || 0, "open role")}.</p></div>`;
    } else {
      body = groups.map(([k, hs]) => html`<div class="pal-group"><div class="pal-gh">${FIND_LABEL[k]}${r.counts[k] > hs.length ? html` <span class="muted">· top ${hs.length} of ${fmtN(r.counts[k])}</span>` : ""}</div>
        ${hs.map((h) => row({ kind: "hit", h }, html`<span class="pal-ic">${icon(FIND_ICON[h.kind])}</span>
          <span class="pal-main"><span class="pal-t">${raw(palMark(h.title, r.terms))}</span>
            ${h.sub && html`<span class="pal-s">${raw(palMark(h.sub, r.terms))}</span>`}
            ${h.snippet && !String(h.sub || "").includes(h.snippet) && html`<span class="pal-snip"><span class="k">${FIELD_LABEL[h.field] || h.field}:</span> ${raw(palMark(h.snippet, r.terms))}</span>`}
            ${!h.snippet && FIELD_LABEL[h.field] && h.field !== "title" && h.field !== "question" ? html`<span class="pal-snip"><span class="k">matched ${FIELD_LABEL[h.field]}</span></span>` : ""}</span>
          <span class="pal-r">${h.status ? status(h.status, h.kind === "person" ? OUT_LABEL : STATUS_LABEL) : ""}${h.at ? html`<span class="muted num">${short(h.at)}</span>` : ""}</span>`))}</div>`);
    }
    const acts = palActions(q);
    if (acts.length) body = html`${body}<div class="pal-group"><div class="pal-gh">Actions</div>${acts.map((a) => row(a, html`<span class="pal-ic">${icon(a.ic)}</span><span class="pal-t">${a.label}</span>`))}</div>`;
  }
  list.innerHTML = String(body);
  PAL.items = items;
  palSel(0, false);
}

function palSel(i, scroll = true) {
  const els = $$("#palList [data-pal-i]");
  if (!els.length) { PAL.sel = 0; $("#palInput")?.removeAttribute("aria-activedescendant"); return; }
  PAL.sel = (i + els.length) % els.length;
  els.forEach((el, k) => { el.classList.toggle("is-sel", k === PAL.sel); el.setAttribute("aria-selected", String(k === PAL.sel)); });
  $("#palInput")?.setAttribute("aria-activedescendant", `pal-${PAL.sel}`);
  if (scroll) els[PAL.sel].scrollIntoView({ block: "nearest" });
}

function palKey(e) {
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) { e.preventDefault(); palSel(PAL.sel + 1); }
  else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) { e.preventDefault(); palSel(PAL.sel - 1); }
  else if (e.key === "Enter") { e.preventDefault(); if (PAL.items.length) palPick(PAL.sel, e); }
  else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (PAL.q) { e.target.value = ""; palQuery(""); } else closePalette(); }
}

/** Polls for an element a view renders, up to ms. */
async function waitFor(sel, ms = 5000) {
  for (let t = 0; t < ms; t += 80) { const el = typeof sel === "function" ? sel() : $(sel); if (el) return el; await sleep(80); }
  return null;
}
function flash(el) {
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.remove("pal-flash"); void el.offsetWidth; el.classList.add("pal-flash");
  setTimeout(() => el.classList.remove("pal-flash"), 2400);
}

async function palPick(i, e) {
  const it = PAL.items[i];
  if (!it) return;
  if (it.kind === "act" && it.act === "link") { window.open(it.url, "_blank", "noopener"); return closePalette(); }
  closePalette(false);
  closeDrawer();
  if (it.kind === "nav") return go(it.name);
  if (it.kind === "act" && it.act === "roles") return go("search", { q: it.q });
  const h = it.h;
  if (h.kind === "person") {
    S.outFilter = "all";
    go("outreach", { oid: h.outreachId });
    flash(await waitFor(() => $$("#view [data-oid]").find((el) => el.dataset.oid === String(h.outreachId))
      || $$("#view .row.cols-out").find((el) => el.querySelector(`#os-${h.outreachId}`))));
    return;
  }
  if (h.kind === "company") {
    go("scoreboard");
    flash(await waitFor(() => $$("#view [data-ask-card]").find((el) => el.dataset.askCard === `strategy:${h.company}`)));
    return;
  }
  if (h.kind === "answer" && !h.jobId) {
    go("profile");
    const t = await waitFor(() => $$("#view textarea[data-saved-q]").find((el) => el.dataset.savedQ === h.id));
    if (t) { flash(t.closest("[data-saved-row]") || t); t.focus({ preventScroll: true }); }
    return;
  }
  if (h.jobId) return openJob(h.jobId);
}

// Pipeline controls repaint from the loaded list; the filter box keeps focus and caret while typing.
document.addEventListener("input", (e) => {
  if (e.target.id !== "pfq") return;
  S.pf.q = e.target.value;
  const at = e.target.selectionStart;
  viewPipeline(true);
  const box = $("#pfq");
  if (box) { box.focus(); box.setSelectionRange(at, at); }
});
document.addEventListener("change", (e) => { const k = e.target.dataset?.pf; if (k) { S.pf[k] = e.target.value; viewPipeline(true); } });

// Cmd+K (Ctrl+K elsewhere) opens it from anywhere, even inside a text field; the same keys close it.
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
  e.preventDefault();
  e.stopPropagation();
  if (PAL.open) return closePalette();
  if (modalOpen) return; // another dialog is up
  // a short selection on the page (a name in a note) becomes the query
  const pick = String(window.getSelection?.() || "").trim();
  openPalette(pick.length && pick.length <= 120 && !pick.includes("\n") ? pick : "");
}, true);
document.addEventListener("click", (e) => { if (e.target.closest("[data-action='palette']")) { e.preventDefault(); openPalette(); } });

// ---------------------------------------------------------------------------
// boot

/** The server's stats, or a throw when nothing answers here or what answers is not OpenApply. */
async function probe() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch("/api/stats", { signal: ctl.signal, cache: "no-store", headers: { Accept: "application/json" } });
    const data = await res.json();
    if (!res.ok || !data || typeof data !== "object" || !data.jobs) throw new Error("not an OpenApply server");
    return data;
  } finally { clearTimeout(timer); }
}

/** Install as a PWA (and enable push). Needs a secure context: https, or localhost on this machine. */
function registerSw() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register("sw.js").catch(() => { /* no PWA here: the dashboard works as a plain page */ });
}

async function boot() {
  if (qs.has("demo") && qs.get("demo") !== "0") startDemo("forced");
  else {
    view.innerHTML = String(skeleton(3));
    // A server that is still starting gets about 6 s before the page falls back to demo data.
    for (const wait of [0, 400, 800, 1600, 3200]) {
      await sleep(wait);
      try { S.stats = await probe(); break; } catch { /* not answering yet */ }
    }
    if (!S.stats) startDemo("offline");
  }
  if (!S.demo) { try { S.ask.status = await get("/api/ask"); } catch { /* an older server: no Ask panel */ } }
  if (!S.demo) registerSw();
  await refreshGlobals();
  window.addEventListener("hashchange", route);
  await route();
  if (!S.demo) liveRefresh();
  // Offline demo keeps asking, and loads the real dashboard as soon as the server answers.
  else if (S.demoReason === "offline") {
    const t = setInterval(async () => { try { await probe(); clearInterval(t); location.reload(); } catch { /* still down */ } }, 3000);
  }
}

/* Your agent works in another window: re-render when its changes land, without
   interrupting an open panel, a modal, a focused field or unsaved profile edits. */
function liveRefresh() {
  let sig = "";
  const read = async () => {
    const [pipe, out] = await Promise.all([get("/api/pipeline"), get("/api/outreach")]);
    return JSON.stringify([pipe?.counts, pipe?.recent?.[0], (Array.isArray(out) ? out : []).map((o) => o.id + o.status)]);
  };
  let build = "", told = false;
  const tick = async () => {
    if (document.hidden) return;
    // the server was restarted (an update went live): this tab still runs the old page until it reloads
    try {
      const b = (await get("/api/build"))?.build;
      if (b && build && b !== build && !told) { told = true; toast("OpenApply was updated. Reload to get the new version.", { action: "Reload", onAction: () => location.reload(), ms: 600000 }); }
      if (b && !build) build = b;
    } catch { /* an older server: no build id */ }
    let next;
    try { next = await read(); } catch { return; }
    const busy = S.drawer || S.profileDirty || $(".modal") || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
    if (!sig || next === sig || busy) { if (!busy) sig = next; return; }
    sig = next;
    S.cache.clear(); // an agent may have filled again: never show or approve the older fill
    const y = window.scrollY;
    await refreshGlobals();
    await VIEWS[S.route.name]();
    window.scrollTo(0, y);
  };
  tick();
  setInterval(tick, 5000);
  document.addEventListener("visibilitychange", tick);
}
boot();
