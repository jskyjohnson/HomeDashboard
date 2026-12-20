const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function renderer(now = '2026-12-20T11:00:00-08:00') {
  const elements = new Map();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new Date(now).getTime(); }
  }
  const context = vm.createContext({ Date: Clock, document: { getElementById(id) {
    if (!elements.has(id)) elements.set(id, {});
    return elements.get(id);
  } } });
  const source = fs.readFileSync(path.join(__dirname, '..', 'board.js'), 'utf8');
  vm.runInContext(source.slice(0, source.lastIndexOf("$('az-line').textContent = LINES")), context);
  return {
    render(cal) {
      context.cal = cal;
      vm.runInContext('renderCalendar(cal)', context);
      return {
        next: elements.get('up-next').innerHTML,
        week: vm.runInContext('slideWeek({calendar: cal})', context),
      };
    },
  };
}

const event = (summary, start, all_day = false) => ({ summary, start, all_day });

test('both agendas remove started events before taking four upcoming entries', () => {
  const events = [event('old coffee', '2026-12-20T09:30-08:00')];
  for (let hour = 17; hour <= 21; hour++) events.push(event('event ' + hour, `2026-12-20T${hour}:00-08:00`));
  const result = renderer().render({events: events.reverse()});
  for (const html of Object.values(result)) {
    assert.doesNotMatch(html, /old coffee|event 21/);
    assert.ok(html.indexOf('event 17') < html.indexOf('event 18'));
    assert.match(html, /event 20/);
  }
});

test('all-day events stay through the Pacific date, including date-only starts', () => {
  const result = renderer().render({events: [
    event('yesterday', '2026-12-19', true),
    event('date only today', '2026-12-20', true),
    event('midnight today', '2026-12-20T00:00-08:00', true),
  ]});
  for (const html of Object.values(result)) {
    assert.doesNotMatch(html, /yesterday/);
    assert.match(html, /date only today/);
    assert.match(html, /midnight today/);
  }
});

test('Pacific evening keeps an upcoming event even when UTC is tomorrow', () => {
  const result = renderer('2026-12-20T23:00-08:00').render({events: [
    event('evening', '2026-12-20T23:30-08:00'),
    event('over', '2026-12-20T22:30-08:00'),
  ]});
  assert.match(result.next, /evening/);
  assert.doesNotMatch(result.next, /over/);
});

test('missing and malformed calendar data are not presented as an empty calendar', () => {
  for (const cal of [null, {}, {events: null}, {events: {}}]) {
    for (const html of Object.values(renderer().render(cal))) {
      assert.match(html, /calendar data unavailable/);
      assert.doesNotMatch(html, /no upcoming events/);
    }
  }
});

test('empty calendar and exhausted events have a readable fallback', () => {
  for (const events of [[], [null, event('bad', 'invalid'), event('old', '2026-12-19T09:00-08:00')]]) {
    for (const html of Object.values(renderer().render({events}))) {
      assert.match(html, /no upcoming events on the calendar/);
      assert.doesNotMatch(html, /Invalid Date|NaN|undefined/);
    }
  }
});

test('real live page and feed render sane upcoming content with updated code', {skip: !process.env.LIVE_BOARD_URL}, async () => {
  const url = process.env.LIVE_BOARD_URL;
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /id="up-next"/);
  const dataResponse = await fetch(new URL('data/calendar.json', url));
  assert.equal(dataResponse.status, 200);
  const cal = await dataResponse.json();
  const now = new Date();
  const result = renderer(now.toISOString()).render(cal);
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(now);
  const future = cal.events.filter(e => e.all_day ? e.start.slice(0, 10) >= today : new Date(e.start) >= now)
    .sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, 4);
  for (const html of Object.values(result)) {
    for (const e of future) assert.ok(html.includes(e.summary));
    assert.doesNotMatch(html, /Invalid Date|NaN|undefined/);
  }
  console.log('Live page HTTP 200; updated next-up renderer:', result.next);
});
