// OpenApply Solver — a small, standalone PWA for clearing CAPTCHAs and bot checks from your phone.
// It shows nothing but the challenges a run left behind. Open one and tap where you would click on your Mac
// (or drag the slider, or type the text); those exact actions are replayed in the Mac's browser. The user
// makes every move — OpenApply never reads a challenge, guesses an answer, or forges a token.

// ---------------------------------------------------------------------------
// tiny template helpers (the same shapes the dashboard uses)

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(s);
const val = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join("") : v === false || v == null ? "" : esc(v));
function html(strings, ...vals) { let out = strings[0]; vals.forEach((v, i) => { out += val(v) + strings[i + 1]; }); return raw(out); }
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const enc = encodeURIComponent;

// ---------------------------------------------------------------------------
// the API (same headers the dashboard sends: X-OpenApply on every write)

async function api(method, path, body) {
  const opts = { method, headers: { Accept: "application/json" } };
  if (method !== "GET") opts.headers["X-OpenApply"] = "1";
  if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  const res = await fetch(path, opts);
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) { const e = new Error((data && typeof data === "object" && (data.error || data.message)) || `${res.status} ${res.statusText}`); e.status = res.status; throw e; }
  return data;
}
const get = (p) => api("GET", p);
const post = (p, b = {}) => api("POST", p, b);

// ---------------------------------------------------------------------------
// small formatting bits

const CAPTCHA_KIND = { recaptcha: "reCAPTCHA", hcaptcha: "hCaptcha", turnstile: "Cloudflare Turnstile", cloudflare: "Cloudflare", other: "Bot check" };
const captchaKind = (k) => CAPTCHA_KIND[k] || (k ? String(k) : "Bot check");
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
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

// ---------------------------------------------------------------------------
// state + the two views

const VIEW = $("#view");
const S = { rows: [], pending: 0, error: null, push: null, open: null, tick: null };

/** A small toast, the same look as the dashboard's. */
function toast(text, opts = {}) {
  const host = $("#toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = `toast${opts.err ? " err" : ""}`;
  el.innerHTML = String(html`<span>${text}</span>`);
  host.append(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 220); }, opts.ms || 3600);
}

function renderPush() {
  const host = $("#notify");
  const p = S.push;
  if (!host) return;
  if (!p) { host.innerHTML = ""; return; }
  const supported = pushSupported();
  const on = p.enabled === true && p.subscriptions > 0;
  host.innerHTML = String(html`<section class="card panel notify">
    <div class="notify-row">
      <div style="min-width:0">
        <div class="eyebrow">Notifications</div>
        <p class="muted">${on
          ? "On — your phone buzzes the moment a challenge shows up in the Mac's browser."
          : "Off — turn this on to be told the moment a run hits a bot check."}</p>
      </div>
      ${on
        ? html`<button type="button" class="btn sm ghost" data-action="push-off">Turn off</button>`
        : html`<button type="button" class="btn sm primary" data-action="push-on" ${supported ? "" : raw("disabled")}>Notify me</button>`}
    </div>
  </section>`);
}

function card(r) {
  return html`<section class="card panel cap" data-cap="${r.jobId}">
    <div class="cap-top">
      <div style="min-width:0">
        <div class="eyebrow">${captchaKind(r.kind)}${r.ats ? ` · ${r.ats}` : ""}</div>
        <h3>${r.title || "Application"}</h3>
        <p class="muted">${r.company || "Unknown company"} · seen ${ago(r.lastSeen)}${r.attempts > 1 ? ` · ${plural(r.attempts, "try", "tries")}` : ""}</p>
      </div>
      <span class="chip warn">Waiting</span>
    </div>
    <div class="chips">
      <button type="button" class="btn sm primary" data-action="solve" data-id="${r.jobId}">Solve on this phone</button>
      <button type="button" class="btn sm" data-action="reopen" data-id="${r.jobId}">Reopen the form</button>
      <button type="button" class="btn sm" data-action="cleared" data-id="${r.jobId}">I cleared it</button>
      <button type="button" class="btn sm ghost" data-action="skip" data-id="${r.jobId}">Skip</button>
    </div>
    <div class="solver" data-solver data-id="${r.jobId}" hidden></div>
  </section>`;
}

function renderList() {
  const rows = S.rows;
  VIEW.innerHTML = String(html`
    ${S.error ? html`<div class="empty card panel" style="margin-top:14px"><h3>Can't reach OpenApply</h3>
      <p>${S.error}</p>
      <div class="chips" style="justify-content:center;margin-top:14px"><button type="button" class="btn sm" data-action="reload">Try again</button></div></div>` : ""}
    ${!S.error && !rows.length ? html`<div class="empty card panel" style="margin-top:14px"><h3>Nothing waiting</h3>
      <p>When a bot check or login wall stops a run on your Mac, it lands here and this phone gets a notification.</p></div>` : ""}
    ${rows.length ? html`<div class="stack">${rows.map(card)}</div>` : ""}`);
}

/** Reload the pending list, keeping the next view in step. Cheap enough to poll. */
async function loadList() {
  try {
    const d = await get("/api/captchas?status=pending");
    S.rows = d?.captchas || [];
    S.pending = d?.pending || 0;
    S.error = null;
  } catch (e) {
    S.rows = [];
    S.error = e.message || "The server did not answer.";
  }
  if (!S.open) renderList();
  document.title = S.pending ? `OpenApply Solver (${S.pending})` : "OpenApply Solver";
}

async function loadPush() {
  try { S.push = await get("/api/push"); } catch { S.push = null; }
  renderPush();
}

// ---------------------------------------------------------------------------
// solving one challenge (the challenge is shot on the Mac; a tap maps back through `crop`)

const SOLVE_TAP_PX = 8;
const shotSrc = (c) => `data:${c.mediaType || "image/jpeg"};base64,${c.image}`;
const cardFor = (jobId) => $$(".cap").find((el) => el.dataset.cap === jobId);
const solverHost = (jobId) => { const c = cardFor(jobId); return c ? $("[data-solver]", c) : null; };

function solverMarkup(jobId, c) {
  const vw = c.viewport?.width || 1, vh = c.viewport?.height || 1;
  // The picture is the challenge alone; `crop` is where it sits in the viewport, so a tap on the picture maps
  // back to a page coordinate. data-c* carries that region to wireSolver.
  const crop = c.crop || { x: 0, y: 0, width: vw, height: vh };
  return html`<div class="solve" data-solve-body data-id="${jobId}"
      data-cx="${crop.x}" data-cy="${crop.y}" data-cw="${crop.width}" data-ch="${crop.height}">
    <div class="solve-hero">
      <div class="solve-lede">
        <div class="eyebrow">Solve on your Mac</div>
        <p class="hint">${c.hint || "Tap where you would click on your Mac."}</p>
      </div>
      <button type="button" class="btn sm ghost" data-action="solve-close" data-id="${jobId}">Close</button>
    </div>
    <div class="solve-stage">
      <img class="solve-shot" src="${shotSrc(c)}" alt="The challenge from your Mac's browser; tap the pictures it asks for" draggable="false">
    </div>
    ${c.mode === "text" ? html`<div class="solve-row">
      <input class="input" data-solve-input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type the answer shown">
      <button type="button" class="btn sm primary" data-action="solve-text" data-id="${jobId}">Send answer</button>
    </div>` : ""}
    <div class="chips">
      ${c.mode === "text" ? "" : html`<button type="button" class="btn sm primary" data-action="solve-verify" data-id="${jobId}">Verify</button>`}
      <button type="button" class="btn sm ghost" data-action="solve-refresh" data-id="${jobId}">Refresh image</button>
      <span class="muted solve-status" data-solve-status role="status"></span>
    </div>
  </div>`;
}

/** Fetch the challenge from the Mac and paint the solver into the card, as a full-screen sheet. */
async function mountSolver(host, jobId) {
  const body = $("[data-solve-body]", host);
  if (body) { body.dataset.busy = "1"; const s = $("[data-solve-status]", host); if (s) s.textContent = "Loading the challenge from your Mac…"; }
  else host.innerHTML = String(html`<p class="hint">Loading the challenge from your Mac…</p>`);
  let c;
  try { c = (await get(`/api/captchas/${enc(jobId)}/challenge`))?.challenge; }
  catch (e) {
    host.innerHTML = String(html`<p class="hint bad" style="color:var(--danger)">${e.message}</p>
      <div class="chips" style="margin-top:8px">
        <button type="button" class="btn sm" data-action="reopen" data-id="${jobId}">Reopen the form</button>
        <button type="button" class="btn sm ghost" data-action="solve" data-id="${jobId}">Try again</button>
      </div>`);
    return;
  }
  if (!c) { host.innerHTML = String(html`<p class="hint">Nothing to solve right now.</p>`); return; }
  host.innerHTML = String(solverMarkup(jobId, c));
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
  if (r?.cleared) { toast("Cleared. The challenge is gone."); closeSolver(jobId); await loadList(); return; }
  await mountSolver(host, jobId);
}

async function openSolver(jobId) {
  const host = solverHost(jobId);
  if (!host) return;
  S.open = jobId;
  host.hidden = false;
  host.classList.add("open");
  await mountSolver(host, jobId);
}

function closeSolver(jobId) {
  const host = jobId ? solverHost(jobId) : (S.open ? solverHost(S.open) : null);
  if (host) { host.hidden = true; host.classList.remove("open"); host.innerHTML = ""; }
  S.open = null;
}

// ---------------------------------------------------------------------------
// push notifications (this app owns them, not the dashboard)

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Ask this browser for a push subscription with the server's VAPID key. Throws a plain reason to act on. */
async function ensurePushSubscription(publicKey) {
  if (!pushSupported()) throw new Error("Push needs this page over https (Tailscale) in a browser that supports it.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them for this site, then try again.");
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
}

async function pushOn() {
  try {
    const local = await ensurePushSubscription(S.push?.publicKey);
    await post("/api/push/subscribe", { subscription: local.toJSON(), label: "solver" });
    await api("PUT", "/api/push", { enabled: true });
    await loadPush();
    toast("Notifications on.");
  } catch (e) { toast(e.message, { err: true }); }
}

async function pushOff() {
  try {
    await api("PUT", "/api/push", { enabled: false });
    const reg = await navigator.serviceWorker.getRegistration?.();
    const local = await reg?.pushManager?.getSubscription?.();
    if (local) { await post("/api/push/unsubscribe", { endpoint: local.endpoint }).catch(() => {}); await local.unsubscribe().catch(() => {}); }
    await loadPush();
    toast("Notifications off.");
  } catch (e) { toast(e.message, { err: true }); }
}

// ---------------------------------------------------------------------------
// actions

async function onAction(act, id, el) {
  switch (act) {
    case "reload": await loadList(); break;
    case "push-on": await pushOn(); break;
    case "push-off": await pushOff(); break;
    case "solve": await openSolver(id); break;
    case "solve-close": closeSolver(id); break;
    case "solve-refresh": { const host = solverHost(id); if (host) await mountSolver(host, id); break; }
    case "solve-verify": { const host = solverHost(id); if (host) await sendSolve(host, id, [{ kind: "verify" }]); break; }
    case "solve-text": {
      const host = solverHost(id); if (!host) break;
      const value = ($("[data-solve-input]", host)?.value || "").trim();
      if (!value) { toast("Type the answer first.", { err: true }); break; }
      await sendSolve(host, id, [{ kind: "text", value }, { kind: "verify" }]);
      break;
    }
    case "reopen": {
      el.disabled = true;
      try { await post(`/api/captchas/${enc(id)}/reopen`); toast("Reopened the form in the browser. Clear it there, then mark it cleared."); }
      catch (e) { toast(e.message, { err: true }); }
      el.disabled = false;
      await loadList();
      break;
    }
    case "cleared": case "skip": {
      try { await post(`/api/captchas/${enc(id)}`, { status: act === "cleared" ? "solved" : "skipped" }); }
      catch (e) { toast(e.message, { err: true }); break; }
      await loadList();
      break;
    }
  }
}

document.addEventListener("click", (e) => {
  const a = e.target.closest?.("[data-action]");
  if (!a) return;
  e.preventDefault();
  onAction(a.dataset.action, a.dataset.id, a);
});

// ---------------------------------------------------------------------------
// boot

function registerSw() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => { /* no PWA here: the page still works */ });
}

function startPolling() {
  const tick = () => { if (!document.hidden && !S.open) loadList(); };
  S.tick = setInterval(tick, 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) loadList(); });
  window.addEventListener("focus", () => loadList());
}

async function boot() {
  const host = document.createElement("div");
  host.className = "toasts";
  host.id = "toasts";
  host.setAttribute("role", "status");
  document.body.append(host);
  renderList();
  await Promise.all([loadList(), loadPush()]);
  startPolling();
  registerSw();
}

boot();
