interface ArtifactMeta {
  id: string;
  title: string;
  kind: string;
  tags: string[];
  summary?: string;
  language?: string;
  source?: { agent?: string; session?: string; project?: string; repo?: string };
  related?: string[];
  createdAt: string;
  updatedAt: string;
}

interface SearchHit {
  meta: ArtifactMeta;
  snippet: string;
  score?: number;
  matchedTerms?: string[];
}

const brandEl = document.getElementById("brand") as HTMLAnchorElement;
const listEl = document.getElementById("list") as HTMLUListElement;
const frameEl = document.getElementById("frame") as HTMLIFrameElement;
const headerEl = document.getElementById("preview-header") as HTMLDivElement;
const emptyEl = document.getElementById("preview-empty") as HTMLDivElement;
const statusEl = document.getElementById("status") as HTMLDivElement;
const searchEl = document.getElementById("search") as HTMLInputElement;
const kindEl = document.getElementById("kind") as HTMLSelectElement;
const tagEl = document.getElementById("tag") as HTMLSelectElement;
const layoutEl = document.getElementById("layout") as HTMLElement;
const backEl = document.getElementById("back-to-list") as HTMLButtonElement;
const statsTotalEl = document.getElementById("stats-total") as HTMLSpanElement;
const statsBarsEl = document.getElementById("stats-bars") as HTMLDivElement;
const recentListEl = document.getElementById("recent-list") as HTMLUListElement;
const previewEl = frameEl.closest(".preview") as HTMLElement;
const sidebarToggleEl = document.getElementById("sidebar-toggle") as HTMLButtonElement;

let all: ArtifactMeta[] = [];
let searchHits: SearchHit[] | null = null;
let selectedId: string | null = null;
let query = "";
let kindFilter = "";
let tagFilter = "";
let mobileView: "list" | "preview" = "list";
let searchTimer: ReturnType<typeof setTimeout> | null = null;

function skeletonHtml(): string {
  return Array.from({ length: 4 }, () =>
    `<li class="skeleton-row"><div class="skeleton-line wide"></div><div class="skeleton-line narrow"></div></li>`
  ).join("");
}

function showListError(message: string): void {
  listEl.innerHTML = `<li class="list-error">${escapeHtml(message)}<br><button type="button" id="retry-load">retry</button></li>`;
  document.getElementById("retry-load")?.addEventListener("click", () => loadList());
}

async function loadList() {
  listEl.innerHTML = skeletonHtml();
  try {
    const res = await fetch("/api/artifacts");
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.json();
    all = data.items;
    render();
    renderTopContent();
    updateTagOptions();
  } catch {
    showListError("Could not load artifacts.");
    statusEl.textContent = "offline";
    statusEl.classList.remove("live");
  }
}

function selectFromUrl() {
  const id = new URLSearchParams(location.search).get("id");
  if (id) select(id, { updateUrl: false });
  else setMobileView("list", { updateUrl: false });
}

function updateTagOptions(): void {
  const tags = new Set<string>();
  for (const m of all) for (const t of m.tags) tags.add(t);
  const sorted = [...tags].sort();
  const current = tagEl.value;
  tagEl.innerHTML = '<option value="">all tags</option>';
  for (const t of sorted) {
    const opt = document.createElement("option");
    opt.value = t;
    opt.textContent = t;
    if (t === current) opt.selected = true;
    tagEl.appendChild(opt);
  }
}

function highlightSnippet(snippet: string, terms: string[]): string {
  if (terms.length === 0) return escapeHtml(snippet);
  const escaped = escapeHtml(snippet);
  const pattern = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`(${pattern})`, "gi");
  return escaped.replace(re, "<mark>$1</mark>");
}

function render() {
  if (searchHits !== null) {
    renderSearchResults(searchHits);
    return;
  }
  const q = query.trim().toLowerCase();
  const filtered = all.filter((m) => {
    if (kindFilter && m.kind !== kindFilter) return false;
    if (tagFilter && !m.tags.includes(tagFilter)) return false;
    if (!q) return true;
    const hay = `${m.title} ${m.summary ?? ""} ${m.tags.join(" ")} ${m.id}`.toLowerCase();
    return hay.includes(q);
  });
  listEl.innerHTML = "";
  for (const m of filtered) {
    listEl.appendChild(createListItem(m));
  }
}

function renderSearchResults(hits: SearchHit[]): void {
  listEl.innerHTML = "";
  for (const hit of hits) {
    const li = createListItem(hit.meta);
    if (hit.snippet && hit.matchedTerms) {
      const snippetDiv = document.createElement("div");
      snippetDiv.className = "snippet";
      snippetDiv.innerHTML = highlightSnippet(hit.snippet, hit.matchedTerms);
      li.appendChild(snippetDiv);
    }
    listEl.appendChild(li);
  }
}

function createListItem(m: ArtifactMeta): HTMLLIElement {
  const li = document.createElement("li");
  li.dataset.id = m.id;
  li.setAttribute("role", "option");
  li.setAttribute("tabindex", "0");
  li.setAttribute("aria-selected", String(m.id === selectedId));
  if (m.id === selectedId) li.classList.add("active");
  li.innerHTML = `
    <div class="title"><span class="kind">${m.kind}</span><span>${escapeHtml(m.title)}</span></div>
    <div class="meta">${m.id} · ${relTime(m.updatedAt)}${m.source?.agent ? ` · ${escapeHtml(m.source.agent)}` : ""}</div>
    ${m.summary ? `<div class="summary">${escapeHtml(m.summary)}</div>` : ""}
  `;
  li.addEventListener("click", () => select(m.id));
  li.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      select(m.id);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      (li.nextElementSibling as HTMLElement)?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      (li.previousElementSibling as HTMLElement)?.focus();
    }
  });
  return li;
}

function showFrameLoading(): void {
  hideFrameLoading();
  const loader = document.createElement("div");
  loader.className = "frame-loading";
  loader.id = "frame-loader";
  loader.textContent = "loading…";
  previewEl.appendChild(loader);
}

function hideFrameLoading(): void {
  document.getElementById("frame-loader")?.remove();
}

function select(id: string, opts: { updateUrl?: boolean } = {}) {
  selectedId = id;
  setMobileView("preview", { updateUrl: false });
  for (const li of listEl.querySelectorAll("li")) {
    const isActive = (li as HTMLLIElement).dataset.id === id;
    li.classList.toggle("active", isActive);
    li.setAttribute("aria-selected", String(isActive));
  }
  const meta = all.find((m) => m.id === id);
  headerEl.innerHTML = meta ? renderHeader(meta) : "";
  bindCopyButton();
  emptyEl.hidden = true;
  frameEl.hidden = false;
  showFrameLoading();
  previewEl.classList.remove("fade-in");
  frameEl.src = `/render/${encodeURIComponent(id)}?t=${Date.now()}`;
  if (opts.updateUrl !== false) replaceUrlId(id);
}

function renderHeader(meta: ArtifactMeta): string {
  const copyBtn = `<button class="copy-link" data-url="${location.origin}/a/${encodeURIComponent(meta.id)}">copy link</button>`;
  const relatedLinks = (meta.related ?? [])
    .map((rid) => `<a class="related-link" data-related-id="${escapeHtml(rid)}">${escapeHtml(rid)}</a>`)
    .join(" ");
  const relatedHtml = relatedLinks ? `<span class="tags">related: ${relatedLinks}</span>` : "";
  return `<span><strong>${escapeHtml(meta.title)}</strong> <span class="tags">${escapeHtml(meta.id)}</span> ${copyBtn}</span>
     <span class="tags">${meta.tags.map(escapeHtml).join(" · ")}</span>${relatedHtml}`;
}

function bindCopyButton(): void {
  const btn = headerEl.querySelector(".copy-link") as HTMLButtonElement | null;
  if (!btn) return;
  btn.addEventListener("click", async () => {
    const url = btn.dataset.url!;
    try {
      await navigator.clipboard.writeText(url);
      btn.textContent = "copied";
      setTimeout(() => { btn.textContent = "copy link"; }, 1500);
    } catch {
      btn.textContent = "failed";
      setTimeout(() => { btn.textContent = "copy link"; }, 1500);
    }
  });
  for (const a of headerEl.querySelectorAll(".related-link")) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const rid = (a as HTMLElement).dataset.relatedId;
      if (rid) select(rid);
    });
  }
}

function setMobileView(view: "list" | "preview", opts: { updateUrl?: boolean } = {}) {
  mobileView = view;
  layoutEl.classList.toggle("mobile-list", mobileView === "list");
  layoutEl.classList.toggle("mobile-preview", mobileView === "preview");
  if (view === "list" && opts.updateUrl !== false) replaceUrlId(null);
}

function replaceUrlId(id: string | null) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("id", id);
  else url.searchParams.delete("id");
  history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

let lastPoll = new Date().toISOString();
const POLL_INTERVAL = 15000;
const MAX_BACKOFF = 120000;
let currentInterval = POLL_INTERVAL;
let pollTimer: ReturnType<typeof setTimeout> | null = null;

async function poll() {
  if (document.hidden) return;
  try {
    const res = await fetch(`/api/events?since=${encodeURIComponent(lastPoll)}`);
    if (res.ok) {
      const data = await res.json();
      lastPoll = data.updatedSince;
      for (const meta of data.items as ArtifactMeta[]) {
        upsert(meta);
        if (meta.id === selectedId) select(meta.id);
      }
      statusEl.textContent = "live";
      statusEl.classList.add("live");
      currentInterval = POLL_INTERVAL;
    }
  } catch {
    statusEl.textContent = "offline";
    statusEl.classList.remove("live");
    currentInterval = Math.min(currentInterval * 2, MAX_BACKOFF);
  }
  schedulePoll();
}

function schedulePoll() {
  if (pollTimer !== null) clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, currentInterval);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    currentInterval = POLL_INTERVAL;
    poll();
  }
});

function upsert(meta: ArtifactMeta) {
  const idx = all.findIndex((m) => m.id === meta.id);
  if (idx >= 0) all[idx] = meta;
  else all.unshift(meta);
  all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  render();
  renderTopContent();
  updateTagOptions();
}

function renderTopContent() {
  statsTotalEl.textContent = String(all.length);

  const counts = new Map<string, number>();
  for (const m of all) counts.set(m.kind, (counts.get(m.kind) ?? 0) + 1);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const max = sorted.length > 0 ? sorted[0][1] : 1;

  statsBarsEl.innerHTML = sorted
    .map(
      ([kind, count]) =>
        `<div class="stats-row">
          <span class="kind">${escapeHtml(kind)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${(count / max) * 100}%"></div></div>
          <span class="count">${count}</span>
        </div>`,
    )
    .join("");

  const recent = all.slice(0, 5);
  if (recent.length === 0) {
    recentListEl.innerHTML = '<li class="recent-empty">no artifacts yet</li>';
    return;
  }
  recentListEl.innerHTML = recent
    .map(
      (m) =>
        `<li>
          <a data-id="${escapeHtml(m.id)}">
            <span class="kind-badge">${escapeHtml(m.kind)}</span>
            <span class="title-text">${escapeHtml(m.title)}</span>
          </a>
          <span class="time">${relTime(m.updatedAt)}</span>
        </li>`,
    )
    .join("");

  for (const a of recentListEl.querySelectorAll("a[data-id]")) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      select((a as HTMLAnchorElement).dataset.id!);
    });
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function relTime(iso: string): string {
  const t = new Date(iso).getTime();
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

async function serverSearch(): Promise<void> {
  const q = query.trim();
  if (q.length < 2) {
    searchHits = null;
    render();
    return;
  }
  const params = new URLSearchParams({ q });
  if (kindFilter) params.set("kind", kindFilter);
  if (tagFilter) params.set("tag", tagFilter);
  try {
    const res = await fetch(`/api/search?${params}`);
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.json();
    searchHits = data.hits;
    render();
  } catch {
    searchHits = null;
    render();
  }
}

function debouncedSearch(): void {
  if (searchTimer !== null) clearTimeout(searchTimer);
  if (query.trim().length < 2) {
    searchHits = null;
    render();
    return;
  }
  searchTimer = setTimeout(() => serverSearch(), 300);
}

searchEl.addEventListener("input", () => {
  query = searchEl.value;
  debouncedSearch();
});
kindEl.addEventListener("change", () => {
  kindFilter = kindEl.value;
  if (query.trim().length >= 2) debouncedSearch();
  else render();
});
tagEl.addEventListener("change", () => {
  tagFilter = tagEl.value;
  if (query.trim().length >= 2) debouncedSearch();
  else render();
});
backEl.addEventListener("click", () => {
  setMobileView("list");
});
brandEl.addEventListener("click", (e) => {
  e.preventDefault();
  deselect();
});

if (localStorage.getItem("sidebar-collapsed") === "true") {
  layoutEl.classList.add("sidebar-collapsed");
}
sidebarToggleEl.addEventListener("click", () => {
  const collapsed = layoutEl.classList.toggle("sidebar-collapsed");
  localStorage.setItem("sidebar-collapsed", String(collapsed));
});

frameEl.addEventListener("load", () => {
  hideFrameLoading();
  previewEl.classList.add("fade-in");
});

function deselect() {
  selectedId = null;
  for (const li of listEl.querySelectorAll("li")) {
    li.classList.remove("active");
    li.setAttribute("aria-selected", "false");
  }
  headerEl.innerHTML = "";
  emptyEl.hidden = false;
  frameEl.hidden = true;
  frameEl.src = "";
  replaceUrlId(null);
  setMobileView("list", { updateUrl: false });
}
window.addEventListener("popstate", selectFromUrl);

loadList().then(selectFromUrl);
poll();
