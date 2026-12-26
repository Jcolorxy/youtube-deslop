// Shared by the popup and the settings page.
const api = globalThis.browser ?? globalThis.chrome;
const $ = s => document.querySelector(s);
const send = m => api.runtime.sendMessage(m);
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const getSettings = async () => ({ ...YDS.DEFAULTS, ...(await api.storage.local.get('settings')).settings });
const saveSettings = async patch => api.storage.local.set({ settings: { ...(await getSettings()), ...patch } });
const channelName = c => c.name || c.handle || c.ch || c.id || 'Unknown channel';

const bindSettings = async () => {
  const s = await getSettings();
  for (const el of document.querySelectorAll('[data-set]')) {
    const k = el.dataset.set, box = el.type === 'checkbox';
    box ? el.checked = s[k] : el.value = s[k];
    el.onchange = () => saveSettings({ [k]: box ? el.checked : el.value });
  }
};
const showHealth = async el => {
  const { listInfo: l, lookup, pausedUntil } = await api.storage.local.get(['listInfo', 'lookup', 'pausedUntil']);
  el.replaceChildren();
  el.append(make('p', { className: 'dim', textContent: l?.at ? `AiSList: ${l.block.toLocaleString()} channels, updated ${new Date(l.at).toLocaleDateString()}` : 'AiSList: not downloaded yet' }));
  if (l?.error) el.append(make('p', { className: 'err', textContent: `Last list update failed: ${l.error}` }));
  if (pausedUntil > Date.now()) el.append(make('p', { className: 'err', textContent: `Label checks paused until ${new Date(pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. ${lookup?.error || ''}` }));
};
const showLog = async (ul, max) => {
  const { log = [], rules } = await api.storage.local.get(['log', 'rules']);
  ul.replaceChildren(...log.slice(0, max).map(v => {
    const allowed = YDS.ruleHit(rules?.allow, v);
    const b = make('button', { textContent: allowed ? 'Allowed' : 'Allow', disabled: !!allowed, title: `Always show ${channelName(v)}` });
    b.onclick = async () => { const r = await send({ type: 'rule', list: 'allow', channel: v }); if (r?.ok) { b.textContent = 'Allowed'; b.disabled = true; } };
    return make('li', {}, make('div', {},
      make('a', { href: `https://www.youtube.com/watch?v=${v.id}`, target: '_blank', textContent: v.title || v.id, title: v.title }),
      make('span', { className: 'dim', textContent: `${channelName(v)} · ${v.text}`, title: v.text })),
      ...(v.ch || v.handle ? [b] : []));
  }));
  if (!log.length) ul.append(make('li', { className: 'dim', textContent: 'Nothing hidden yet.' }));
};
