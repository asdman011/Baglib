import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRAYER_PLACES,
  findExactPrayerPlaces,
  findNearestPrayerPlace,
  formatPrayerPlace,
  normalizePrayerPlaceText,
  prayerPlaceCountryName,
  searchPrayerPlaces,
} from '../../src/shared/prayer-places';
import {
  CALCULATION_METHOD_PRESETS,
  DEFAULT_ATHAN_SETTINGS,
  calculateAstronomicalPrayerTimes,
  parseHHMMToMinutes,
  resolveDefaultCalculationMethodForLocation,
  resolveTimezoneOffsetHours,
} from '../../src/shared/athan-calculator';
import { isValidIanaTimezone, validateReminderSettings } from '../../src/shared/notifications';
import { dhikrTitle, notificationMinutes } from '../../src/shared/notification-text';
import { AthanService } from '../../src/main/services/athan/athan.service';
import { detectAutomaticLocation, type FetchLike } from '../../src/main/services/athan/location-mawaqit.service';
import type { ISettingsRepository } from '../../src/main/database/repositories/settings.repository';
import type { CalculationMethodId } from '../../src/shared/types/athan';
import { placeName } from '../../src/renderer/utils/place-names';
import { translations } from '../../src/renderer/translations';

function createMemoryRepo(initial: Record<string, unknown> = {}): ISettingsRepository & { setCalls: number } {
  const values = new Map<string, unknown>(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  const repo = {
    setCalls: 0,
    get: <T>(key: string, fallback?: T) => structuredClone((values.has(key) ? values.get(key) : fallback) as T),
    set: (key: string, value: unknown) => {
      repo.setCalls += 1;
      values.set(key, structuredClone(value));
    },
    delete: (key: string) => values.delete(key),
    getAll: () => Object.fromEntries(values),
  };
  return repo;
}

/**
 * Independent NOAA Solar Calculator (Meeus Astronomical Algorithms / NOAA equations)
 * for cross-checking BagLib prayer time outputs at elevation 0.
 */
function independentNoaaPrayerTimes(
  year: number,
  month: number,
  day: number,
  lat: number,
  lon: number,
  tzOffsetHours: number,
  methodId: CalculationMethodId
): { fajr: string; sunrise: string; dhuhr: string; asr: string; maghrib: string; isha: string } {
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;
  const preset = CALCULATION_METHOD_PRESETS[methodId];

  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  const jd0 = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
  const jd = jd0 + (12 - tzOffsetHours) / 24;
  const T = (jd - 2451545.0) / 36525.0;

  const L0 = (280.46646 + T * (36000.76983 + 0.0003032 * T)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mrad = M * RAD;
  const C =
    Math.sin(Mrad) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * Mrad) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * Mrad) * 0.000289;
  const sunTrueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = sunTrueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);

  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - 0.001813 * T))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) * DEG;

  const varY = Math.tan((eps / 2) * RAD) ** 2;
  const L0rad = L0 * RAD;
  const eotMin =
    4 *
    DEG *
    (varY * Math.sin(2 * L0rad) -
      2 * e * Math.sin(Mrad) +
      4 * e * varY * Math.sin(Mrad) * Math.cos(2 * L0rad) -
      0.5 * varY * varY * Math.sin(4 * L0rad) -
      1.25 * e * e * Math.sin(2 * Mrad));

  const solarNoonMin = 720 - 4 * lon - eotMin + tzOffsetHours * 60;

  const hourAngleMin = (zenithDeg: number): number => {
    const cosH =
      (Math.cos(zenithDeg * RAD) - Math.sin(lat * RAD) * Math.sin(decl * RAD)) /
      (Math.cos(lat * RAD) * Math.cos(decl * RAD));
    if (cosH < -1 || cosH > 1) return NaN;
    return 4 * Math.acos(cosH) * DEG;
  };

  const haSun = hourAngleMin(90.833);
  const sunriseMin = solarNoonMin - haSun;
  const sunsetMin = solarNoonMin + haSun;
  const nightMin = (((sunriseMin - sunsetMin) % 1440) + 1440) % 1440;

  const haFajr = hourAngleMin(90 + preset.fajrAngle);
  let fajrMin = Number.isNaN(haFajr) ? NaN : solarNoonMin - haFajr;
  const maxFajr = (preset.fajrAngle / 60) * nightMin;
  if (Number.isNaN(fajrMin) || sunriseMin - fajrMin > maxFajr) {
    fajrMin = sunriseMin - maxFajr;
  }

  const asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(lat - decl) * RAD))) * DEG;
  const asrMin = solarNoonMin + hourAngleMin(90 - asrAlt);

  const maghribMin = sunsetMin;
  let ishaMin: number;
  if (preset.ishaIntervalMinutes) {
    ishaMin = maghribMin + preset.ishaIntervalMinutes;
  } else {
    const haIsha = hourAngleMin(90 + preset.ishaAngle);
    ishaMin = Number.isNaN(haIsha) ? NaN : solarNoonMin + haIsha;
    const maxIsha = (preset.ishaAngle / 60) * nightMin;
    if (Number.isNaN(ishaMin) || ishaMin - sunsetMin > maxIsha) {
      ishaMin = sunsetMin + maxIsha;
    }
  }

  const fmt = (mins: number) => {
    const n = ((Math.round(mins) % 1440) + 1440) % 1440;
    return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  };

  return {
    fajr: fmt(fajrMin),
    sunrise: fmt(sunriseMin),
    dhuhr: fmt(solarNoonMin),
    asr: fmt(asrMin),
    maghrib: fmt(maghribMin),
    isha: fmt(ishaMin),
  };
}

function minuteDiff(a: string, b: string): number {
  const raw = Math.abs(parseHHMMToMinutes(a) - parseHHMMToMinutes(b));
  return Math.min(raw, 1440 - raw);
}

test('KEY-939: offline places list has >= 350 towns and every town passes bounds, Intl timezone, uniqueness, Arabic script, and sun check', () => {
  assert.ok(PRAYER_PLACES.length >= 350, `Expected at least 350 towns, got ${PRAYER_PLACES.length}`);

  const seenEn = new Set<string>();
  const seenAr = new Set<string>();
  const jan = new Date('2026-01-15T12:00:00Z');
  const jul = new Date('2026-07-15T12:00:00Z');

  for (const place of PRAYER_PLACES) {
    assert.ok(
      Number.isFinite(place.lat) && place.lat >= -90 && place.lat <= 90,
      `Latitude out of bounds for ${place.en}: ${place.lat}`
    );
    assert.ok(
      Number.isFinite(place.lon) && place.lon >= -180 && place.lon <= 180,
      `Longitude out of bounds for ${place.en}: ${place.lon}`
    );
    assert.ok(
      isValidIanaTimezone(place.tz),
      `Timezone not accepted by Intl for ${place.en}: ${place.tz}`
    );
    assert.match(
      place.ar,
      /[\u0600-\u06FF]/,
      `Arabic name must contain Arabic letters for ${place.en}: ${place.ar}`
    );
    assert.match(place.country, /^[A-Z]{2}$/, `ISO country code expected for ${place.en}: ${place.country}`);
    assert.notEqual(
      prayerPlaceCountryName(place.country, 'en'),
      place.country,
      `Intl.DisplayNames must resolve country code ${place.country} for ${place.en}`
    );

    const enKey = `${place.country}:${normalizePrayerPlaceText(place.en)}`;
    const arKey = `${place.country}:${normalizePrayerPlaceText(place.ar)}`;
    assert.ok(!seenEn.has(enKey), `Duplicate English name within country: ${enKey}`);
    assert.ok(!seenAr.has(arKey), `Duplicate Arabic name within country: ${arKey}`);
    seenEn.add(enKey);
    seenAr.add(arKey);

    // Sun check: |lon/15 - standard UTC offset of tz| <= 3.5 hours
    // Circular 24h wrap handles Pacific Date Line UTC+13 zones (Apia/WS, Nuku'alofa/TO) whose
    // west longitude (-171.8°, -175.2°) matches UTC+13 (+24h = -11h) to within 0.7h.
    const offJan = resolveTimezoneOffsetHours(jan, place.tz);
    const offJul = resolveTimezoneOffsetHours(jul, place.tz);
    const stdOff = Math.abs(offJan) <= Math.abs(offJul) ? offJan : offJul;
    const rawDiff = Math.abs(place.lon / 15 - stdOff);
    const solarDiff = Math.min(rawDiff, Math.abs(place.lon / 15 - stdOff - 24), Math.abs(place.lon / 15 - stdOff + 24));
    assert.ok(
      solarDiff <= 3.5,
      `Sun check failed for ${place.en} (${place.country}): lon=${place.lon}, stdOff=${stdOff}, diff=${solarDiff.toFixed(2)}h`
    );
    if (rawDiff > 3.5) {
      assert.ok(
        stdOff >= 13 && place.lon < -165,
        `Only Date-Line UTC+13 zones may wrap 24h; unexpected wrap on ${place.en} (${place.country})`
      );
    }
  }
});

test('KEY-939: search ignores case, accents, tashkeel, alef/ya/ta-marbuta variants, leading ال, and prefers prefix matches', () => {
  // Aliases & accents
  assert.equal(searchPrayerPlaces('mecca')[0]?.en, 'Makkah');
  assert.equal(searchPrayerPlaces('MADINAH')[0]?.en, 'Medina');
  assert.equal(searchPrayerPlaces('Alger')[0]?.en, 'Algiers');
  assert.equal(searchPrayerPlaces('München')[0]?.en, 'Munich');
  assert.equal(searchPrayerPlaces('munchen')[0]?.en, 'Munich');
  assert.equal(searchPrayerPlaces('Fès')[0]?.en, 'Fes');
  assert.equal(searchPrayerPlaces('القدس')[0]?.en, 'Jerusalem');

  // Arabic tashkeel, ا/أ/إ/آ, ى/ي, ة/ه, leading ال
  assert.equal(searchPrayerPlaces('الْقَاهِرَة')[0]?.en, 'Cairo');
  assert.equal(searchPrayerPlaces('قاهره')[0]?.en, 'Cairo');
  assert.equal(searchPrayerPlaces('اسكندريه')[0]?.en, 'Alexandria');
  assert.equal(searchPrayerPlaces('مكه')[0]?.en, 'Makkah');
  assert.equal(searchPrayerPlaces('قدس')[0]?.en, 'Jerusalem');
  assert.equal(searchPrayerPlaces('ابها')[0]?.en, 'Abha');

  // Prefix matches rank ahead of substring matches
  const cai = searchPrayerPlaces('cai', 8);
  assert.equal(cai[0]?.en, 'Cairo');
  assert.ok(cai.length <= 8);

  // Ambiguous vs disambiguated exact matches
  const tripolis = findExactPrayerPlaces('Tripoli');
  assert.equal(tripolis.length, 2);
  assert.equal(findExactPrayerPlaces('Tripoli, Libya').length, 1);
  assert.equal(findExactPrayerPlaces('Tripoli, Libya')[0]?.country, 'LY');
  assert.equal(findExactPrayerPlaces('طرابلس، لبنان')[0]?.country, 'LB');

  // placeName uses the shared list in Arabic
  assert.equal(placeName('Cairo, Egypt', 'ar'), 'القاهرة، مصر');
  assert.equal(placeName('Makkah, Saudi Arabia', 'ar'), 'مكة المكرمة، المملكة العربية السعودية');
  assert.equal(placeName('Birmingham, United Kingdom', 'ar'), 'برمنغهام، المملكة المتحدة');
  assert.equal(placeName('Dearborn, United States', 'ar'), 'ديربورن، الولايات المتحدة');
  assert.equal(formatPrayerPlace(findExactPrayerPlaces('Cairo')[0], 'ar'), 'القاهرة، مصر');
  assert.equal(formatPrayerPlace(findExactPrayerPlaces('Cairo')[0], 'en'), 'Cairo, Egypt');
});

test('KEY-939: known prayer times at elevation 0 match fixed values and independent NOAA calculation within 1 minute', () => {
  // Fixed reference times from independent NOAA solar calculation (elevation 0, default country method)
  const expected: Array<{
    en: string;
    country: string;
    date: string;
    method: CalculationMethodId;
    fajr: string;
    dhuhr: string;
    asr: string;
    maghrib: string;
    isha: string;
  }> = [
    { en: 'Cairo', country: 'EG', date: '2026-03-20', method: 'Egypt', fajr: '04:32', dhuhr: '12:03', asr: '15:30', maghrib: '18:06', isha: '19:24' },
    { en: 'Cairo', country: 'EG', date: '2026-06-21', method: 'Egypt', fajr: '04:08', dhuhr: '12:57', asr: '16:32', maghrib: '19:59', isha: '21:33' },
    { en: 'Cairo', country: 'EG', date: '2026-12-28', method: 'Egypt', fajr: '05:17', dhuhr: '11:57', asr: '14:45', maghrib: '17:03', isha: '18:26' },

    { en: 'Makkah', country: 'SA', date: '2026-03-20', method: 'Makkah', fajr: '05:09', dhuhr: '12:28', asr: '15:53', maghrib: '18:32', isha: '20:02' },
    { en: 'Makkah', country: 'SA', date: '2026-06-21', method: 'Makkah', fajr: '04:11', dhuhr: '12:22', asr: '15:42', maghrib: '19:06', isha: '20:36' },
    { en: 'Makkah', country: 'SA', date: '2026-12-28', method: 'Makkah', fajr: '05:35', dhuhr: '12:22', asr: '15:26', maghrib: '17:47', isha: '19:17' },

    { en: 'London', country: 'GB', date: '2026-03-20', method: 'MWL', fajr: '04:09', dhuhr: '12:08', asr: '15:25', maghrib: '18:13', isha: '20:00' },
    { en: 'London', country: 'GB', date: '2026-06-21', method: 'MWL', fajr: '02:31', dhuhr: '13:02', asr: '17:25', maghrib: '21:22', isha: '23:27' },
    { en: 'London', country: 'GB', date: '2026-12-28', method: 'MWL', fajr: '06:02', dhuhr: '12:02', asr: '13:42', maghrib: '15:58', isha: '17:55' },

    { en: 'New York', country: 'US', date: '2026-03-20', method: 'ISNA', fajr: '05:43', dhuhr: '13:03', asr: '16:29', maghrib: '19:08', isha: '20:23' },
    { en: 'New York', country: 'US', date: '2026-06-21', method: 'ISNA', fajr: '03:45', dhuhr: '12:58', asr: '16:58', maghrib: '20:31', isha: '22:11' },
    { en: 'New York', country: 'US', date: '2026-12-28', method: 'ISNA', fajr: '05:57', dhuhr: '11:58', asr: '14:18', maghrib: '16:36', isha: '17:58' },

    { en: 'Jakarta', country: 'ID', date: '2026-03-20', method: 'Singapore', fajr: '04:40', dhuhr: '12:00', asr: '15:11', maghrib: '18:04', isha: '19:13' },
    { en: 'Jakarta', country: 'ID', date: '2026-06-21', method: 'Singapore', fajr: '04:38', dhuhr: '11:54', asr: '15:16', maghrib: '17:47', isha: '19:02' },
    { en: 'Jakarta', country: 'ID', date: '2026-12-28', method: 'Singapore', fajr: '04:14', dhuhr: '11:54', asr: '15:21', maghrib: '18:08', isha: '19:25' },

    { en: 'Istanbul', country: 'TR', date: '2026-03-20', method: 'Turkey', fajr: '05:35', dhuhr: '13:12', asr: '16:37', maghrib: '19:16', isha: '20:42' },
    { en: 'Istanbul', country: 'TR', date: '2026-06-21', method: 'Turkey', fajr: '03:24', dhuhr: '13:06', asr: '17:07', maghrib: '20:40', isha: '22:38' },
    { en: 'Istanbul', country: 'TR', date: '2026-12-28', method: 'Turkey', fajr: '06:49', dhuhr: '13:06', asr: '15:25', maghrib: '17:43', isha: '19:17' },

    { en: 'Riyadh', country: 'SA', date: '2026-03-20', method: 'Makkah', fajr: '04:39', dhuhr: '12:01', asr: '15:27', maghrib: '18:04', isha: '19:34' },
    { en: 'Riyadh', country: 'SA', date: '2026-06-21', method: 'Makkah', fajr: '03:33', dhuhr: '11:55', asr: '15:16', maghrib: '18:45', isha: '20:15' },
    { en: 'Riyadh', country: 'SA', date: '2026-12-28', method: 'Makkah', fajr: '05:13', dhuhr: '11:55', asr: '14:53', maghrib: '17:13', isha: '18:43' },

    { en: 'Kuala Lumpur', country: 'MY', date: '2026-03-20', method: 'Singapore', fajr: '06:01', dhuhr: '13:21', asr: '16:27', maghrib: '19:24', isha: '20:33' },
    { en: 'Kuala Lumpur', country: 'MY', date: '2026-06-21', method: 'Singapore', fajr: '05:41', dhuhr: '13:15', asr: '16:42', maghrib: '19:24', isha: '20:40' },
    { en: 'Kuala Lumpur', country: 'MY', date: '2026-12-28', method: 'Singapore', fajr: '05:53', dhuhr: '13:15', asr: '16:39', maghrib: '19:13', isha: '20:28' },

    { en: 'Casablanca', country: 'MA', date: '2026-03-20', method: 'MWL', fajr: '05:11', dhuhr: '12:38', asr: '16:05', maghrib: '18:42', isha: '20:00' },
    { en: 'Casablanca', country: 'MA', date: '2026-06-21', method: 'MWL', fajr: '04:37', dhuhr: '13:32', asr: '17:16', maghrib: '20:44', isha: '22:21' },
    { en: 'Casablanca', country: 'MA', date: '2026-12-28', method: 'MWL', fajr: '06:05', dhuhr: '12:32', asr: '15:12', maghrib: '17:30', isha: '18:54' },

    { en: 'Karachi', country: 'PK', date: '2026-03-20', method: 'Karachi', fajr: '05:20', dhuhr: '12:39', asr: '16:06', maghrib: '18:43', isha: '19:59' },
    { en: 'Karachi', country: 'PK', date: '2026-06-21', method: 'Karachi', fajr: '04:14', dhuhr: '12:34', asr: '15:55', maghrib: '19:24', isha: '20:53' },
    { en: 'Karachi', country: 'PK', date: '2026-12-28', method: 'Karachi', fajr: '05:54', dhuhr: '12:33', asr: '15:32', maghrib: '17:52', isha: '19:13' },
  ];

  for (const row of expected) {
    const place = PRAYER_PLACES.find((p) => p.en === row.en && p.country === row.country);
    assert.ok(place, `Missing benchmark place ${row.en}`);
    const coords = {
      latitude: place.lat,
      longitude: place.lon,
      elevation: 0,
      timezone: place.tz,
      cityName: place.en,
      countryName: prayerPlaceCountryName(place.country, 'en'),
    };
    const [y, m, d] = row.date.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const actual = calculateAstronomicalPrayerTimes(dt, coords, {
      ...DEFAULT_ATHAN_SETTINGS,
      calculationMethod: row.method,
      manualLocation: coords,
    });
    const noaa = independentNoaaPrayerTimes(
      y,
      m,
      d,
      place.lat,
      place.lon,
      resolveTimezoneOffsetHours(dt, place.tz),
      row.method
    );

    for (const prayer of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const) {
      assert.ok(
        minuteDiff(actual[prayer], row[prayer]) <= 1,
        `${row.en} ${row.date} ${prayer}: BagLib=${actual[prayer]} vs fixed=${row[prayer]}`
      );
      assert.ok(
        minuteDiff(actual[prayer], noaa[prayer]) <= 1,
        `${row.en} ${row.date} ${prayer}: BagLib=${actual[prayer]} vs NOAA=${noaa[prayer]}`
      );
    }
  }

  // Explicit check from brief: Makkah 28 December 2026 Maghrib 17:48 (±1), elevation 0 default
  assert.equal(DEFAULT_ATHAN_SETTINGS.manualLocation.elevation, 0);
  const makkahDec28 = calculateAstronomicalPrayerTimes(
    new Date('2026-12-28T12:00:00Z'),
    DEFAULT_ATHAN_SETTINGS.manualLocation,
    DEFAULT_ATHAN_SETTINGS
  );
  assert.ok(
    minuteDiff(makkahDec28.maghrib, '17:48') <= 1,
    `Makkah 2026-12-28 Maghrib should be 17:48 ±1, got ${makkahDec28.maghrib}`
  );
});

test('KEY-939: resolveDefaultCalculationMethodForLocation covers all 22 Arab countries and major Muslim-community countries', () => {
  const cases: Array<[en: string, country: string, expected: CalculationMethodId]> = [
    // All 22 Arab countries
    ['Cairo', 'EG', 'Egypt'],
    ['Khartoum', 'SD', 'Egypt'],
    ['Tripoli', 'LY', 'Egypt'],
    ['Riyadh', 'SA', 'Makkah'],
    ['Manama', 'BH', 'Makkah'],
    ['Muscat', 'OM', 'Makkah'],
    ['Sanaa', 'YE', 'Makkah'],
    ['Dubai', 'AE', 'Dubai'],
    ['Doha', 'QA', 'Qatar'],
    ['Kuwait City', 'KW', 'Kuwait'],
    ['Amman', 'JO', 'MWL'],
    ['Jerusalem', 'PS', 'MWL'],
    ['Beirut', 'LB', 'MWL'],
    ['Damascus', 'SY', 'MWL'],
    ['Baghdad', 'IQ', 'MWL'],
    ['Basra', 'IQ', 'MWL'],
    ['Rabat', 'MA', 'MWL'],
    ['Algiers', 'DZ', 'MWL'],
    ['Tunis', 'TN', 'MWL'],
    ['Nouakchott', 'MR', 'MWL'],
    ['Mogadishu', 'SO', 'MWL'],
    ['Djibouti', 'DJ', 'MWL'],
    ['Moroni', 'KM', 'MWL'],
    // Required non-Arab countries
    ['Istanbul', 'TR', 'Turkey'],
    ['Paris', 'FR', 'MWL'],
    ['London', 'GB', 'MWL'],
    ['New York', 'US', 'ISNA'],
    ['Jakarta', 'ID', 'Singapore'],
    ['Kuala Lumpur', 'MY', 'Singapore'],
    ['Karachi', 'PK', 'Karachi'],
  ];

  for (const [en, country, expected] of cases) {
    const place = PRAYER_PLACES.find((p) => p.en === en && p.country === country);
    assert.ok(place, `Missing place ${en} (${country})`);
    const method = resolveDefaultCalculationMethodForLocation({
      latitude: place.lat,
      longitude: place.lon,
      elevation: 0,
      timezone: place.tz,
      cityName: place.en,
      countryName: prayerPlaceCountryName(place.country, 'en'),
    });
    assert.equal(method, expected, `Expected ${expected} for ${en} (${country}), got ${method}`);
  }
});

test('KEY-939 (F): AthanService repairs legacy settings once on read while preserving custom elevations and user-configured methods', () => {
  // 1. Fresh user stays Makkah with elevation 0
  const freshRepo = createMemoryRepo();
  const fresh = new AthanService(freshRepo).getSettings();
  assert.equal(fresh.manualLocation.cityName, 'Makkah');
  assert.equal(fresh.manualLocation.countryName, 'Saudi Arabia');
  assert.equal(fresh.manualLocation.elevation, 0);
  assert.equal(freshRepo.setCalls, 0);

  // 2. Old elevation 277 on Makkah default -> repaired to 0 once
  const oldMakkahRepo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      manualLocation: {
        latitude: 21.4225,
        longitude: 39.8262,
        elevation: 277,
        timezone: 'Asia/Riyadh',
        cityName: 'Makkah',
        countryName: 'Saudi Arabia',
      },
    },
  });
  const oldMakkahService = new AthanService(oldMakkahRepo);
  assert.equal(oldMakkahService.getSettings().manualLocation.elevation, 0);
  assert.equal(oldMakkahRepo.setCalls, 1, 'repaired once on read');
  assert.equal(oldMakkahService.getSettings().manualLocation.elevation, 0);
  assert.equal(oldMakkahRepo.setCalls, 1, 'second read does not rewrite');

  // 3. Old elevation 277 on other coordinates -> repaired to 0; other elevation stays
  const otherElv277Repo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      manualLocation: {
        latitude: 51.5074,
        longitude: -0.1278,
        elevation: 277,
        timezone: 'Europe/London',
        cityName: 'London',
        countryName: 'United Kingdom',
      },
    },
  });
  assert.equal(new AthanService(otherElv277Repo).getSettings().manualLocation.elevation, 0);
  assert.equal(otherElv277Repo.setCalls, 1);

  const customElvRepo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      manualLocation: {
        latitude: 30.0444,
        longitude: 31.2357,
        elevation: 500,
        timezone: 'Africa/Cairo',
        cityName: 'Cairo',
        countryName: 'Egypt',
      },
    },
  });
  assert.equal(new AthanService(customElvRepo).getSettings().manualLocation.elevation, 500);
  assert.equal(customElvRepo.setCalls, 0);

  // 4. Old Makkah default coords + known town "Cairo" (methodConfiguredByUser=false) -> full Cairo + Egypt method
  const brokenCairoRepo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      calculationMethod: 'Makkah',
      methodConfiguredByUser: false,
      manualLocation: {
        latitude: 21.4225,
        longitude: 39.8262,
        elevation: 277,
        timezone: 'Asia/Riyadh',
        cityName: 'Cairo',
        countryName: 'Saudi Arabia',
      },
    },
  });
  const cairoRepaired = new AthanService(brokenCairoRepo).getSettings();
  assert.equal(cairoRepaired.manualLocation.cityName, 'Cairo');
  assert.equal(cairoRepaired.manualLocation.countryName, 'Egypt');
  assert.equal(cairoRepaired.manualLocation.timezone, 'Africa/Cairo');
  assert.equal(cairoRepaired.manualLocation.elevation, 0);
  assert.ok(Math.abs(cairoRepaired.manualLocation.latitude - 30.0444) < 0.01);
  assert.equal(cairoRepaired.calculationMethod, 'Egypt');
  assert.equal(cairoRepaired.methodConfiguredByUser, false);
  assert.equal(brokenCairoRepo.setCalls, 1);

  // 5. Same broken Cairo but methodConfiguredByUser=true -> keeps user's chosen method
  const lockedMethodRepo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      calculationMethod: 'ISNA',
      methodConfiguredByUser: true,
      manualLocation: {
        latitude: 21.4225,
        longitude: 39.8262,
        elevation: 277,
        timezone: 'Asia/Riyadh',
        cityName: 'القاهرة',
        countryName: 'Saudi Arabia',
      },
    },
  });
  const lockedRepaired = new AthanService(lockedMethodRepo).getSettings();
  assert.equal(lockedRepaired.manualLocation.cityName, 'Cairo');
  assert.equal(lockedRepaired.manualLocation.countryName, 'Egypt');
  assert.equal(lockedRepaired.calculationMethod, 'ISNA');
  assert.equal(lockedRepaired.methodConfiguredByUser, true);

  // 6. Old Makkah default coords + unknown town -> keeps Makkah coords, restores Makkah / Saudi Arabia
  const unknownTownRepo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      manualLocation: {
        latitude: 21.4225,
        longitude: 39.8262,
        elevation: 277,
        timezone: 'Asia/Riyadh',
        cityName: 'Nowhereville',
        countryName: 'Saudi Arabia',
      },
    },
  });
  const unknownRepaired = new AthanService(unknownTownRepo).getSettings();
  assert.equal(unknownRepaired.manualLocation.latitude, 21.4225);
  assert.equal(unknownRepaired.manualLocation.longitude, 39.8262);
  assert.equal(unknownRepaired.manualLocation.elevation, 0);
  assert.equal(unknownRepaired.manualLocation.cityName, 'Makkah');
  assert.equal(unknownRepaired.manualLocation.countryName, 'Saudi Arabia');

  // 7. Old Makkah default coords + ambiguous town ("Tripoli") -> restores Makkah / Saudi Arabia
  const ambiguousRepo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      manualLocation: {
        latitude: 21.4225,
        longitude: 39.8262,
        elevation: 277,
        timezone: 'Asia/Riyadh',
        cityName: 'Tripoli',
        countryName: 'Saudi Arabia',
      },
    },
  });
  const ambiguousRepaired = new AthanService(ambiguousRepo).getSettings();
  assert.equal(ambiguousRepaired.manualLocation.cityName, 'Makkah');
  assert.equal(ambiguousRepaired.manualLocation.countryName, 'Saudi Arabia');
});

test('KEY-939 (E): geolocation uses nearest town name within 30 km while keeping found coordinates, and save:false does not persist', async () => {
  // ~10 km from Cairo center -> gets Cairo, Egypt name but keeps exact found coordinates
  const nearCairo = findNearestPrayerPlace(30.10, 31.30, 30);
  assert.equal(nearCairo?.place.en, 'Cairo');
  assert.equal(findNearestPrayerPlace(0, 0, 30), null);

  const mockFetch: FetchLike = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      latitude: 30.1012,
      longitude: 31.3045,
      timezone: 'Africa/Cairo',
      city: 'Heliopolis',
      country_name: 'Egypt',
    }),
    text: async () => '',
  });

  const detected = await detectAutomaticLocation(mockFetch);
  assert.equal(detected.ok, true);
  assert.equal(detected.location?.latitude, 30.1012);
  assert.equal(detected.location?.longitude, 31.3045);
  assert.equal(detected.location?.elevation, 0);
  assert.equal(detected.location?.cityName, 'Cairo');
  assert.equal(detected.location?.countryName, 'Egypt');

  const repo = createMemoryRepo();
  const service = new AthanService(repo, () => new Date('2026-12-28T10:00:00Z'), mockFetch);
  const res = await service.detectAutoLocation({ save: false });
  assert.equal(res.ok, true);
  assert.equal(res.location?.cityName, 'Cairo');
  assert.equal(repo.setCalls, 0, 'save:false does not write settings before user clicks Save');
  assert.equal(service.getSettings().manualLocation.cityName, 'Makkah');
});

test('KEY-939 (D & G): strict IANA timezone validation and restored notification signs / Arabic digits', () => {
  assert.equal(isValidIanaTimezone('Africa/Cairo'), true);
  assert.equal(isValidIanaTimezone('UTC'), true);
  assert.equal(isValidIanaTimezone('Invalid/Zone'), false);
  assert.equal(isValidIanaTimezone('Cairo'), false);
  assert.equal(isValidIanaTimezone('+03:00'), false);
  assert.equal(isValidIanaTimezone(''), false);

  assert.throws(
    () =>
      validateReminderSettings({
        ...DEFAULT_ATHAN_SETTINGS,
        manualLocation: { ...DEFAULT_ATHAN_SETTINGS.manualLocation, timezone: 'Not/A_Zone' },
      }),
    /invalid-timezone/
  );

  // Restored signs (no lone '?' placeholders)
  assert.ok(!translations.en.notificationOffset.includes('?'));
  assert.ok(!translations.en.notificationPrePrayer.includes('?'));
  assert.equal(translations.en.notificationPrePrayer.replace('{prayer}', 'Maghrib').replace('{minutes}', notificationMinutes(15, 'en')), 'Maghrib in 15 minutes');
  assert.equal(translations.ar.notificationPrePrayer.replace('{prayer}', 'المغرب').replace('{minutes}', notificationMinutes(15, 'ar')), 'اقتربت صلاة المغرب · ١٥ دقيقة');
  assert.equal(
    dhikrTitle({ id: 'after-dhuhr', kind: 'afterPrayer', title: '', enabled: true, time: '12:00', prayer: 'dhuhr', offsetMinutes: 10 }, 'ar'),
    'أذكار بعد صلاة الظهر'
  );
  assert.equal(
    dhikrTitle({ id: 'after-dhuhr', kind: 'afterPrayer', title: '', enabled: true, time: '12:00', prayer: 'dhuhr', offsetMinutes: 10 }, 'en'),
    'After-prayer adhkar · Dhuhr'
  );

  // Main service notification body uses middle dot, not '?'
  const shown: Array<{ title: string; body: string }> = [];
  const service = new AthanService(createMemoryRepo(), () => new Date('2026-12-28T10:00:00Z'), undefined, {
    showNotification: (opts) => shown.push({ title: opts.title, body: opts.body }),
    broadcastAlert: () => {},
    broadcastState: () => {},
  });
  service.triggerTestAlert('dhuhr', 'athan');
  assert.equal(shown.length, 1);
  assert.ok(shown[0].body.includes('·'), `Expected middle dot in body, got: ${shown[0].body}`);
  assert.ok(!shown[0].body.includes('?'), `Unexpected '?' in body: ${shown[0].body}`);
});

test('KEY-939: Romania is not taken for Oman', () => {
  const at = (countryName: string, timezone: string, latitude: number, longitude: number) =>
    resolveDefaultCalculationMethodForLocation({ latitude, longitude, elevation: 0, timezone, countryName });
  assert.equal(at('Romania', 'Europe/Bucharest', 44.43, 26.1), 'MWL');
  assert.equal(at('Oman', 'Asia/Muscat', 23.59, 58.38), 'Makkah');
});

test('KEY-939: a place without a name is never called Makkah', () => {
  const repo = createMemoryRepo({
    'athan.settings.v1': {
      ...DEFAULT_ATHAN_SETTINGS,
      manualLocation: { latitude: -10.5, longitude: 105.6, elevation: 0, timezone: 'Indian/Christmas' },
    },
  });
  const { manualLocation } = new AthanService(repo).getSettings();
  assert.equal(manualLocation.cityName, undefined);
  assert.equal(manualLocation.countryName, undefined);
  assert.equal(manualLocation.latitude, -10.5);
});

test('KEY-939: a village written in Arabic has its country in Arabic too', () => {
  assert.equal(placeName('قريتي, Egypt', 'ar'), 'قريتي، مصر');
  assert.equal(placeName('Tripoli, Libya', 'ar'), 'طرابلس، ليبيا');
  assert.equal(placeName('قريتي, Egypt', 'en'), 'قريتي, Egypt');
});
