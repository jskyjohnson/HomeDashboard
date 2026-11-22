const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'board.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(source.slice(0, source.lastIndexOf("$('az-line').textContent = LINES")), context);
function render(printer) {
  context.data = { printer };
  return vm.runInContext('slidePrinter(data)', context);
}

for (const state of ['complete', 'cancelled', 'error', 'standby']) {
  test(`${state} with a retained filename is not an active print`, () => {
    const html = render({ state, file: 'previous.gcode', progress: 42, hotend: 23, bed: 22 });
    assert.match(html, new RegExp(state));
    assert.match(html, /previous.gcode/);
    assert.doesNotMatch(html, /% done/);
  });
}
for (const state of ['printing', 'paused']) {
  test(`${state} reports real zero progress and temperature`, () => {
    const html = render({ state, file: 'current.gcode', progress: 0, hotend: 0, bed: 0 });
    assert.match(html, new RegExp(state));
    assert.match(html, /0% done/);
    assert.match(html, /nozzle 0&deg;/);
  });
}
test('missing readings are sentences, not fake zeros', () => {
  const html = render({ state: 'printing', progress: null, hotend: null });
  assert.match(html, /progress unavailable/);
  assert.match(html, /nozzle temperature unavailable/);
  assert.match(html, /bed temperature unavailable/);
  assert.doesNotMatch(html, /NaN|undefined|0%|0&deg;/);
});
test('missing state and offline printer are readable', () => {
  assert.match(render({}), /state unavailable/);
  assert.match(render(null), /moonraker is not answering/);
});
test('updated printer slide renders the real live feed', { skip: !process.env.LIVE_BOARD_URL }, async () => {
  const page = await fetch(process.env.LIVE_BOARD_URL);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="slide"/);
  const response = await fetch(new URL('board.json', process.env.LIVE_BOARD_URL));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.printer, 'live printer feed must be available for this check');
  const html = render(data.printer);
  assert.ok(html.includes(data.printer.state));
  assert.doesNotMatch(html, /NaN|undefined/);
  console.log('live page HTTP 200; updated local printer renderer:', html.replace(/\s+/g, ' ').trim());
});
