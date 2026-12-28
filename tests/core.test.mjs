import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/core.js';
const Y = globalThis.YDS;
const UC = 'UCF1ISwPjmw1rPjECn1pfUKg', UC2 = 'UCsr6aFsPes-NWsFcsl2rAAQ';
const lists = { ids: new Set([UC]), handles: new Set(['@slop']), wids: new Set(), whandles: new Set(['@maybe']) };
const S = Y.DEFAULTS, none = { block: [], allow: [] };
const act = (v, s = {}, r = none) => { const d = Y.decide({ id: 'x', title: '', ...v }, { ...S, ...s }, r, lists); return d.act + (d.why ? ':' + d.why : ''); };

test('label wording seen on YouTube', () => {
  assert.equal(Y.isAiLabel('Made with AI', 'Sounds or visuals were altered or fully generated. Learn more'), true);
  assert.equal(Y.isAiLabel('Auto-dubbed', 'Audio tracks for some languages were automatically generated. Learn more'), false);
  assert.equal(Y.isAiLabel('', 'Audio tracks for some languages were automatically generated.'), false);
  assert.equal(Y.isAiLabel('Captured with a camera', 'This content was captured. No visuals were altered'), false);
  assert.equal(Y.isAiLabel('Altered or synthetic content', 'Sound or visuals were significantly edited or digitally generated.'), true);
  assert.equal(Y.isAiLabel(undefined, undefined), false);
});
test('list parsing', () => {
  const p = Y.parseList(`! c\n@Slop\n@%C3%89cho\n${UC}\n\nrubbish`);
  assert.deepEqual(p, { ids: [UC], handles: ['@slop', '@écho'] });
});
test('handles and video ids', () => {
  assert.equal(Y.normHandle('/@Foo/videos?x=1'), '@foo');
  assert.equal(Y.normHandle('https://www.youtube.com/@Foo'), '@foo');
  assert.equal(Y.normHandle('/channel/UC'), '');
  assert.equal(Y.videoIdFrom('/watch?v=dQw4w9WgXcQ&t=1s'), 'dQw4w9WgXcQ');
  assert.equal(Y.videoIdFrom('/watch?list=a&v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(Y.videoIdFrom('/shorts/XM9YZuw6OBs?x'), 'XM9YZuw6OBs');
  assert.equal(Y.videoIdFrom('/@foo'), '');
});
test('lookup parsing', () => {
  const j = (h) => ({ contents: { a: [{ videoOwnerRenderer: { title: { runs: [{ text: 'N' }] }, navigationEndpoint: { browseEndpoint: { browseId: UC2, canonicalBaseUrl: '/@Nn' } } } }] },
    engagementPanels: [{ items: [{}, ...(h ? [{ howThisWasMadeSectionViewModel: { bodyHeader: { content: h }, bodyText: { content: '' } } }] : [])] }] });
  assert.deepEqual(Y.parseLookup(j('Made with AI')), { ch: UC2, handle: '@nn', name: 'N', ai: true });
  assert.equal(Y.parseLookup(j('Auto-dubbed')).ai, false);
  assert.equal(Y.parseLookup(j()).ai, false);
  assert.equal(Y.parseLookup({}), null);
});
test('collaboration videos list channels in a dialog', () => {
  const item = (name, id) => ({ listItemViewModel: { title: { content: name, commandRuns: [{ onTap: { innertubeCommand: { browseEndpoint: { browseId: id, canonicalBaseUrl: '/channel/' + id } } } }] } } });
  const label = { howThisWasMadeSectionViewModel: { bodyHeader: { content: 'Made with AI' } } };
  const owner = { navigationEndpoint: { showDialogCommand: { listItems: [item('First', UC2), item('Second', UC)] } } };
  assert.deepEqual(Y.parseLookup({ videoOwnerRenderer: owner, x: [label] }), { ch: UC2, handle: '', name: 'First', ai: true });
  assert.deepEqual(Y.parseLookup({ x: [label] }), { ch: '', handle: '', name: '', ai: true });
});
test('decisions', () => {
  assert.equal(act({ handle: '@slop' }), 'hide:list');
  assert.equal(act({ ch: UC }), 'hide:list');
  assert.equal(act({ ch: UC }, { lists: false, labels: false }), 'show:ok');
  assert.equal(act({ handle: '@maybe', ai: false }), 'show:ok');
  assert.equal(act({ handle: '@maybe' }, { warn: true }), 'hide:warn');
  assert.equal(act({}), 'ask');
  assert.equal(act({ handle: '@fine' }), 'ask');
  assert.equal(act({ handle: '@fine' }, { labels: false }), 'show:ok');
  assert.equal(act({}, { labels: false }), 'ask');
  assert.equal(act({ ch: UC2, ai: true }), 'hide:label');
  assert.equal(act({ ch: UC2, ai: false }), 'show:ok');
  assert.equal(act({ handle: '@slop' }, { on: false }), 'show:off');
});
test('your rules win', () => {
  assert.equal(act({ handle: '@slop' }, {}, { block: [], allow: [{ id: '', handle: '@slop' }] }), 'show:allowed');
  assert.equal(act({ ch: UC2, ai: true }, {}, { block: [], allow: [{ id: UC2, handle: '' }] }), 'show:allowed');
  assert.equal(act({ handle: '@fine' }, {}, { block: [{ id: '', handle: '@fine' }], allow: [] }), 'hide:mine');
  // blank fields never match blank fields
  assert.equal(act({ ch: '', handle: '', ai: false }, {}, { block: [{ id: '', handle: '@x' }], allow: [{ id: UC2, handle: '' }] }), 'show:ok');
});
test('keywords match whole words, and wait for the channel if you have allowed any', () => {
  assert.equal(act({ title: 'Cute cat #AIvideo', handle: '@fine' }), 'hide:keyword');
  assert.equal(act({ title: 'x #aivideos', handle: '@fine', ai: false }), 'show:ok');
  assert.equal(act({ title: 'x #aivideo' }, {}, { block: [], allow: [{ id: UC2, handle: '' }] }), 'ask');
  assert.equal(Y.keywordHit(['c++ (ai)'], 'about C++ (AI) now'), 'c++ (ai)');
  assert.equal(Y.keywordHit(['', ' '], 'x'), undefined);
});
test('cache expiry', () => {
  const now = 1e12;
  assert.equal(Y.cacheFresh({ a: 0, t: now - 4 * Y.DAY }, now), false);
  assert.equal(Y.cacheFresh({ a: 1, t: now - 4 * Y.DAY }, now), true);
  assert.equal(Y.cacheFresh(undefined, now), false);
});
test('only pages where YouTube picks the videos are filtered', () => {
  for (const p of ['/', '/results', '/watch', '/feed/trending', '/feed/explore', '/hashtag/cats', '/shorts/XM9YZuw6OBs', '/gaming'])
    assert.equal(Y.pageFiltered(p), true, p);
  for (const p of ['/feed/subscriptions', '/feed/subscriptions/shorts', '/feed/channels', '/feed/history', '/feed/library', '/feed/you',
    '/feed/playlists', '/playlist', '/@foo', '/@foo/shorts', '/channel/UC1', '/c/foo', '/user/foo'])
    assert.equal(Y.pageFiltered(p), false, p);
});
