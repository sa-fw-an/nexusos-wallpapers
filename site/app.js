"use strict";
const PAGE = 40;
const BIG = 15e6; // larger pictures are only fetched for a download
const $ = id => document.getElementById(id);
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let all = [], shown = [], drawn = 0, current = null, source = "", loading = null, job = null, opened = false;

const encode = file => file.split("/").map(encodeURIComponent).join("/");
const full = w => source + encode(w.file);
const small = w => w.preview ? `previews/${encode(w.file)}.webp?v=${w.bytes}` : full(w);
const fold = text => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const megabytes = n => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`;

function title(name) {
  const text = name.replace(/\.[^.]+$/, "").replace(/[_\s]+/g, " ").replace(/(?<=\D)-(?=\D)|\s-\s/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : name;
}

function item([file, width, height, bytes, preview]) {
  const cut = file.indexOf("/"), set = cut < 0 ? "Other" : file.slice(0, cut), name = file.slice(cut + 1);
  let key = 2166136261; // the same mixed order for everybody and on every visit
  for (const c of file) key = Math.imul(key ^ c.codePointAt(0), 16777619);
  key ^= key >>> 15; key = Math.imul(key, 2246822507); key ^= key >>> 13;
  return { file, preview, width, height, bytes, set, name, title: title(name), words: fold(`${name} ${title(name)} ${set}`), key: key >>> 0 };
}

const SIZES = {
  qhd: w => w.width * w.height >= 2560 * 1440,
  "4k": w => w.width * w.height >= 3840 * 2160,
  tall: w => w.height > w.width,
};
const ORDERS = {
  name: (a, b) => a.title.localeCompare(b.title, "en", { numeric: true }),
  big: (a, b) => b.width * b.height - a.width * a.height || b.bytes - a.bytes,
};

const filters = { q: "", set: "", size: "", sort: "" };

function readAddress() {
  const p = new URLSearchParams(location.search);
  for (const k in filters) filters[k] = p.get(k) ?? "";
  if (!(filters.size in SIZES)) filters.size = "";
  if (!(filters.sort in ORDERS)) filters.sort = "";
  if (!all.some(w => w.set === filters.set)) filters.set = "";
  $("search").value = filters.q; $("size").value = filters.size; $("sort").value = filters.sort;
}

function writeAddress() {
  const p = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
  history.replaceState(history.state, "", (p.size ? "?" + p : location.pathname) + location.hash);
}

function drawSets() {
  const counts = new Map();
  for (const w of all) counts.set(w.set, (counts.get(w.set) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  $("sets").replaceChildren(...[["", all.length], ...sorted].map(([set, n]) => {
    const b = document.createElement("button"), count = document.createElement("span");
    b.type = "button"; b.dataset.set = set; b.textContent = set || "All"; count.textContent = n; b.append(count);
    b.onclick = () => { filters.set = set; apply(); };
    return b;
  }));
}

function apply() {
  const words = fold(filters.q).split(/\s+/).filter(Boolean);
  shown = all.filter(w => (!filters.set || w.set === filters.set) && (SIZES[filters.size]?.(w) ?? true) && words.every(x => w.words.includes(x)));
  shown.sort(ORDERS[filters.sort] ?? ((a, b) => a.key - b.key));
  for (const b of $("sets").children) b.setAttribute("aria-pressed", b.dataset.set === filters.set);
  $("count").textContent = `${shown.length.toLocaleString("en")} ${shown.length === 1 ? "wallpaper" : "wallpapers"}`;
  drawn = 0;
  $("grid").replaceChildren();
  $("empty").hidden = shown.length > 0;
  if (!shown.length) say("Nothing matches your search.", "Clear search", () => {
    for (const k in filters) filters[k] = "";
    $("search").value = $("size").value = $("sort").value = ""; apply();
  });
  writeAddress(); draw();
}

function say(text, button, action) {
  $("empty").hidden = false; $("empty-text").textContent = text;
  $("empty-button").textContent = button; $("empty-button").onclick = action;
}

function draw() {
  const part = document.createDocumentFragment();
  for (const w of shown.slice(drawn, drawn + PAGE)) {
    const a = document.createElement("a"), img = document.createElement("img"), name = document.createElement("span");
    a.className = "tile"; a.href = "#" + encode(w.file);
    img.loading = "lazy"; img.decoding = "async"; img.alt = "";
    img.onload = () => img.classList.add("ready");
    img.onerror = () => { // a hiccup on the way: two more tries, not all at the same time
      const n = Number(img.dataset.tries ?? 0) + 1;
      img.dataset.tries = n;
      if (n < 3) setTimeout(() => { if (img.isConnected) img.src = small(w); }, n * 1500 + Math.random() * 1500);
    };
    img.src = small(w); name.textContent = w.title;
    a.append(img, name); part.append(a);
  }
  drawn = Math.min(drawn + PAGE, shown.length);
  $("grid").append(part);
  // still in reach on a tall screen: the observer only reports changes
  watcher.unobserve($("more")); if (drawn < shown.length) watcher.observe($("more"));
}
const watcher = new IntersectionObserver(e => { if (e.at(-1).isIntersecting && drawn < shown.length) draw(); }, { rootMargin: "800px" });

// ---- one picture
function fromAddress() {
  let file = "";
  try { file = decodeURIComponent(location.hash.slice(1)); } catch {}
  const w = file && all.find(x => x.file === file);
  if (w) show(w); else if ($("viewer").open) { opened = false; $("viewer").close(); }
}

function show(w) {
  current = w; job?.abort(); reset();
  const at = shown.indexOf(w);
  $("v-name").textContent = w.title;
  const facts = $("v-facts");
  facts.textContent = (w.width ? `${w.width} × ${w.height}, ${megabytes(w.bytes)}, ` : "") + w.set;
  const id = /^wallhaven-([a-z0-9]{6})\b/.exec(w.name)?.[1];
  if (id) {
    const a = document.createElement("a");
    a.href = `https://wallhaven.cc/w/${id}`; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Source";
    facts.append(", ", a);
  }
  $("prev").disabled = $("next").disabled = false;
  $("prev").hidden = at <= 0; $("next").hidden = at < 0 || at >= shown.length - 1;
  $("v-small").src = small(w); $("v-small").alt = w.title;
  const big = $("v-full");
  big.classList.remove("ready"); big.removeAttribute("src");
  clearTimeout(loading);
  if (Date.now() > pause && w.bytes <= BIG && !navigator.connection?.saveData) loading = setTimeout(() => { big.src = full(w); }, 200);
  if (!$("viewer").open) { $("viewer").showModal(); document.documentElement.style.overflow = "hidden"; }
}
let pause = 0; // GitHub limits how much one address may fetch: after a refusal the previews have to do for a while
$("v-full").onerror = () => { if ($("v-full").hasAttribute("src")) pause = Date.now() + 60000; };
$("v-full").onload = () => $("v-full").classList.add("ready");

function step(by) {
  const at = shown.indexOf(current), w = at < 0 ? null : shown[at + by];
  if (!w) return;
  history.replaceState(history.state, "", "#" + encode(w.file)); show(w);
  while (drawn <= at + by && drawn < shown.length) draw();
}

function leave() {
  if (opened) { opened = false; history.back(); return; }
  history.replaceState(null, "", location.pathname + location.search);
  if ($("viewer").open) $("viewer").close();
}

$("viewer").addEventListener("close", () => {
  clearTimeout(loading); job?.abort(); reset();
  $("v-full").removeAttribute("src"); document.documentElement.style.overflow = "";
  if (location.hash) leave();
  const at = shown.indexOf(current); // where the visitor went on to
  const tile = $("grid").children[at];
  tile?.focus({ preventScroll: true }); tile?.scrollIntoView({ block: "nearest" });
});
$("viewer").addEventListener("cancel", e => { e.preventDefault(); leave(); });
$("grid").addEventListener("click", e => {
  const tile = e.target.closest(".tile");
  if (!tile || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // a new tab or window is the browser's
  e.preventDefault(); // open at once, not only when the address has changed
  history.pushState(null, "", tile.getAttribute("href")); opened = true; fromAddress();
});
$("close").onclick = leave;
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("viewer").addEventListener("keydown", e => {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1); else return;
  e.preventDefault();
});
let from = null;
$("stage").addEventListener("touchstart", e => { from = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
$("stage").addEventListener("touchend", e => {
  if (!from || e.touches.length || visualViewport?.scale > 1.01) return;
  const t = e.changedTouches[0], x = t.clientX - from.clientX, y = t.clientY - from.clientY;
  from = null;
  if (Math.abs(x) > 50 && Math.abs(x) > 2 * Math.abs(y)) step(x < 0 ? 1 : -1);
}, { passive: true });

// ---- download: straight from GitHub to the visitor
function reset(text = "Download") {
  job = null; $("d-text").textContent = text; $("d-bar").style.transform = "scaleX(0)";
}

$("download").onclick = async () => {
  if (job) { job.abort(); return reset(); }
  const w = current, mine = job = new AbortController();
  $("d-text").textContent = "0 %";
  try {
    const answer = await fetch(full(w), { signal: mine.signal });
    if (answer.status === 429) { pause = Date.now() + 60000; if (job === mine) reset("Busy, try in a minute"); return; }
    if (!answer.ok) throw new Error(answer.status);
    const reader = answer.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (job !== mine) return reader.cancel();
      parts.push(value); got += value.length;
      const share = w.bytes ? Math.min(1, got / w.bytes) : 0;
      $("d-text").textContent = w.bytes ? `${Math.round(share * 100)} %` : megabytes(got); $("d-bar").style.transform = `scaleX(${share})`;
    }
    if (job !== mine) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(parts, { type: answer.headers.get("Content-Type") ?? "" }));
    a.download = w.name.trim(); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    reset("Downloaded");
  } catch {
    if (job === mine) reset("Try again");
  }
};

// ---- the rest
let typing;
$("search").oninput = e => { clearTimeout(typing); typing = setTimeout(() => { filters.q = e.target.value.trim(); apply(); }, 120); };
$("size").onchange = e => { filters.size = e.target.value; apply(); };
$("sort").onchange = e => { filters.sort = e.target.value; apply(); };
$("credits-open").onclick = () => $("credits").showModal();
$("credits-close").onclick = () => $("credits").close();
$("credits").onclick = e => { if (e.target === $("credits")) $("credits").close(); };
addEventListener("hashchange", fromAddress);

$("theme").onclick = e => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : !matchMedia("(prefers-color-scheme: light)").matches;
  const change = () => {
    root.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch {}
  };
  if (!document.startViewTransition || calm.matches) return change();
  const b = e.currentTarget.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(change).ready.then(() => root.animate(
    { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
    { duration: 480, easing: "cubic-bezier(.4, 0, .2, 1)", pseudoElement: "::view-transition-new(root)" })).catch(() => {});
};

async function start() {
  $("empty").hidden = true;
  try {
    const answer = await fetch("list.json", { cache: "no-cache" });
    if (!answer.ok) throw new Error(answer.status);
    const list = await answer.json();
    source = `https://raw.githubusercontent.com/${list.repo}/${list.branch}/`;
    all = list.items.map(item);
    readAddress(); drawSets(); apply(); fromAddress();
  } catch {
    say("The wallpapers could not be loaded.", "Try again", start);
  }
}
start();

if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
