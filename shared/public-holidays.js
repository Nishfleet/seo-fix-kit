const DAY_MS = 86_400_000;

/** @typedef {{ name: string, on: (year: number) => number | null }} Holiday */

/** @param {number} year */
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

/** @type {(month: number, day: number, name: string) => Holiday} */
const fixed = (month, day, name) => ({ name, on: (year) => Date.UTC(year, month - 1, day) });
/** @type {(offset: number, name: string) => Holiday} */
const fromEaster = (offset, name) => ({ name, on: (year) => easter(year) + offset * DAY_MS });
/** @type {(month: number, weekday: number, nth: number, name: string) => Holiday} */
const nthWeekday = (month, weekday, nth, name) => ({
  name,
  on: (year) => {
    if (nth > 0) {
      const first = Date.UTC(year, month - 1, 1);
      const shift = (weekday - new Date(first).getUTCDay() + 7) % 7;
      return first + (shift + (nth - 1) * 7) * DAY_MS;
    }
    const last = Date.UTC(year, month, 0);
    return last - ((new Date(last).getUTCDay() - weekday + 7) % 7) * DAY_MS;
  }
});
/** @type {(month: number, day: number, weekday: number, name: string) => Holiday} */
const lastWeekdayOnOrBefore = (month, day, weekday, name) => ({
  name,
  on: (year) => {
    const at = Date.UTC(year, month - 1, day);
    return at - ((new Date(at).getUTCDay() - weekday + 7) % 7) * DAY_MS;
  }
});
/** @type {(dates: string[], name: string) => Holiday} */
const dated = (dates, name) => ({
  name,
  on: (year) => {
    const hit = dates.find((date) => date.startsWith(`${year}-`));
    return hit ? Date.parse(`${hit}T00:00:00Z`) : null;
  }
});

const MON = 1;
const THU = 4;
const NEW_YEAR = fixed(1, 1, "New Year's Day");
const CHRISTMAS = fixed(12, 25, "Christmas Day");
const BOXING = fixed(12, 26, "Boxing Day");
const GOOD_FRIDAY = fromEaster(-2, "Good Friday");
const EASTER_MONDAY = fromEaster(1, "Easter Monday");
const ASCENSION = fromEaster(39, "Ascension Day");
const WHIT_MONDAY = fromEaster(50, "Whit Monday");
const LABOUR = fixed(5, 1, "Labour Day");
const ASSUMPTION = fixed(8, 15, "Assumption Day");
const ALL_SAINTS = fixed(11, 1, "All Saints' Day");
const EPIPHANY = fixed(1, 6, "Epiphany");

/** @type {Readonly<Record<string, Holiday[]>>} */
export const COUNTRY_HOLIDAYS = Object.freeze({
  US: [
    NEW_YEAR,
    nthWeekday(5, MON, -1, "Memorial Day"),
    fixed(7, 4, "Independence Day"),
    nthWeekday(9, MON, 1, "Labor Day"),
    nthWeekday(11, THU, 4, "Thanksgiving"),
    fixed(12, 24, "Christmas Eve"),
    CHRISTMAS,
    fixed(12, 31, "New Year's Eve")
  ],
  CA: [
    NEW_YEAR,
    GOOD_FRIDAY,
    lastWeekdayOnOrBefore(5, 24, MON, "Victoria Day"),
    fixed(7, 1, "Canada Day"),
    nthWeekday(9, MON, 1, "Labour Day"),
    nthWeekday(10, MON, 2, "Thanksgiving"),
    CHRISTMAS,
    BOXING
  ],
  GB: [
    NEW_YEAR,
    GOOD_FRIDAY,
    EASTER_MONDAY,
    nthWeekday(5, MON, 1, "Early May bank holiday"),
    nthWeekday(5, MON, -1, "Spring bank holiday"),
    nthWeekday(8, MON, -1, "Summer bank holiday"),
    CHRISTMAS,
    BOXING
  ],
  IE: [
    NEW_YEAR,
    fixed(3, 17, "St Patrick's Day"),
    EASTER_MONDAY,
    nthWeekday(5, MON, 1, "May bank holiday"),
    nthWeekday(6, MON, 1, "June bank holiday"),
    nthWeekday(8, MON, 1, "August bank holiday"),
    nthWeekday(10, MON, -1, "October bank holiday"),
    CHRISTMAS,
    fixed(12, 26, "St Stephen's Day")
  ],
  AU: [
    NEW_YEAR,
    fixed(1, 26, "Australia Day"),
    GOOD_FRIDAY,
    EASTER_MONDAY,
    fixed(4, 25, "Anzac Day"),
    CHRISTMAS,
    BOXING
  ],
  NZ: [
    NEW_YEAR,
    fixed(1, 2, "Day after New Year's Day"),
    fixed(2, 6, "Waitangi Day"),
    GOOD_FRIDAY,
    EASTER_MONDAY,
    fixed(4, 25, "Anzac Day"),
    nthWeekday(6, MON, 1, "King's Birthday"),
    nthWeekday(10, MON, 4, "Labour Day"),
    CHRISTMAS,
    BOXING
  ],
  IN: [
    fixed(1, 26, "Republic Day"),
    fixed(8, 15, "Independence Day"),
    fixed(10, 2, "Gandhi Jayanti"),
    dated(["2026-11-08", "2027-10-29", "2028-10-17"], "Diwali"),
    CHRISTMAS
  ],
  DE: [
    NEW_YEAR,
    GOOD_FRIDAY,
    EASTER_MONDAY,
    fixed(5, 1, "Labour Day"),
    ASCENSION,
    WHIT_MONDAY,
    fixed(10, 3, "German Unity Day"),
    CHRISTMAS,
    fixed(12, 26, "St Stephen's Day")
  ],
  FR: [
    NEW_YEAR,
    EASTER_MONDAY,
    LABOUR,
    fixed(5, 8, "Victory in Europe Day"),
    ASCENSION,
    WHIT_MONDAY,
    fixed(7, 14, "Bastille Day"),
    ASSUMPTION,
    ALL_SAINTS,
    fixed(11, 11, "Armistice Day"),
    CHRISTMAS
  ],
  ES: [
    NEW_YEAR,
    EPIPHANY,
    GOOD_FRIDAY,
    LABOUR,
    ASSUMPTION,
    fixed(10, 12, "National Day"),
    ALL_SAINTS,
    fixed(12, 6, "Constitution Day"),
    fixed(12, 8, "Immaculate Conception"),
    CHRISTMAS
  ],
  IT: [
    NEW_YEAR,
    EPIPHANY,
    EASTER_MONDAY,
    fixed(4, 25, "Liberation Day"),
    LABOUR,
    fixed(6, 2, "Republic Day"),
    ASSUMPTION,
    ALL_SAINTS,
    fixed(12, 8, "Immaculate Conception"),
    CHRISTMAS,
    fixed(12, 26, "St Stephen's Day")
  ],
  NL: [
    NEW_YEAR,
    EASTER_MONDAY,
    {
      name: "King's Day",
      on: (year) => Date.UTC(year, 3, new Date(Date.UTC(year, 3, 27)).getUTCDay() === 0 ? 26 : 27)
    },
    ASCENSION,
    WHIT_MONDAY,
    CHRISTMAS,
    fixed(12, 26, "Second Christmas Day")
  ],
  BR: [
    NEW_YEAR,
    fromEaster(-47, "Carnival"),
    GOOD_FRIDAY,
    fixed(4, 21, "Tiradentes"),
    fixed(5, 1, "Labour Day"),
    fromEaster(60, "Corpus Christi"),
    fixed(9, 7, "Independence Day"),
    fixed(10, 12, "Our Lady of Aparecida"),
    fixed(11, 2, "All Souls' Day"),
    fixed(11, 15, "Republic Day"),
    fixed(11, 20, "Black Consciousness Day"),
    CHRISTMAS
  ],
  MX: [
    NEW_YEAR,
    nthWeekday(2, MON, 1, "Constitution Day"),
    nthWeekday(3, MON, 3, "Benito Juárez's Birthday"),
    fromEaster(-3, "Holy Thursday"),
    GOOD_FRIDAY,
    fixed(5, 1, "Labour Day"),
    fixed(9, 16, "Independence Day"),
    nthWeekday(11, MON, 3, "Revolution Day"),
    CHRISTMAS
  ],
  ZA: [
    NEW_YEAR,
    fixed(3, 21, "Human Rights Day"),
    GOOD_FRIDAY,
    fromEaster(1, "Family Day"),
    fixed(4, 27, "Freedom Day"),
    fixed(5, 1, "Workers' Day"),
    fixed(6, 16, "Youth Day"),
    fixed(8, 9, "National Women's Day"),
    fixed(9, 24, "Heritage Day"),
    fixed(12, 16, "Day of Reconciliation"),
    CHRISTMAS,
    fixed(12, 26, "Day of Goodwill")
  ]
});

const FALLBACK = [CHRISTMAS, NEW_YEAR];

/** @param {number} now
 * @param {string | null | undefined} [regionCode]
 * @returns {{ name: string, date: string }[]} */
export function upcomingHolidays(now, regionCode = "", windowDays = 21) {
  const list = COUNTRY_HOLIDAYS[String(regionCode || "").toUpperCase()] || FALLBACK;
  const start = Math.floor(now / DAY_MS) * DAY_MS;
  const end = start + windowDays * DAY_MS;
  const year = new Date(now).getUTCFullYear();
  return list
    .flatMap((holiday) => [year, year + 1].map((at) => ({ name: holiday.name, at: holiday.on(at) })))
    .filter(
      /** @returns {holiday is { name: string, at: number }} */
      (holiday) => holiday.at !== null && Number.isFinite(holiday.at) && holiday.at >= start && holiday.at <= end
    )
    .sort((a, b) => a.at - b.at)
    .map((holiday) => ({ name: holiday.name, date: new Date(holiday.at).toISOString().slice(0, 10) }));
}
