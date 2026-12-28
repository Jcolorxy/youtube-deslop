if (typeof importScripts === 'function') importScripts('core.js');
const api = globalThis.browser ?? globalThis.chrome;
const store = api.storage.local;
const { DEFAULTS, DAY, parseList, decide, cacheFresh, normHandle } = YDS;

const BASE = 'https://raw.githubusercontent.com/Override92/AiSList/main/AiSList/';
const FILES = {
  ids: 'aislist_blocklist_channelids.txt', handles: 'aislist_blocklist.txt',
  wids: 'aislist_warnlist_channelids.txt', whandles: 'aislist_warnlist.txt',
};
const LOG_MAX = 300;

let ready, S, R, L, log;
const load = () => ready ??= (async () => {
  const d = await store.get(['settings', 'rules', 'lists', 'log']);
  S = { ...DEFAULTS, ...d.settings };
  R = { block: [], allow: [], ...d.rules };
  L = Object.fromEntries(Object.keys(FILES).map(k => [k, new Set((d.lists?.[k] || '').split('\n').filter(Boolean))]));
  log = d.log || [];
})().catch(e => { ready = null; throw e; }); // try again next time; never carry on with empty rules, saving would wipe yours

api.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.settings) S = { ...DEFAULTS, ...c.settings.newValue };
  if (c.rules) R = { block: [], allow: [], ...c.rules.newValue };
});

// ---------- community list ----------
let updating;
const updateLists = () => updating ??= (async () => {
  await load();
  try {
    const out = {};
    await Promise.all(Object.entries(FILES).map(async ([k, f]) => {
      const r = await fetch(BASE + f, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`AiSList returned ${r.status}`);
      const p = parseList(await r.text());
      out[k] = [...new Set(k.endsWith('ids') ? p.ids : p.handles)];
      // A truncated or emptied file must not wipe a good list.
      if (!out[k].length || out[k].length < L[k].size / 2) throw new Error(`${f} looks truncated (${out[k].length} entries)`);
    }));
    await store.set({
      lists: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')])),
      listInfo: { at: Date.now(), block: out.handles.length, warn: out.whandles.length, error: '' },
    });
    for (const k in out) L[k] = new Set(out[k]);
  } catch (e) {
    const { listInfo } = await store.get('listInfo');
    await store.set({ listInfo: { at: 0, block: 0, warn: 0, ...listInfo, error: String(e.message || e) } });
  }
})().finally(() => { updating = null; });

const refreshIfOld = async () => {
  const { listInfo } = await store.get('listInfo');
  if (!listInfo || Date.now() - listInfo.at > DAY) await updateLists();
};

const pruneCache = async () => {
  const all = await store.get(null);
  const dead = Object.keys(all).filter(k => k.startsWith('v:') && !cacheFresh(all[k]));
  if (dead.length) await store.remove(dead);
};

api.runtime.onInstalled.addListener(refreshIfOld);
api.runtime.onStartup.addListener(refreshIfOld);
api.alarms.create('daily', { periodInMinutes: 720 });
api.alarms.onAlarm.addListener(async () => { await refreshIfOld(); await pruneCache(); });

// ---------- log of hidden videos ----------
let logTimer;
const addLog = (v, d) => {
  if (log.some(e => e.id === v.id && e.why === d.why)) return;
  log = [{ id: v.id, title: v.title || '', name: v.name || '', ch: v.ch || '', handle: v.handle || '', why: d.why, text: d.text, at: Date.now() }, ...log].slice(0, LOG_MAX);
  clearTimeout(logTimer);
  logTimer = setTimeout(() => store.set({ log }), 400);
};

// ---------- messages ----------
const merge = (v, e) => cacheFresh(e) ? { ...v, ch: e.c, handle: e.h || v.handle, name: e.n || v.name, ai: !!e.a } : v;
const verdict = (v, quiet) => {
  const d = decide(v, S, R, L);
  if (d.act === 'hide' && !quiet) addLog(v, d);
  return { ...d, ch: v.ch, handle: v.handle, name: v.name };
};

let ruleQueue = Promise.resolve();
const setRule = (list, c, remove) => ruleQueue = ruleQueue.catch(() => {}).then(async () => {
  const entry = { id: c.ch || '', handle: normHandle(c.handle), name: c.name || '', at: Date.now() };
  if (!entry.id && !entry.handle) throw new Error('unknown channel');
  const same = r => (r.id && r.id === entry.id) || (r.handle && r.handle === entry.handle);
  const next = { block: R.block.filter(r => !same(r)), allow: R.allow.filter(r => !same(r)) };
  if (!remove) next[list].unshift(entry);
  R = next;
  // An undone block should not linger under "Recently hidden".
  if (remove || list === 'allow') log = log.filter(e => !(e.why === 'mine' && same({ id: e.ch, handle: e.handle })));
  await store.set({ rules: next, log });
});

const handlers = {
  async check({ vids }) {
    const got = await store.get(vids.map(v => 'v:' + v.id));
    const { pausedUntil = 0 } = await store.get('pausedUntil');
    return { pausedUntil, out: vids.map(v => verdict(merge({ ...v, handle: normHandle(v.handle) }, got['v:' + v.id]), v.quiet)) };
  },
  async learn({ v, r }) {
    const e = { c: r.ch, h: r.handle, n: r.name, a: r.ai ? 1 : 0, t: Date.now() };
    await store.set({ ['v:' + v.id]: e, lookup: { ok: Date.now(), error: '' } });
    return verdict(merge(v, e), v.quiet);
  },
  async limited({ status }) {
    const d = await store.get(['pausedUntil', 'pauseStep']);
    if (d.pausedUntil > Date.now()) return { pausedUntil: d.pausedUntil };
    // 1, 2, 4 ... 30 minutes; the step resets after a quiet hour.
    const step = d.pausedUntil && Date.now() - d.pausedUntil < 36e5 ? Math.min((d.pauseStep || 0) + 1, 5) : 0;
    const pausedUntil = Date.now() + Math.min(2 ** step, 30) * 6e4;
    await store.set({ pausedUntil, pauseStep: step, lookup: { ok: 0, error: `YouTube returned ${status}` } });
    return { pausedUntil };
  },
  async rule({ list, channel, remove }) { await setRule(list, channel, remove); return { ok: true }; },
  async updateLists() { await updateLists(); return (await store.get('listInfo')).listInfo; },
  async clearVideos() {
    clearTimeout(logTimer);
    log = [];
    const keys = Object.keys(await store.get(null)).filter(k => k.startsWith('v:'));
    await store.remove([...keys, 'log']);
    return { ok: true, n: keys.length };
  },
  async clearLog() { clearTimeout(logTimer); log = []; await store.set({ log }); return { ok: true }; },
  async badge({ n }, sender) {
    try {
      await api.action.setBadgeBackgroundColor({ color: '#555' });
      await api.action.setBadgeText({ tabId: sender.tab.id, text: n ? String(n) : '' });
    } catch {} // Firefox for Android has no badge
    return {};
  },
};
api.runtime.onMessage.addListener((m, sender, reply) => {
  if (!handlers[m?.type]) return false;
  load().then(() => handlers[m.type](m, sender)).then(reply, e => reply({ error: String(e.message || e) }));
  return true;
});
