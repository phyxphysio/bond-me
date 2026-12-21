"use strict";

// ── Config ────────────────────────────────────────────────────────────────────
// The question text lives in a private repo and is fetched with a GitHub token.
const CONTENT_REPO = "phyxphysio/bond-me-content";
const CONTENT_PATH = "content.json";
const IS_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);

const KEYS = {
  settings: "bondme.settings",
  content: "bondme.content",
  token: "bondme.token",
  sharedToken: "ghToken", // the meal planner's token (same github.io origin)
  game: "bondme.game20",
  deck: (id) => `bondme.deck.${id}`,
};

// ── Storage helpers ───────────────────────────────────────────────────────────

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}
function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function drop(key) { localStorage.removeItem(key); }

const DEFAULT_SETTINGS = { names: ["Liam", "Chi"], scale: 1, theme: "dark", intimate: true };
let settings = { ...DEFAULT_SETTINGS, ...load(KEYS.settings, {}) };
function saveSettings() { save(KEYS.settings, settings); applySettings(); }

function applySettings() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty("--scale", String(settings.scale));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue("--bg").trim() || "#111111";
}

function name(i) {
  const n = (settings.names[i] || "").trim();
  return n || (i === 0 ? "Partner 1" : "Partner 2");
}

// ── Tiny DOM helper (text only, never innerHTML) ─────────────────────────────

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const app = document.getElementById("app");
const live = document.getElementById("live");

function announce(msg) {
  live.textContent = "";
  setTimeout(() => { live.textContent = msg; }, 50);
}

// Replace the screen, then move focus to its heading so screen readers start there.
function show(...nodes) {
  app.replaceChildren(...nodes.filter(Boolean));
  const h1 = app.querySelector("h1");
  if (h1) {
    h1.setAttribute("tabindex", "-1");
    h1.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

function backButton(label = "‹ Home", to = "#/") {
  return h("button", { class: "back", onclick: () => go(to) }, label);
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function howTo(ex, open) {
  if (!ex.howTo || !ex.howTo.length) return null;
  return h("details", { open },
    h("summary", {}, "How to play"),
    h("ol", {}, ex.howTo.map((s) => h("li", {}, s))));
}

// ── Content loading ───────────────────────────────────────────────────────────

let content = null;
let contentSource = ""; // "live" | "cache" | "local"

function getToken() {
  return localStorage.getItem(KEYS.token) || localStorage.getItem(KEYS.sharedToken) || "";
}

class ContentError extends Error {
  constructor(kind, msg) { super(msg); this.kind = kind; }
}

async function fetchContent(token) {
  if (IS_LOCAL) {
    const res = await fetch("content.local.json", { cache: "no-store" });
    if (!res.ok) throw new ContentError("missing", "No content.local.json found for local testing.");
    return res.json();
  }
  if (!token) throw new ContentError("token", "No token saved on this phone yet.");
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${CONTENT_REPO}/contents/${CONTENT_PATH}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json" },
      cache: "no-store",
    });
  } catch (_) {
    throw new ContentError("network", "Couldn't reach GitHub. Check your connection.");
  }
  if (res.status === 401) throw new ContentError("token", "That token didn't work. It may have expired.");
  if (res.status === 403 || res.status === 404) {
    throw new ContentError("token", "That token can't see the questions. It needs access to the private bond-me-content repo.");
  }
  if (!res.ok) throw new ContentError("network", `GitHub returned an error (${res.status}). Try again.`);
  return res.json();
}

async function loadContent() {
  const cached = load(KEYS.content, null);
  try {
    content = await fetchContent(getToken());
    contentSource = IS_LOCAL ? "local" : "live";
    if (!IS_LOCAL) save(KEYS.content, content);
    return true;
  } catch (err) {
    if (cached && err.kind !== "token") {
      content = cached;
      contentSource = "cache";
      return true;
    }
    if (cached && err.kind === "token" && !navigator.onLine) {
      content = cached;
      contentSource = "cache";
      return true;
    }
    showGate(err.message);
    return false;
  }
}

function showGate(message) {
  const input = h("input", {
    type: "password", id: "tok", autocomplete: "off", autocapitalize: "off",
    spellcheck: "false", placeholder: "ghp_…",
  });
  const btn = h("button", { class: "primary big", type: "submit" }, "Unlock");
  const err = message ? h("p", { class: "error", role: "alert" }, message) : null;

  const form = h("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    const t = input.value.trim();
    if (!t) return;
    btn.disabled = true;
    btn.textContent = "Checking…";
    try {
      content = await fetchContent(t);
      contentSource = "live";
      save(KEYS.content, content);
      // Don't overwrite the meal planner's token; keep ours separately if it differs.
      if (!localStorage.getItem(KEYS.sharedToken)) localStorage.setItem(KEYS.sharedToken, t);
      else if (localStorage.getItem(KEYS.sharedToken) !== t) localStorage.setItem(KEYS.token, t);
      route();
    } catch (e2) {
      showGate(e2.message);
    }
  } },
    h("label", { for: "tok" }, "GitHub token"),
    input,
    btn);

  show(
    h("h1", {}, "Bond Me"),
    h("p", {}, "Enter the same GitHub token you use for the meal planner. It stays on this phone."),
    err,
    form,
  );
}

// ── Router ────────────────────────────────────────────────────────────────────

function route() {
  if (!content) return;
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (parts[0] === "settings") return renderSettings();
  if (parts[0] === "play" && parts[1]) {
    const ex = content.exercises.find((e) => e.id === parts[1]);
    if (ex) {
      const r = RENDERERS[ex.type];
      return r ? r(ex) : renderComingSoon(ex);
    }
  }
  renderHome();
}

window.addEventListener("hashchange", route);

// ── Home ──────────────────────────────────────────────────────────────────────

function renderHome() {
  const items = content.exercises.map((ex) =>
    h("button", { class: "menu-btn", onclick: () => go(`#/play/${ex.id}`) },
      h("span", { class: "t" }, ex.title),
      ex.blurb ? h("span", { class: "d" }, ex.blurb) : null));

  const note = contentSource === "cache"
    ? h("p", { class: "notice muted" }, "Offline: using the questions saved on this phone.")
    : null;

  show(
    h("h1", {}, "Bond Me"),
    note,
    h("div", { class: "stack" }, items),
    h("hr"),
    h("button", { onclick: () => go("#/settings") }, "Settings"),
  );
}

function renderComingSoon(ex) {
  show(
    backButton(),
    h("h1", {}, ex.title),
    h("p", {}, "This one isn't built yet."),
  );
}

// ── Settings ──────────────────────────────────────────────────────────────────

function renderSettings() {
  const n0 = h("input", { type: "text", id: "n0", value: settings.names[0], autocomplete: "off" });
  const n1 = h("input", { type: "text", id: "n1", value: settings.names[1], autocomplete: "off" });
  const saveNames = () => {
    settings.names = [n0.value.trim(), n1.value.trim()];
    saveSettings();
  };
  n0.addEventListener("change", saveNames);
  n1.addEventListener("change", saveNames);

  const sizeLabel = h("p", { class: "progress", "aria-live": "polite" });
  const updateSize = () => { sizeLabel.textContent = `Text size: ${Math.round(settings.scale * 100)}%`; };
  updateSize();
  const setScale = (d) => {
    settings.scale = Math.min(2, Math.max(0.8, Math.round((settings.scale + d) * 10) / 10));
    saveSettings();
    updateSize();
  };

  const themeBtn = (value, label) => h("button", {
    "aria-pressed": String(settings.theme === value),
    onclick: () => { settings.theme = value; saveSettings(); renderSettings(); },
  }, label);

  const intimateBtn = h("button", {
    "aria-pressed": String(settings.intimate),
    onclick: () => {
      settings.intimate = !settings.intimate;
      saveSettings();
      intimateBtn.setAttribute("aria-pressed", String(settings.intimate));
      intimateBtn.textContent = intimateLabel();
    },
  }, intimateLabel());

  const refreshBtn = h("button", { onclick: async () => {
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Refreshing…";
    const ok = await loadContent();
    if (ok) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = contentSource === "cache" ? "Couldn't refresh (offline)" : "Questions up to date";
    }
  } }, "Refresh questions");

  show(
    backButton(),
    h("h1", {}, "Settings"),
    h("div", {}, h("label", { for: "n0" }, "Your names"), n0),
    n1,
    h("hr"),
    sizeLabel,
    h("div", { class: "row" },
      h("button", { onclick: () => setScale(-0.1), "aria-label": "Smaller text" }, "A −"),
      h("button", { onclick: () => setScale(0.1), "aria-label": "Bigger text" }, "A +")),
    h("hr"),
    h("fieldset", {},
      h("legend", {}, "Colours"),
      h("div", { class: "row" }, themeBtn("dark", "Dark"), themeBtn("light", "Light"), themeBtn("auto", "Auto"))),
    h("hr"),
    intimateBtn,
    h("p", { class: "muted" }, "Turn this off when you're out if you'd rather hide the questions about sex."),
    h("hr"),
    refreshBtn,
  );
}

function intimateLabel() {
  return settings.intimate ? "Intimate questions: shown" : "Intimate questions: hidden";
}

function allowed(item) { return settings.intimate || !item.intimate; }

// ── Deck: one card at a time ──────────────────────────────────────────────────

function renderDeck(ex) {
  const key = KEYS.deck(ex.id);
  let st = load(key, null);
  if (!st || !Array.isArray(st.order) || st.order.length !== ex.cards.length) {
    st = { order: shuffle(ex.cards.map((_, i) => i)), pos: 0, firstAsker: 0 };
    save(key, st);
  }
  const visible = st.order.filter((i) => allowed(ex.cards[i]));
  if (st.pos > visible.length) st.pos = visible.length;

  const restart = h("button", { onclick: () => {
    save(key, { order: shuffle(ex.cards.map((_, i) => i)), pos: 0, firstAsker: st.firstAsker ? 0 : 1 });
    renderDeck(ex);
  } }, "Shuffle and start over");

  if (st.pos >= visible.length) {
    show(
      backButton(),
      h("h1", {}, ex.title),
      h("p", { class: "winner" }, "That's every question."),
      h("button", { class: "primary big", onclick: () => restart.click() }, "Shuffle and start over"),
    );
    return;
  }

  const card = ex.cards[visible[st.pos]];
  const asker = (st.pos + st.firstAsker) % 2;
  const move = (d) => {
    st.pos = Math.max(0, st.pos + d);
    save(key, st);
    renderDeck(ex);
  };

  show(
    backButton(),
    h("h1", {}, ex.title),
    howTo(ex, st.pos === 0),
    h("p", { class: "progress" }, `Question ${st.pos + 1} of ${visible.length}`),
    h("p", { class: "turn" }, `${name(asker)} asks ${name(1 - asker)}`),
    h("div", { class: "card" },
      h("p", { class: "question" }, card.text),
      ex.turnHint ? h("p", { class: "points muted" }, ex.turnHint) : null),
    h("button", { class: "primary big", onclick: () => move(1) }, "Next question"),
    h("button", { onclick: () => move(-1), disabled: st.pos === 0 }, "Previous"),
    h("hr"),
    restart,
  );
}

// ── 20 Questions game ─────────────────────────────────────────────────────────
// For each question: A asks B, then B asks A the same question.
// Right answer: answerer gets the question's points, asker gets 1.

function renderGame20(ex) {
  const g = load(KEYS.game, null);
  if (!g) return renderGameSetup(ex);
  if (g.done) return renderGameResults(ex, g);
  renderGameTurn(ex, g);
}

function renderGameSetup(ex) {
  let first = 0;
  let length = 20;
  const pool = ex.questions.filter(allowed);

  const n0 = h("input", { type: "text", id: "g0", value: settings.names[0], autocomplete: "off" });
  const n1 = h("input", { type: "text", id: "g1", value: settings.names[1], autocomplete: "off" });

  const firstRow = h("div", { class: "row" });
  const lenRow = h("div", { class: "row" });
  const drawFirst = () => {
    firstRow.replaceChildren(
      ...[0, 1].map((i) => h("button", {
        "aria-pressed": String(first === i),
        onclick: () => { first = i; drawFirst(); },
      }, (i === 0 ? n0.value : n1.value).trim() || `Partner ${i + 1}`)));
  };
  const drawLen = () => {
    lenRow.replaceChildren(
      ...[20, 10].map((n) => h("button", {
        "aria-pressed": String(length === n),
        onclick: () => { length = n; drawLen(); },
      }, n === 20 ? "20 (full)" : "10 (quick)")));
  };
  n0.addEventListener("input", drawFirst);
  n1.addEventListener("input", drawFirst);
  drawFirst();
  drawLen();

  const start = () => {
    settings.names = [n0.value.trim(), n1.value.trim()];
    saveSettings();
    const picks = shuffle(pool).slice(0, Math.min(length, pool.length)).map((q) => q.n);
    save(KEYS.game, { picks, qi: 0, leg: 0, first, scores: [0, 0], history: [], done: false });
    renderGame20(ex);
  };

  show(
    backButton(),
    h("h1", {}, ex.title),
    howTo(ex, true),
    h("div", {}, h("label", { for: "g0" }, "Player names"), n0),
    n1,
    h("fieldset", {}, h("legend", {}, "Who asks first?"), firstRow),
    h("fieldset", {}, h("legend", {}, "How many questions?"), lenRow),
    h("button", { class: "primary big", onclick: start }, "Start game"),
  );
}

function scoreboard(g) {
  return h("div", { class: "scores" },
    [0, 1].map((i) => h("div", { class: "score" },
      h("span", { class: "name" }, name(i)),
      h("span", { class: "num" }, String(g.scores[i])))));
}

function renderGameTurn(ex, g) {
  const q = ex.questions.find((x) => x.n === g.picks[g.qi]);
  const asker = g.leg === 0 ? g.first : 1 - g.first;
  const answerer = 1 - asker;

  const advance = () => {
    if (g.leg === 0) g.leg = 1;
    else { g.leg = 0; g.qi += 1; }
    if (g.qi >= g.picks.length) g.done = true;
    save(KEYS.game, g);
    renderGame20(ex);
  };

  const right = () => {
    g.scores[answerer] += q.points;
    g.scores[asker] += 1;
    g.history.push({ qi: g.qi, leg: g.leg, add: [[answerer, q.points], [asker, 1]] });
    announce(`${name(answerer)} plus ${q.points}, ${name(asker)} plus 1.`);
    advance();
  };
  const wrong = () => {
    g.history.push({ qi: g.qi, leg: g.leg, add: [] });
    announce("No points.");
    advance();
  };

  let ending = false;
  const endBtn = h("button", { onclick: () => {
    if (!ending) {
      ending = true;
      endBtn.textContent = "Tap again to end the game";
      return;
    }
    g.done = true;
    save(KEYS.game, g);
    renderGame20(ex);
  } }, "End game early");

  show(
    backButton(),
    h("h1", { class: "sr-only" }, `${ex.title}: ${name(asker)} asks ${name(answerer)}`),
    scoreboard(g),
    h("p", { class: "progress" }, `Question ${g.qi + 1} of ${g.picks.length}`),
    h("p", { class: "turn", "aria-hidden": "true" }, `${name(asker)} asks ${name(answerer)}`),
    h("div", { class: "card" },
      h("p", { class: "question" }, q ? q.text : "(missing question)"),
      h("p", { class: "points" }, `Worth ${q ? q.points : 0} ${q && q.points === 1 ? "point" : "points"}`)),
    h("button", { class: "primary big", onclick: right }, `${name(answerer)} got it`),
    h("button", { class: "big", onclick: wrong }, "Not quite"),
    h("hr"),
    h("button", { onclick: () => undo(ex, g), disabled: g.history.length === 0 }, "Undo last answer"),
    endBtn,
  );
}

function undo(ex, g) {
  const last = g.history.pop();
  if (!last) return;
  for (const [p, pts] of last.add) g.scores[p] -= pts;
  g.qi = last.qi;
  g.leg = last.leg;
  g.done = false;
  save(KEYS.game, g);
  announce("Last answer undone.");
  renderGame20(ex);
}

function renderGameResults(ex, g) {
  const [a, b] = g.scores;
  const headline = a === b ? "It's a tie!" : `${name(a > b ? 0 : 1)} wins!`;
  show(
    h("h1", {}, headline),
    scoreboard(g),
    h("p", {}, "The point isn't winning. It's what you learned about each other."),
    h("button", { class: "primary big", onclick: () => { drop(KEYS.game); renderGame20(ex); } }, "Play again"),
    g.history.length ? h("button", { onclick: () => undo(ex, g) }, "Undo last answer") : null,
    h("button", { onclick: () => { drop(KEYS.game); go("#/"); } }, "Home"),
  );
}

const RENDERERS = { deck: renderDeck, game20: renderGame20 };

// ── Start ─────────────────────────────────────────────────────────────────────

applySettings();

if ("serviceWorker" in navigator && !IS_LOCAL) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

loadContent().then((ok) => { if (ok) route(); });
