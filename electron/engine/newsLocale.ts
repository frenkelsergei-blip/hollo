/**
 * Which Google News edition to read: the user's country (from this computer's time zone) in the user's
 * language. Pure, so it can be tested; the caller passes the time zone.
 */
const ZONE_COUNTRY: Array<[RegExp, string]> = [
  [/^Asia\/(Jerusalem|Tel_Aviv)$/, 'IL'],
  [/^Europe\/London$/, 'GB'],
  [/^Europe\/(Berlin|Busingen)$/, 'DE'],
  [/^Europe\/Paris$/, 'FR'],
  [/^Europe\/Madrid$/, 'ES'],
  [/^Europe\/Rome$/, 'IT'],
  [/^Europe\/Amsterdam$/, 'NL'],
  [/^Europe\/Moscow$/, 'RU'],
  [/^Europe\/(Kiev|Kyiv)$/, 'UA'],
  [/^Australia\//, 'AU'],
  [/^America\/Toronto$|^America\/Vancouver$/, 'CA'],
  [/^Asia\/(Kolkata|Calcutta)$/, 'IN'],
  [/^America\//, 'US'],
];

export function countryFromTimeZone(tz: string | undefined): string {
  for (const [re, cc] of ZONE_COUNTRY) if (tz && re.test(tz)) return cc;
  return 'US';
}

/** "hl=…&gl=…&ceid=…" for the edition. Hebrew is the Israeli edition wherever you are. */
export function googleNewsLocale(lang: string, country: string): string {
  if (lang === 'he') return 'hl=he&gl=IL&ceid=IL:he';
  const cc = (country || 'US').toUpperCase();
  return `hl=en-${cc}&gl=${cc}&ceid=${cc}:en`;
}

export function localNewsCountry(): string {
  try {
    return countryFromTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return 'US';
  }
}

const HOME_CURRENCY: Record<string, [code: string, symbol: string]> = {
  IL: ['ILS', '₪'], US: ['USD', '$'], GB: ['GBP', '£'], AU: ['AUD', 'A$'], CA: ['CAD', 'C$'], IN: ['INR', '₹'],
  DE: ['EUR', '€'], FR: ['EUR', '€'], ES: ['EUR', '€'], IT: ['EUR', '€'], NL: ['EUR', '€'],
};

/** The exchange rates worth showing in a country: two big currencies, priced in its own. */
export function homeRates(country: string): { currency: string; symbol: string; from: string[] } {
  const [currency, symbol] = HOME_CURRENCY[country] ?? HOME_CURRENCY.US;
  return { currency, symbol, from: ['USD', 'EUR', 'GBP'].filter((c) => c !== currency).slice(0, 2) };
}
