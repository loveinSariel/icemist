import assert from 'node:assert/strict';
import { nextAnniversaryInfo, isCurrentDailyFortune } from '../js/modules/life.js';
import { LENORMAND_CARDS, TAROT_CARDS } from '../js/modules/decks.js';

const now = new Date(2026, 11, 28, 12, 0, 0);
const repeatCountdown = nextAnniversaryInfo({ date: '2026-12-31', type: 'countdown', repeatYear: true }, now);
assert.equal(repeatCountdown.days, 3, 'countdown counts calendar days');
assert.equal(repeatCountdown.isPast, false, 'future countdown is not past');

const pastCountdown = nextAnniversaryInfo({ date: '2026-12-20', type: 'countdown', repeatYear: false }, now);
assert.equal(pastCountdown.days, 0, 'past one-off countdown clamps at zero');
assert.equal(pastCountdown.isPast, true, 'past one-off countdown is marked as past');

const recurringBirthday = nextAnniversaryInfo({ date: '2006-01-03', type: 'countdown', repeatYear: true }, now);
assert.equal(recurringBirthday.target.getFullYear(), 2027, 'annual countdown rolls into next year after its date');
assert.equal(recurringBirthday.target.getMonth(), 0);
assert.equal(recurringBirthday.target.getDate(), 3);

const leapAnniversary = nextAnniversaryInfo({ date: '2024-02-29', type: 'anniversary', repeatYear: true }, new Date(2027, 1, 27, 12));
assert.equal(leapAnniversary.target.getFullYear(), 2027);
assert.equal(leapAnniversary.target.getMonth(), 1);
assert.equal(leapAnniversary.target.getDate(), 28, 'leap-day anniversaries clamp to the last valid day in non-leap years');

const oneOffAnniversary = nextAnniversaryInfo({ date: '2024-01-01', type: 'anniversary', repeatYear: false }, now);
assert.equal(oneOffAnniversary.target, null, 'one-off anniversaries do not create a yearly reminder');

assert.equal(TAROT_CARDS.length, 78, 'full tarot deck contains 78 cards');
assert.equal(new Set(TAROT_CARDS.map(card => card.name)).size, 78, 'tarot cards are unique');
assert.ok(TAROT_CARDS.every(card => card.upright && card.reversed && card.keyword), 'tarot cards have upright and reversed meanings');
assert.equal(LENORMAND_CARDS.length, 40, 'extended Lenormand deck contains 40 cards');
assert.equal(new Set(LENORMAND_CARDS.map(card => card.num)).size, 40, 'Lenormand card numbers are unique');
assert.ok(TAROT_CARDS.every(card => !card.img || card.img.startsWith('https://i.postimg.cc/')), 'legacy tarot artwork keeps postimg.cc references');

console.log('Alpha 6 logic tests passed.');

// Offline-mocked API contract tests: confirm request/response handling without relying on live network.
import { findWeatherLocation, fetchCurrentWeather, describeWeatherCode } from '../js/modules/weather.js';
const realFetch = globalThis.fetch;
let seenGeocodingUrl = '';
let seenForecastUrl = '';
globalThis.fetch = async input => {
  const url = new URL(String(input));
  if (url.hostname === 'geocoding-api.open-meteo.com') {
    seenGeocodingUrl = url.toString();
    return { ok: true, json: async () => ({ results: [{ id: 1, name: '东京', admin1: '東京都', country: '日本', latitude: 35.68, longitude: 139.69, timezone: 'Asia/Tokyo' }] }) };
  }
  if (url.hostname === 'api.open-meteo.com') {
    seenForecastUrl = url.toString();
    return { ok: true, json: async () => ({ timezone: 'Asia/Tokyo', current: { temperature_2m: 12, apparent_temperature: 10, weather_code: 1, relative_humidity_2m: 50, wind_speed_10m: 8 }, daily: { temperature_2m_max: [15], temperature_2m_min: [7] } }) };
  }
  throw new Error(`Unexpected API host: ${url.hostname}`);
};
try {
  const places = await findWeatherLocation('东京');
  assert.equal(places.length, 1);
  assert.equal(places[0].timezone, 'Asia/Tokyo');
  assert.match(seenGeocodingUrl, /name=%E4%B8%9C%E4%BA%AC/);
  const weather = await fetchCurrentWeather(places[0]);
  assert.equal(weather.current.temperature_2m, 12);
  assert.equal(weather.daily.temperature_2m_max[0], 15);
  assert.match(seenForecastUrl, /current=/);
  assert.equal(describeWeatherCode(1), '多云转晴');
} finally {
  globalThis.fetch = realFetch;
}

console.log('Alpha 6 mocked weather API tests passed.');

import { createDefaultState } from '../js/config.js';
const defaults = createDefaultState();
assert.deepEqual(defaults.data.dailyAnnouncement.customTexts, [], 'announcement text pool starts empty');
assert.deepEqual(defaults.data.dailyAnnouncement.statusPool, [], 'daily status pool starts empty');
assert.equal(defaults.data.dailyAnnouncement.location, '', 'no default weather location is assumed');
assert.equal(defaults.data.dailyFortune, null, 'daily fortune is not pre-drawn in the default seed');
assert.equal(isCurrentDailyFortune({ dateKey: '2026-12-28', cards: [{ name: '愚人' }] }, now), true, 'today fortune remains current for the same local date');
assert.equal(isCurrentDailyFortune({ dateKey: '2026-12-27', cards: [{ name: '愚人' }] }, now), false, 'yesterday fortune is not shown as today after midnight');
assert.equal(isCurrentDailyFortune(null, now), false, 'empty fortune record is not current');

const todayCountdown = nextAnniversaryInfo({ date: '2026-12-28', type: 'countdown', repeatYear: true }, now);
assert.equal(todayCountdown.days, 0, 'annual countdown remains on today when the target date is today');
assert.equal(todayCountdown.target.getFullYear(), 2026);

console.log('Alpha 6 default-state checks passed.');
