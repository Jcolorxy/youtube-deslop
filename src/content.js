(() => {
const api = globalThis.browser ?? globalThis.chrome;
const { DEFAULTS, videoIdFrom, parseLookup } = YDS;

const CARDS = [
  // desktop
  'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-grid-video-renderer',
  'ytd-reel-item-renderer', 'yt-lockup-view-model',
  // Shorts tiles, both sites
  'ytm-shorts-lockup-view-model-v2', 'ytm-shorts-lockup-view-model',
  // mobile
  'ytm-rich-item-renderer', 'ytm-video-with-context-renderer', 'ytm-compact-video-renderer',
  // suggestions drawn over the player when a video ends
  'a.ytp-videowall-still', 'a.ytp-modern-videowall-still', 'a.ytp-suggestion-link',
].join(',');
const WAIT_MS = 2500;   // a slow check never keeps a card dimmed longer than this
const GAP_MS = 250, PARALLEL = 2;

let S = { ...DEFAULTS }, pausedUntil = 0, dead = false;
const cards = new WeakMap(); // card -> {id, act}
const send = m => api.runtime.sendMessage(m).catch(e => {
  // After the extension is reloaded, the old script in an open tab can only step aside.
  if (/context invalidated/i.test(e?.message)) dead = true;
  return null;
});

// ---------- which pages are filtered ----------
const filtered = () => S.on && YDS.pageFiltered(location.pathname);
// The stylesheet hides Shorts shelves by itself, so it needs to know which pages to leave alone.
const markPage = () => {
  const p = YDS.pageFiltered(location.pathname) ? 'feed' : 'open', d = document.documentElement.dataset;
  if (d.ydsPage !== p) d.ydsPage = p;
};

// ---------- lookups ----------
const FIELDS = 'engagementPanels.engagementPanelSectionListRenderer.content.structuredDescriptionContentRenderer.items.howThisWasMadeSectionViewModel(bodyHeader.content,bodyText.content),' +
  'contents.twoColumnWatchNextResults.results.results.contents.videoSecondaryInfoRenderer.owner.videoOwnerRenderer(title.runs.text,navigationEndpoint(browseEndpoint,showDialogCommand.panelLoadingStrategy.inlineContent.dialogViewModel.customContent.listViewModel.listItems.listItemViewModel.title))';
let version;
const clientVersion = () => {
  // Only the desktop site's number belongs to the WEB client that lookups use.
  if (!version && location.hostname === 'www.youtube.com')
    for (const s of document.scripts) if ((version = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(s.textContent)?.[1])) break;
  return version || '2.20261201.01.00';
};
const queue = [], inflight = new Map();
let active = 0, nextAt = 0;
const lookup = (id, urgent) => {
  if (inflight.has(id)) return inflight.get(id);
  const p = new Promise(res => { queue[urgent ? 'unshift' : 'push']({ id, res }); pump(); }).finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
};
const pump = () => {
  if (active >= PARALLEL || !queue.length) return;
  const wait = nextAt - Date.now();
  if (wait > 0) { setTimeout(pump, wait); return; }
  nextAt = Date.now() + GAP_MS;
  active++;
  const { id, res } = queue.shift();
  fetchOne(id).then(res, () => res(null)).finally(() => { active--; pump(); });
  pump();
};
const fetchOne = async id => {
  if (Date.now() < pausedUntil) return null;
  // Signed out on purpose: lookups must not touch your account or watch history.
  const r = await fetch('/youtubei/v1/next?prettyPrint=false', {
    method: 'POST', credentials: 'omit', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', 'X-Goog-FieldMask': FIELDS },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: clientVersion(), hl: 'en' } }, videoId: id }),
  });
  if (r.status === 403 || r.status === 429) {
    const a = await send({ type: 'limited', status: r.status });
    pausedUntil = a?.pausedUntil || Date.now() + 6e4;
    setTimeout(recheck, pausedUntil - Date.now() + 500);
    return null;
  }
  return r.ok ? parseLookup(await r.json()) : null;
};

// ---------- cards ----------
const describe = el => {
  const a = el.matches('a') ? el : el.querySelector('a[href*="/watch?v="], a[href*="/shorts/"]');
  const id = videoIdFrom(a?.getAttribute('href'));
  if (!id) return null;
  const t = el.querySelector('#video-title, h3, .media-item-headline, .ytp-videowall-still-info-title, .ytp-modern-videowall-still-info-title');
  return {
    id, short: /\/shorts\//.test(a.getAttribute('href')),
    title: (t?.getAttribute('title') || t?.textContent || a.getAttribute('aria-label') || '').trim().slice(0, 200),
    handle: el.querySelector('a[href^="/@"]')?.getAttribute('href') || '',
  };
};
const mark = (el, act) => { if (act) { if (el.dataset.yds !== act) el.dataset.yds = act; } else if (el.dataset.yds) delete el.dataset.yds; };
const same = (el, id) => cards.get(el)?.id === id;

const apply = (el, v, d) => {
  if (!same(el, v.id)) return; // YouTube reused the element for another video
  const c = cards.get(el);
  c.act = d.act;
  mark(el, d.act === 'hide' ? 'hide' : '');
  countSoon();
};

const near = new IntersectionObserver(es => {
  for (const e of es) if (e.isIntersecting) { near.unobserve(e.target); resolve(e.target); }
}, { rootMargin: '900px 0px' });

const resolve = async el => {
  const c = cards.get(el);
  if (!c || c.act !== 'ask') return;
  if (Date.now() < pausedUntil) return;
  c.act = 'busy';
  mark(el, 'wait');
  const t = setTimeout(() => { if (same(el, c.id) && c.act === 'busy') mark(el, ''); }, WAIT_MS);
  const r = await lookup(c.id);
  const d = r && await send({ type: 'learn', v: c.v, r });
  clearTimeout(t);
  if (d?.act) apply(el, c.v, d);
  else if (same(el, c.id)) { c.act = 'unknown'; mark(el, ''); } // fail open
};

const addButton = el => {
  if (el.matches('a') || el.querySelector(':scope > .yds-btn')) return;
  const b = document.createElement('button');
  b.className = 'yds-btn'; b.type = 'button'; b.textContent = 'Block, AI';
  b.title = 'Hide every video from this channel';
  for (const t of ['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'touchend']) b.addEventListener(t, e => e.stopPropagation());
  b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    if (!e.isTrusted) return; // a script on the page must not be able to change your rules
    const c = cards.get(el);
    if (c) blockVideo(c.v);
  });
  el.classList.add('yds-host');
  el.append(b);
};

const outer = el => !el.parentElement?.closest(CARDS); // cards nest; the outermost one leaves no gap when hidden
// A long feed holds hundreds of cards and the page changes many times a second,
// so only cards that are new or have changed inside are read. Searching the whole page is
// the slow part: that happens after a settings or page change, and every 2 seconds in case one was missed.
const FULL_MS = 2000;
let changed = new Set(), fullAt = 0, wasOn = null;
const note = records => {
  if (records.length > 400) { fullAt = 0; return; } // a new page: one full search is cheaper
  const done = new Set();
  for (const r of records) {
    if (!done.has(r.target)) {
      done.add(r.target);
      for (let c = r.target.closest?.(CARDS); c; c = c.parentElement?.closest(CARDS)) changed.add(c);
    }
    for (const n of r.addedNodes) if (n.nodeType === 1) {
      if (n.matches(CARDS)) changed.add(n);
      if (n.firstElementChild) for (const c of n.querySelectorAll(CARDS)) changed.add(c);
    }
  }
};
const scan = async () => {
  if (dead) return;
  markPage();
  const on = filtered(), batch = [];
  if (on !== wasOn) { wasOn = on; fullAt = 0; }
  const full = Date.now() - fullAt > FULL_MS, list = full ? document.querySelectorAll(CARDS) : changed;
  if (full) fullAt = Date.now();
  changed = new Set();
  for (const el of list) {
    if (!el.isConnected || !outer(el)) continue;
    const v = on && describe(el);
    if (!v) { if (cards.has(el)) { cards.delete(el); mark(el, ''); el.querySelector(':scope > .yds-btn')?.remove(); } continue; }
    addButton(el);
    const c = cards.get(el);
    // The title or channel link can arrive after the video link.
    if (c && c.id === v.id && (c.v.handle || !v.handle) && (c.v.title || !v.title)) continue;
    cards.set(el, { id: v.id, v, act: 'new' });
    if (v.short && S.shorts === 'remove') { mark(el, 'hide'); cards.get(el).act = 'shorts'; continue; }
    mark(el, '');
    batch.push([el, v]);
  }
  countSoon();
  if (!batch.length) return;
  const a = await send({ type: 'check', vids: batch.map(b => b[1]) });
  if (!a?.out) return;
  pausedUntil = Math.max(pausedUntil, a.pausedUntil);
  batch.forEach(([el, v], i) => {
    if (cards.get(el)?.v !== v) return;
    const d = a.out[i];
    if (d.act !== 'ask') return apply(el, v, d);
    cards.get(el).act = 'ask';
    near.unobserve(el); near.observe(el);
  });
};
const recheck = () => {
  for (const el of document.querySelectorAll(CARDS)) cards.delete(el);
  fullAt = 0;
  current = openId = null;
  scan(); page();
};

let countTimer, lastCount = -1;
const hiddenCount = () => [...document.querySelectorAll('[data-yds="hide"]')].filter(e => cards.get(e)?.act === 'hide').length;
const countSoon = () => { clearTimeout(countTimer); countTimer = setTimeout(() => { const n = hiddenCount(); if (n !== lastCount) send({ type: 'badge', n: lastCount = n }); }, 300); };

// ---------- blocking ----------
const toast = (text, label, fn) => {
  if (!document.body) return;
  document.querySelector('.yds-toast')?.remove();
  const t = document.createElement('div'); t.className = 'yds-toast'; t.setAttribute('role', 'status');
  const s = document.createElement('span'); s.textContent = text; t.append(s);
  if (fn) { const b = document.createElement('button'); b.textContent = label; b.onclick = e => { if (e.isTrusted) { t.remove(); fn(); } }; t.append(b); }
  document.body.append(t);
  setTimeout(() => t.remove(), 7000);
};
const rule = (list, channel, remove) => send({ type: 'rule', list, channel, remove });
const blockVideo = async v => {
  let c = null;
  const a = await send({ type: 'check', vids: [{ ...v, quiet: true }] });
  if (a?.out?.[0].ch) c = a.out[0];
  if (!c) c = await lookup(v.id, true);
  if (!c?.ch && !c?.handle) c = v.handle ? { handle: v.handle } : null;
  if (!c) return toast("Couldn't find this video's channel. Try again in a minute.");
  const r = await rule('block', c);
  if (!r?.ok) return toast("That didn't save. Reload the page and try again.");
  toast(`Blocked ${c.name || c.handle || 'channel'}`, 'Undo', () => rule('block', c, true));
};

// ---------- the video or Short that is open ----------
let current = null, openId = null, skipTimer, redirect = {};
const page = async () => {
  if (dead) return;
  const id = videoIdFrom(location.pathname + location.search), isShort = location.pathname.startsWith('/shorts');
  if (S.on && S.shorts === 'remove' && isShort) {
    // Ask once: this runs on every page change, and each new request would cancel the one in progress.
    // The timer tries again if the page is somehow still here.
    const now = Date.now();
    if (redirect.id !== id || now - redirect.at > 5000) { redirect = { id, at: now }; location.replace(id ? `/watch?v=${id}` : '/'); setTimeout(page, 5100); }
    return;
  }
  if (openId === id) { if (id) bar(); return; }
  openId = id;
  clearTimeout(skipTimer);
  document.querySelector('.yds-bar')?.remove();
  current = id ? { id, d: null } : null;
  if (!id || !S.on) return;
  const me = current, v = { id, quiet: true, title: '' };
  let d = (await send({ type: 'check', vids: [v] }))?.out?.[0];
  // Always learn the channel here, so the popup can block or allow it.
  if (d && (d.act === 'ask' || !d.ch)) { const r = await lookup(id, true); if (r) d = await send({ type: 'learn', v, r }); }
  if (current !== me || !d) return;
  me.d = d;
  if (isShort && S.shorts === 'filter' && d.act === 'hide') return skipShort(id);
  bar();
};
const skipShort = (id, tries = 0) => {
  clearTimeout(skipTimer);
  if (videoIdFrom(location.pathname) !== id) return;
  if (tries > 12) return toast('This Short is AI-generated');
  // The player's buttons can arrive after the answer does, and a click can be ignored while it loads.
  const next = document.querySelector('#navigation-button-down button');
  if (next) { if (!tries) toast('Skipped an AI Short'); next.click(); }
  skipTimer = setTimeout(() => skipShort(id, tries + 1), 700);
};
const bar = () => {
  const d = current?.d;
  if (d?.act !== 'hide' || document.querySelector('.yds-bar')) return;
  const host = document.querySelector('ytd-watch-metadata, ytm-slim-video-metadata-section-renderer');
  if (!host) return;
  const el = document.createElement('div'); el.className = 'yds-bar';
  const s = document.createElement('span'); s.textContent = `${d.text}.`; el.append(s);
  const btn = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = e => { if (e.isTrusted) f(); }; el.append(b); };
  if (!d.ch && !d.handle) return void host.prepend(el);
  if (d.why !== 'mine') btn('Block channel', () => blockVideo({ id: current.id }));
  btn('Always show channel', async () => { await rule('allow', d); toast(`${d.name || 'Channel'} will always be shown`, 'Undo', () => rule('allow', d, true)); });
  host.prepend(el);
};

// ---------- start ----------
const applySettings = s => {
  S = { ...DEFAULTS, ...s };
  document.documentElement.dataset.ydsShorts = S.on ? S.shorts : 'show';
  markPage();
};
let queued = false;
const soon = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; scan(); page(); }, 60); } };

api.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.settings) applySettings(c.settings.newValue);
  if (c.settings || c.rules || c.lists) setTimeout(recheck, 50);
});
api.runtime.onMessage.addListener((m, _s, reply) => {
  if (m?.type !== 'status') return false;
  reply({ hidden: hiddenCount(), current: current?.d ? { id: current.id, ...current.d } : null, video: !!current });
  return false;
});
// If saved settings can't be read (a full disk, say), filter with the defaults rather than not at all.
api.storage.local.get('settings').catch(() => ({})).then(d => {
  applySettings(d.settings);
  new MutationObserver(rs => { note(rs); soon(); }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  document.addEventListener('yt-navigate-finish', soon);
  page();
  soon();
});
})();
