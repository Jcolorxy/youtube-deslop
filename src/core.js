// Pure logic shared by the background, the content script, the pages and the tests.
globalThis.YDS = (() => {
  const DEFAULTS = {
    on: true,
    shorts: 'remove',      // remove | filter | show
    labels: true,          // YouTube's own "Made with AI" label
    lists: true,           // AiSList blocklist (high confidence)
    warn: false,           // AiSList warnlist (medium confidence)
    keywords: ['#aivideo', '#aigenerated', '#aianimation', '#aishorts', '#madewithai'],
  };
  const DAY = 864e5;

  const normHandle = h => {
    if (!h) return '';
    let s = String(h).trim();
    try { s = decodeURIComponent(s); } catch {}
    s = s.replace(/^.*\/(?=@)/, '').replace(/[/?#].*$/, '').toLowerCase();
    return s.startsWith('@') && s.length > 1 ? s : '';
  };
  const isChannelId = s => /^UC[\w-]{22}$/.test(s || '');

  // Only pages where YouTube picks the videos are filtered. Subscriptions, channel pages,
  // playlists and history show what you chose, so nothing is hidden there, Shorts included.
  const pageFiltered = path => !/^\/(@|(channel|c|user)\/|playlist|feed\/(subscriptions|channels|history|library|you|playlists)\b)/.test(path);

  // AiSList text format: one entry per line, "!" starts a comment.
  const parseList = text => {
    const ids = [], handles = [];
    for (const raw of text.split('\n')) {
      const l = raw.trim();
      if (!l || l[0] === '!') continue;
      if (isChannelId(l)) ids.push(l);
      else { const h = normHandle(l); if (h) handles.push(h); }
    }
    return { ids, handles };
  };

  const videoIdFrom = href => {
    const m = /(?:\/watch\?(?:[^#]*&)?v=|\/shorts\/)([\w-]{11})(?![\w-])/.exec(href || '');
    return m ? m[1] : '';
  };

  // "How this was made" also carries "Auto-dubbed" and "Captured with a camera",
  // which are normal videos. Only the AI wording counts. Requests use hl=en.
  const isAiLabel = (header, body) => {
    const h = (header || '').toLowerCase(), b = (body || '').toLowerCase();
    if (/dubbed|camera/.test(h)) return false;
    if (/\b(made|generated|created|altered) (with|by|using) ai\b|altered or synthetic|ai[- ]generated/.test(h)) return true;
    return /(sounds?|visuals?|content)[^.]*(altered|synthetic|generated)/.test(b);
  };

  const walk = function* (o, key) {
    if (!o || typeof o !== 'object') return;
    if (!Array.isArray(o) && key in o) yield o[key];
    for (const v of Object.values(o)) yield* walk(v, key);
  };

  // Response of youtubei/v1/next. Returns null when it says nothing usable.
  const parseLookup = json => {
    let ai = false;
    for (const vm of walk(json, 'howThisWasMadeSectionViewModel'))
      ai = ai || isAiLabel(vm.bodyHeader?.content, vm.bodyText?.content);
    const owner = walk(json, 'videoOwnerRenderer').next().value;
    // Collaborations have no single owner link, only a dialog listing the channels; the first is the uploader.
    const be = walk(owner, 'browseEndpoint').next().value;
    const ch = isChannelId(be?.browseId) ? be.browseId : '';
    if (!ch && !ai) return null;
    const first = walk(owner, 'listItemViewModel').next().value;
    return { ch, handle: normHandle(be?.canonicalBaseUrl), name: first?.title?.content || owner?.title?.runs?.[0]?.text || '', ai };
  };

  const ruleHit = (rules, v) =>
    (rules || []).find(r => (r.id && r.id === v.ch) || (r.handle && r.handle === v.handle));

  const keywordHit = (keywords, title) => {
    const t = ` ${(title || '').toLowerCase()} `;
    return (keywords || []).find(k => {
      const w = k.trim().toLowerCase();
      if (!w) return false;
      const e = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?<![\\p{L}\\p{N}_])${e}(?![\\p{L}\\p{N}_])`, 'u').test(t);
    });
  };

  // v: {id, ch, handle, title, ai}. ai is undefined until the video was looked up.
  // Returns {act: 'show' | 'hide' | 'ask', why, text}. "ask" = look the video up first.
  const decide = (v, s, rules, lists) => {
    if (!s.on) return { act: 'show', why: 'off' };
    if (ruleHit(rules.allow, v)) return { act: 'show', why: 'allowed' };
    if (ruleHit(rules.block, v)) return { act: 'hide', why: 'mine', text: 'You blocked this channel' };
    if (s.lists && (lists.ids.has(v.ch) || lists.handles.has(v.handle)))
      return { act: 'hide', why: 'list', text: 'Channel is on the AiSList blocklist' };
    if (s.warn && (lists.wids.has(v.ch) || lists.whandles.has(v.handle)))
      return { act: 'hide', why: 'warn', text: 'Channel is on the AiSList warnlist' };
    const looked = v.ai !== undefined;
    // An allowed channel must win over a keyword, so find the channel first.
    const known = v.ch || v.handle;
    const k = keywordHit(s.keywords, v.title);
    if (k && (known || !rules.allow?.length)) return { act: 'hide', why: 'keyword', text: `Title contains "${k}"` };
    if (s.labels && v.ai) return { act: 'hide', why: 'label', text: 'YouTube labels it "Made with AI"' };
    const needChannel = !known && (s.lists || s.warn || rules.block?.length || k);
    if (!looked && (s.labels || needChannel)) return { act: 'ask' };
    return { act: 'show', why: 'ok' };
  };

  // Labels can be added later, so "not AI" goes stale quickly and "AI" slowly.
  const cacheFresh = (e, now = Date.now()) => !!e && now - e.t < (e.a ? 180 : 3) * DAY;

  return { DEFAULTS, DAY, pageFiltered, normHandle, isChannelId, parseList, videoIdFrom, isAiLabel, parseLookup, ruleHit, keywordHit, decide, cacheFresh };
})();
