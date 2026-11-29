const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'board.js'), 'utf8');
function render(data) {
  const elements = Object.fromEntries(['r-streaks', 'r-grades', 'r-sub'].map(id => [id, {}]));
  const context = vm.createContext({ document: { getElementById: id => elements[id] }, data });
  vm.runInContext(source.slice(0, source.lastIndexOf("$('az-line').textContent = LINES")), context);
  vm.runInContext('renderReport(data)', context);
  return elements['r-grades'].innerHTML;
}
const healthy = () => ({ docker: { total: 20, running: 20, down: [] }, traffic: { e5: 0, sources: 12 } });

test('healthy server earns an A from real data, not an uptime claim', () => {
  const html = render(healthy());
  assert.match(html, /<b>A<\/b><span>health<\/span>/);
  assert.match(html, /nothing down, no 5xx today/);
  assert.doesNotMatch(html, /uptime/);
});
test('a stopped container removes the automatic A', () => {
  const data = healthy();
  data.docker.running = 19;
  data.docker.down = ['printer'];
  const html = render(data);
  assert.match(html, /<b>F<\/b><span>health<\/span>/);
  assert.match(html, /1 container down/);
  assert.doesNotMatch(html, /nothing down/);
});
test('5xx responses count against health', () => {
  const data = healthy();
  data.traffic.e5 = 3;
  const html = render(data);
  assert.match(html, /<b>F<\/b><span>health<\/span>/);
  assert.match(html, /3 5xx today/);
});
for (const [label, data] of [
  ['missing inputs', {}],
  ['missing traffic', { docker: healthy().docker }],
  ['empty docker result', { ...healthy(), docker: {} }],
  ['no containers discovered', { ...healthy(), docker: { total: 0, running: 0, down: [] } }],
  ['no logs discovered', { ...healthy(), traffic: { e5: 0, sources: 0 } }],
  ['inconsistent docker counts', { ...healthy(), docker: { total: 20, running: 19, down: [] } }],
]) {
  test(`${label} is unavailable, not a fake grade`, () => {
    const html = render(data);
    assert.match(html, /server health data unavailable/);
    assert.match(html, /<span>overall<\/span><b class="g-x">—<\/b>/);
    assert.doesNotMatch(html, /<b>[AF]<\/b>|NaN|undefined|null/);
  });
}
test('updated report renders live data while the served page stays available', { skip: !process.env.LIVE_BOARD_URL }, async () => {
  const page = await fetch(process.env.LIVE_BOARD_URL);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="r-grades"/);
  const response = await fetch(new URL('board.json', process.env.LIVE_BOARD_URL));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.docker.total > 0);
  assert.ok(data.traffic.sources > 0);
  const html = render({ docker: data.docker, traffic: data.traffic });
  assert.match(html, /<span>health<\/span>/);
  assert.doesNotMatch(html, /unavailable|NaN|undefined/);
  console.log('live page HTTP 200; updated local report renderer:', html.replace(/\s+/g, ' ').trim());
});
