(async () => {
  const drawRules = async () => {
    const { rules = {} } = await api.storage.local.get('rules');
    for (const list of ['block', 'allow']) {
      const rows = (rules[list] || []).map(c => {
        const b = make('button', { textContent: 'Remove' });
        b.onclick = () => send({ type: 'rule', list, channel: { ch: c.id, handle: c.handle }, remove: true });
        return make('li', {}, make('div', {}, make('a', { href: `https://www.youtube.com/${c.handle || 'channel/' + c.id}`, target: '_blank', textContent: channelName(c) })), b);
      });
      $('#' + list).replaceChildren(...(rows.length ? rows : [make('li', { className: 'dim', textContent: 'None yet.' })]));
    }
  };
  await bindSettings(); drawRules(); showHealth($('#health')); showLog($('#log'), 300);
  api.storage.onChanged.addListener(c => {
    if (c.rules) drawRules();
    if (c.log || c.rules) showLog($('#log'), 300);
    if (c.listInfo || c.lookup) showHealth($('#health'));
  });
  $('#keywords').value = (await getSettings()).keywords.join('\n');
  $('#saveWords').onclick = async () => { await saveSettings({ keywords: $('#keywords').value.split('\n').map(s => s.trim()).filter(Boolean) }); $('#savedWords').textContent = 'Saved'; };
  $('#keywords').oninput = () => { $('#savedWords').textContent = ''; };
  $('#update').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Updating…'; await send({ type: 'updateLists' }); e.target.disabled = false; e.target.textContent = 'Update list now'; };
  $('#clearVideos').onclick = async () => {
    const r = await send({ type: 'clearVideos' });
    $('#clearedVideos').textContent = r?.ok ? `Cleared ${r.n.toLocaleString()} saved videos` : "That didn't work. Try again.";
  };
  $('#clear').onclick = () => send({ type: 'clearLog' });
  for (const f of document.querySelectorAll('[data-add]')) f.onsubmit = async e => {
    e.preventDefault();
    const i = f.querySelector('input'), t = i.value.trim();
    const id = /UC[\w-]{22}/.exec(t)?.[0], handle = id ? '' : YDS.normHandle(t.startsWith('@') || t.includes('/') ? t : '@' + t);
    i.setCustomValidity(id || handle ? '' : 'Enter a channel like @name');
    if (!i.reportValidity()) return void (i.oninput = () => i.setCustomValidity(''));
    await send({ type: 'rule', list: f.dataset.add, channel: { ch: id, handle } }); i.value = '';
  };
  $('#export').onclick = async () => {
    const { rules = { block: [], allow: [] } } = await api.storage.local.get('rules');
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'youtube-deslop', settings: await getSettings(), rules }, null, 2)], { type: 'application/json' }));
    make('a', { href: url, download: 'youtube-deslop-rules.json' }).click(); setTimeout(() => URL.revokeObjectURL(url), 1e4);
  };
  $('#importBtn').onclick = () => $('#import').click();
  $('#import').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (d.app !== 'youtube-deslop') throw 0;
      let n = 0;
      for (const list of ['block', 'allow']) for (const c of [...(d.rules?.[list] || [])].reverse())
        if ((await send({ type: 'rule', list, channel: { ch: YDS.isChannelId(c.id) ? c.id : '', handle: c.handle, name: String(c.name || '') } }))?.ok) n++;
      const words = (d.settings?.keywords || []).filter(k => typeof k === 'string');
      const keywords = [...new Set([...(await getSettings()).keywords, ...words])];
      await saveSettings({ keywords }); $('#keywords').value = keywords.join('\n');
      $('#ioText').textContent = `Imported ${n} channels.`;
    } catch { $('#ioText').textContent = "That file isn't a YouTube Deslop export."; }
    e.target.value = '';
  };
})();
