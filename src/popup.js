(async () => {
  await bindSettings(); showHealth($('#health')); showLog($('#log'), 30);
  $('#more').onclick = () => { api.runtime.openOptionsPage(); window.close(); };
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const st = tab && await api.tabs.sendMessage(tab.id, { type: 'status' }).catch(() => null);
  if (!st) { $('#here').textContent = 'Open YouTube to use this. If it is already open, reload the page.'; return; }
  $('#here').textContent = `${st.hidden} hidden on this page`;
  if (!st.current) return;
  const c = st.current;
  $('#now').hidden = false;
  $('#nowText').textContent = c.act === 'hide' ? `This video: ${c.text}.` : `This video is from ${channelName(c)}.`;
  const add = (label, list) => {
    const b = make('button', { textContent: label });
    b.onclick = async () => { const r = await send({ type: 'rule', list, channel: c }); $('#nowText').textContent = r?.ok ? (list === 'block' ? 'Channel blocked.' : 'Channel will always be shown.') : "That didn't save."; $('#nowBtns').replaceChildren(); };
    $('#nowBtns').append(b);
  };
  if (!c.ch && !c.handle) return;
  if (c.why !== 'mine') add('Block channel', 'block');
  if (c.why !== 'allowed') add('Always show channel', 'allow');
})();
