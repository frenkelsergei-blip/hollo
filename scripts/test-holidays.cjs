// Holidays worked out on the computer (electron/engine/holidays.ts) against published dates.
// Jewish dates: generated once from Hebcal (hebcal.com, CC BY 4.0) into fixtures-jewish-holidays.json.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const H = require(path.join(__dirname, '..', 'dist-electron', 'engine', 'holidays.js'));
const jewishRef = require('./fixtures-jewish-holidays.json');

const ALL = (over = {}) => ({ traditions: { jewish: { on: true, level: 'all' }, christian: { on: true, variant: 'both', level: 'all' }, muslim: { on: true, level: 'all' }, lunar: { on: true, level: 'all' }, hindu: { on: true, level: 'all' }, sikh: { on: true, level: 'all' }, buddhist: { on: true, level: 'all' }, persian: { on: true, level: 'all' }, everyday: { on: true, level: 'all' }, cultural: { on: true, level: 'all' }, ...over }, country: 'US' });
const dateOf = (y, id, prefs = ALL()) => H.holidaysOfYear(y, prefs).filter((h) => h.id === id).map((h) => h.date);
const one = (y, id, prefs) => dateOf(y, id, prefs)[0];

for (const [where, variant] of [['il', 'israel'], ['diaspora', 'diaspora']]) {
  test(`Jewish holidays ${where} 2024–2035 match Hebcal`, () => {
    const prefs = ALL({ jewish: { on: true, variant, level: 'all' } });
    for (const [ref, dates] of Object.entries(jewishRef[where])) {
      const id = ref === 'hanukkah-eve' ? 'hanukkah' : where === 'il' && ref === 'shemini-atzeret' ? 'simchat-torah' : ref;
      const byYear = new Map();
      for (const d of dates) byYear.set(d.slice(0, 4), d); // the observed one is listed last
      for (const [y, want] of byYear) {
        const got = dateOf(Number(y), id, prefs).map((d) => (ref === 'hanukkah-eve' ? H.addDays(d, -1) : d));
        assert.ok(got.includes(want), `${id} ${y} (${where}): want ${want}, got ${got.join(', ') || 'none'}`);
      }
    }
  });
}

test('Passover lasts 7 days in Israel and 8 outside; Shavuot 1 and 2', () => {
  const il = H.holidaysOfYear(2027, ALL({ jewish: { on: true, variant: 'israel' } }));
  const ds = H.holidaysOfYear(2027, ALL({ jewish: { on: true, variant: 'diaspora' } }));
  assert.equal(il.find((h) => h.id === 'passover').days, 7);
  assert.equal(ds.find((h) => h.id === 'passover').days, 8);
  assert.equal(il.find((h) => h.id === 'shavuot').days, 1);
  assert.equal(ds.find((h) => h.id === 'shavuot').days, 2);
  assert.equal(il.find((h) => h.id === 'hanukkah').days, 8);
});

test('Western and Orthodox Easter 2024–2035', () => {
  const west = ['03-31', '04-20', '04-05', '03-28', '04-16', '04-01', '04-21', '04-13', '03-28', '04-17', '04-09', '03-25'];
  const east = ['05-05', '04-20', '04-12', '05-02', '04-16', '04-08', '04-28', '04-13', '05-02', '04-24', '04-09', '04-29'];
  west.forEach((md, i) => assert.equal(H.easter(2024 + i), `${2024 + i}-${md}`));
  east.forEach((md, i) => assert.equal(H.orthodoxEaster(2024 + i), `${2024 + i}-${md}`));
});

test('Lunar New Year 2024–2035 (ICU’s Chinese calendar is wrong for 2027)', () => {
  const want = ['02-10', '01-29', '02-17', '02-06', '01-26', '02-13', '02-03', '01-23', '02-11', '01-31', '02-19', '02-08'];
  want.forEach((md, i) => assert.equal(one(2024 + i, 'lunar-new-year'), `${2024 + i}-${md}`));
});

test('Mid-Autumn Festival 2024–2030', () => {
  const want = ['09-17', '10-06', '09-25', '09-15', '10-03', '09-22', '09-12'];
  want.forEach((md, i) => assert.equal(one(2024 + i, 'mid-autumn'), `${2024 + i}-${md}`));
});

test('Muslim days (Umm al-Qura), marked expected, with a day shift', () => {
  assert.equal(one(2024, 'eid-al-fitr'), '2024-04-10');
  assert.equal(one(2025, 'eid-al-fitr'), '2025-03-30');
  assert.equal(one(2026, 'eid-al-fitr'), '2026-03-20');
  assert.equal(one(2024, 'eid-al-adha'), '2024-06-16');
  assert.equal(one(2025, 'eid-al-adha'), '2025-06-06');
  assert.equal(one(2027, 'ramadan'), '2027-02-08');
  const h = H.holidaysOfYear(2026, ALL()).find((x) => x.id === 'eid-al-fitr');
  assert.equal(h.expected, true);
  assert.equal(one(2026, 'eid-al-fitr', ALL({ muslim: { on: true, variant: '1' } })), '2026-03-21');
});

test('Hindu and Sikh days as observed in India', () => {
  const want = {
    diwali: ['2025-10-20', '2026-11-08', '2027-10-29'],
    holi: ['2024-03-25', '2025-03-14', '2027-03-22'],
    navratri: ['2024-10-03', '2025-09-22', '2026-10-11'],
    dussehra: ['2024-10-12', '2025-10-02', '2026-10-20'],
    'ganesh-chaturthi': ['2024-09-07', '2025-08-27', '2026-09-14'],
    'raksha-bandhan': ['2024-08-19', '2025-08-09', '2026-08-28'],
    'maha-shivaratri': ['2024-03-08', '2025-02-26', '2026-02-15'],
    'makar-sankranti': ['2024-01-15', '2025-01-14', '2026-01-14'],
    'guru-nanak': ['2024-11-15', '2025-11-05', '2026-11-24'],
  };
  for (const [id, dates] of Object.entries(want)) for (const d of dates) assert.ok(dateOf(Number(d.slice(0, 4)), id).includes(d), `${id} ${d}: got ${dateOf(Number(d.slice(0, 4)), id)}`);
  // 2024: India itself was split between 31 Oct and 1 Nov
  assert.ok(['2024-10-31', '2024-11-01'].includes(one(2024, 'diwali')));
});

test('Persian and Baháʼí days', () => {
  assert.equal(one(2024, 'nowruz'), '2024-03-20');
  assert.equal(one(2025, 'nowruz'), '2025-03-21');
  assert.equal(one(2026, 'nowruz'), '2026-03-21');
  assert.equal(one(2026, 'bahai-naw-ruz'), '2026-03-20');
  assert.equal(one(2024, 'twin-holy-birthdays'), '2024-11-02');
  assert.equal(one(2025, 'twin-holy-birthdays'), '2025-10-22');
  assert.equal(one(2026, 'twin-holy-birthdays'), '2026-11-10');
});

test('Everyday days follow the country', () => {
  assert.equal(one(2026, 'mothers-day'), '2026-05-10');
  assert.equal(one(2026, 'thanksgiving'), '2026-11-26');
  const gb = { ...ALL(), country: 'GB' };
  assert.equal(one(2026, 'mothers-day', gb), '2026-03-15');
  const il = { ...ALL(), country: 'IL' };
  assert.equal(one(2026, 'mothers-day', il), undefined);
  assert.equal(one(2026, 'family-day', il), '2026-02-17');
});

test('Only the traditions you follow, main days unless you ask for all', () => {
  const prefs = { traditions: { jewish: { on: true, variant: 'israel' } } };
  const hs = H.holidaysOfYear(2026, prefs);
  assert.ok(hs.every((h) => h.tradition === 'jewish' && h.level === 'main'));
  assert.ok(!hs.some((h) => h.id === 'fast-tammuz'));
  assert.equal(H.holidaysOfYear(2026, { traditions: {} }).length, 0);
});

test('A range picks up a holiday that started before it, and lines read well', () => {
  const prefs = { traditions: { jewish: { on: true, variant: 'israel' } } };
  const [h] = H.holidaysBetween('2026-12-09', '2026-12-09', prefs);
  assert.equal(h.id, 'hanukkah');
  assert.equal(H.dayOfHoliday(h, '2026-12-09'), 5);
  assert.equal(H.holidayLine(h, '2026-12-09'), 'Hanukkah · day 5 of 8');
  assert.equal(H.holidayLine(h, '2026-12-09', 'he'), 'חנוכה · יום 5 מתוך 8');
  assert.equal(H.holidayLine(h, '2026-12-04'), 'Hanukkah begins this evening');
});

test('A first guess from language and region', () => {
  assert.equal(H.guessPrefs('he').traditions.jewish.variant, 'israel');
  assert.equal(H.guessPrefs('he', 'US').traditions.jewish.variant, 'diaspora');
  assert.equal(H.guessPrefs('en-US').traditions.christian.on, true);
});

test('A whole year with every tradition is quick', () => {
  const t = Date.now();
  H.holidaysOfYear(2031, ALL());
  assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
});
