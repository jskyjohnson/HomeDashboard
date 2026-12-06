const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'board.js'), 'utf8');
function render(vault) {
  const elements = Object.fromEntries(['r-streaks', 'r-grades', 'r-sub'].map(id => [id, {}]));
  const context = vm.createContext({ document: { getElementById: id => elements[id] }, vault });
  vm.runInContext(source.slice(0, source.lastIndexOf("$('az-line').textContent = LINES")), context);
  vm.runInContext('renderReport({ vault })', context);
  return { streaks: elements['r-streaks'].innerHTML, slide: vm.runInContext('slideVault({ notes: vault })', context) };
}

for (const [label, vault] of [
  ['missing feed', undefined],
  ['empty feed', {}],
  ['host permission-denied fallback', { focus: [], days_since_note: null, recent: [] }],
  ['invalid metrics', { streak: -1, days_since_note: 'unknown' }],
]) {
  test(`${label} does not invent a zero streak or blame missing entries`, () => {
    const { streaks, slide } = render(vault);
    assert.match(streaks, /journal data unavailable/);
    assert.match(slide, /journal data unavailable/);
    assert.doesNotMatch(streaks + slide, /class="sk-num">0<|no journal entry on record|gap is the whole point|NaN|undefined/);
  });
}

test('a measured zero remains a real zero', () => {
  const { streaks, slide } = render({ streak: 0, days_since_note: 0 });
  assert.match(streaks, /class="sk-num">0</);
  assert.match(slide, /written today/);
  assert.doesNotMatch(streaks + slide, /unavailable/);
});

test('updated journal renders the live feed while the served page stays available', { skip: !process.env.LIVE_BOARD_URL }, async () => {
  const page = await fetch(process.env.LIVE_BOARD_URL);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="r-streaks"/);
  const response = await fetch(new URL('data/vault.json', process.env.LIVE_BOARD_URL));
  assert.equal(response.status, 200);
  const vault = await response.json();
  assert.ok(Number.isFinite(vault.streak));
  assert.ok(Number.isFinite(vault.days_since_note));
  const { streaks, slide } = render(vault);
  assert.match(streaks, new RegExp('class="sk-num">' + vault.streak + '<'));
  assert.doesNotMatch(streaks + slide, /unavailable|NaN|undefined/);
  console.log('live page HTTP 200; local journal renderer with live feed:', streaks.replace(/\s+/g, ' ').trim(), slide.replace(/\s+/g, ' ').trim());
});
