const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

async function renderWeather(board, forecast) {
  const elements = new Map();
  const source = fs.readFileSync(path.join(__dirname, '..', 'board.js'), 'utf8');
  const context = vm.createContext({
    document: { getElementById(id) {
      if (!elements.has(id)) elements.set(id, { style: {}, dataset: {} });
      return elements.get(id);
    } },
    fetch: async () => ({ json: async () => structuredClone(board) }),
    forecast, console,
  });
  vm.runInContext(source.slice(0, source.lastIndexOf("$('az-line').textContent = LINES")), context);
  vm.runInContext(`
    tokens_ = async () => null;
    forecast_ = async () => forecast;
    calendar_ = brief_ = async () => null;
    hydrateSide = renderCalendar = renderBrief = renderForecast = () => {};
  `, context);
  await vm.runInContext('pull()', context);
  return { html: elements.get('wx').innerHTML, verdict: elements.get('verdict').textContent };
}

const fixture = { generated: '2026-12-14T05:07:01', weather: { temp: 45, wind: 4, code: 3, pop: 83 } };
test('current hourly rain replaces the daily maximum', async () => {
  const result = await renderWeather(fixture, { now: { pop: 19 } });
  assert.match(result.html, /rain now 19%/);
  assert.doesNotMatch(result.html, /83%/);
  assert.match(result.verdict, /^riding weather/);
});
test('a measured zero remains zero', async () => {
  assert.match((await renderWeather(fixture, { now: { pop: 0 } })).html, /rain now 0%/);
});
for (const forecast of [null, {}, { now: {} }]) {
  test('missing forecast does not invent dry weather: ' + JSON.stringify(forecast), async () => {
    const result = await renderWeather(fixture, forecast);
    assert.match(result.html, /current rain chance unavailable/);
    assert.match(result.verdict, /riding conditions unavailable/);
    assert.doesNotMatch(result.html, /rain now 0%|83%/);
  });
}
test('real live weather and page', { skip: !process.env.LIVE_BOARD_URL }, async () => {
  const base = process.env.LIVE_BOARD_URL;
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="wx"/);
  const [board, forecast] = await Promise.all(['board.json', 'data/forecast.json'].map(async p => {
    const response = await fetch(new URL(p, base));
    assert.equal(response.status, 200);
    return response.json();
  }));
  const result = await renderWeather(board, forecast);
  assert.match(result.html, new RegExp('rain now ' + forecast.now.pop + '%'));
  assert.doesNotMatch(result.html, /NaN|undefined/);
  console.log('live HTTP 200; changed renderer:', result.html, result.verdict);
});
