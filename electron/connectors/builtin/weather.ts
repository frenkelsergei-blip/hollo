import { HolloConnector } from '../types';
import { getStore } from '../../store';

const WMO_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Heavy thunderstorm with hail',
};

interface ResolvedLocation {
  name: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;
  fallbackNote?: string;
}

async function tryOpenMeteoGeocode(query: string): Promise<ResolvedLocation | null> {
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=3&language=en&format=json`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    };
    const first = data.results?.[0];
    if (!first) return null;
    return {
      name: first.name,
      country: first.country,
      latitude: first.latitude,
      longitude: first.longitude,
      timezone: first.timezone || 'auto',
    };
  } catch {
    return null;
  }
}

async function tryPhotonFuzzyGeocode(query: string): Promise<ResolvedLocation | null> {
  try {
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1`,
      {
        headers: { 'User-Agent': 'Hollo-Personal-Assistant/1.0' },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: { name?: string; city?: string; country?: string };
      }>;
    };
    const feat = data.features?.[0];
    const coords = feat?.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;
    return {
      name: feat.properties?.name || feat.properties?.city || query,
      country: feat.properties?.country,
      latitude: coords[1],
      longitude: coords[0],
      timezone: 'auto',
    };
  } catch {
    return null;
  }
}

async function tryNominatimGeocode(query: string): Promise<ResolvedLocation | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`,
      {
        headers: { 'User-Agent': 'Hollo-Personal-Assistant/1.0' },
        signal: AbortSignal.timeout(4500),
      }
    );
    if (!res.ok) return null;
    const list = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    const first = list?.[0];
    const lat = Number(first?.lat);
    const lon = Number(first?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const shortName = (first?.display_name || query).split(',').slice(0, 2).join(',').trim();
    return { name: shortName, latitude: lat, longitude: lon, timezone: 'auto' };
  } catch {
    return null;
  }
}

async function tryIpGeolocation(): Promise<ResolvedLocation | null> {
  // 1. GeoJS (fast, HTTPS, reliable, no strict rate limits)
  try {
    const res = await fetch('https://get.geojs.io/v1/ip/geo.json', {
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const d = (await res.json()) as {
        city?: string;
        country?: string;
        latitude?: string | number;
        longitude?: string | number;
        timezone?: string;
      };
      const lat = Number(d.latitude);
      const lon = Number(d.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        return {
          name: d.city || 'Current Location',
          country: d.country,
          latitude: lat,
          longitude: lon,
          timezone: d.timezone || 'auto',
        };
      }
    }
  } catch {
    // next fallback
  }

  // 2. ipwho.is (HTTPS, free)
  try {
    const res = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const d = (await res.json()) as {
        success?: boolean;
        city?: string;
        country?: string;
        latitude?: number;
        longitude?: number;
        timezone?: { id?: string };
      };
      if (d.success !== false && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
        return {
          name: d.city || 'Current Location',
          country: d.country,
          latitude: d.latitude,
          longitude: d.longitude,
          timezone: d.timezone?.id || 'auto',
        };
      }
    }
  } catch {
    // next fallback
  }

  // 3. ipapi.co
  try {
    const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const d = (await res.json()) as {
        city?: string;
        country_name?: string;
        latitude?: number;
        longitude?: number;
        timezone?: string;
      };
      if (typeof d.latitude === 'number' && typeof d.longitude === 'number') {
        return {
          name: d.city || 'Current Location',
          country: d.country_name,
          latitude: d.latitude,
          longitude: d.longitude,
          timezone: d.timezone || 'auto',
        };
      }
    }
  } catch {
    // ignore
  }

  return null;
}

function profileCity(): string {
  try {
    return String(getStore().getState().profile?.city || '').trim();
  } catch {
    return '';
  }
}

async function resolveLocation(cityQuery?: string): Promise<ResolvedLocation> {
  const raw = (cityQuery || '').trim().replace(/[?,!]+$/g, '').trim();

  if (raw) {
    // Build smart query variants (full string, without trailing country, first 2 words)
    const variants = new Set<string>([raw]);
    const withoutCountry = raw.replace(/[\s,]+(israel|usa|united states|uk|germany|france|spain|italy)$/i, '').trim();
    if (withoutCountry && withoutCountry !== raw) variants.add(withoutCountry);
    const words = withoutCountry.split(/\s+/);
    if (words.length >= 2) {
      // Handle common vowel transliteration typos (e.g. yoshai -> yishai)
      variants.add(withoutCountry.replace(/yoshai/i, 'Yishai'));
      variants.add(words.slice(0, 2).join(' '));
    }

    for (const v of variants) {
      const hit = await tryOpenMeteoGeocode(v);
      if (hit) return hit;
    }

    for (const v of variants) {
      const fuzzy = await tryPhotonFuzzyGeocode(v);
      if (fuzzy) return fuzzy;
    }

    const nom = await tryNominatimGeocode(raw);
    if (nom) return nom;

    // Last resort: use IP location and mention we couldn't match exact spelling
    const ipFallback = await tryIpGeolocation();
    if (ipFallback) {
      return {
        ...ipFallback,
        fallbackNote: `Could not match exact spelling "${raw}" — showing nearby weather for ${ipFallback.name}`,
      };
    }
  }

  const ipLoc = await tryIpGeolocation();
  if (ipLoc) return ipLoc;

  throw new Error('Could not determine location — set your default city in Connections -> Live Weather');
}

export const weatherConnector: HolloConnector = {
  id: 'weather',
  name: 'Live Weather (Open-Meteo)',
  category: 'productivity',
  description: 'Real-time local weather, temperature, wind, and 3-day forecast (today + tomorrow) via Open-Meteo — no API key required.',
  configSchema: [
    { key: 'defaultCity', label: 'Default City (Optional — auto-detects if blank)', type: 'text', placeholder: 'e.g. Lisbon, Toronto, Haifa' },
    { key: 'units', label: 'Temperature Units', type: 'select', options: ['celsius', 'fahrenheit'] },
  ],
  actions: [
    {
      name: 'get_weather', permission: 'read',
      description: 'Fetch live current weather, today forecast, and tomorrow forecast',
      paramsSchema: { city: 'string?' },
    },
  ],
  async healthCheck(config) {
    const city = String(config.defaultCity || '').trim();
    return {
      status: 'online',
      detail: city ? `Live Open-Meteo (${city})` : 'Live Open-Meteo (Auto-location)',
    };
  },
  async execute(action, params, config) {
    if (action !== 'get_weather') {
      return { ok: false, summary: `Unknown weather action: ${action}` };
    }

    try {
      // no city asked: the connector's default city, then your profile city, and only then a guess from
      // the internet address (in Israel that is usually Tel Aviv, wherever you are)
      const city = String(params.city || config.defaultCity || profileCity() || '').trim();
      const units = String(config.units || 'celsius') === 'fahrenheit' ? 'fahrenheit' : 'celsius';
      const unitSym = units === 'fahrenheit' ? '°F' : '°C';
      const loc = await resolveLocation(city);

      const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation,snowfall,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&temperature_unit=${units}&timezone=${encodeURIComponent(
        loc.timezone
      )}&forecast_days=3`;

      const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
      if (!res.ok) {
        return { ok: false, summary: `Weather API HTTP ${res.status}`, error: `HTTP ${res.status}` };
      }

      const data = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          apparent_temperature?: number;
          relative_humidity_2m?: number;
          weather_code?: number;
          wind_speed_10m?: number;
          /** what fell in the last 15 minutes (mm of water / cm of snow): is it raining right now */
          precipitation?: number;
          snowfall?: number;
          is_day?: number;
        };
        daily?: {
          time?: string[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
          weather_code?: number[];
        };
      };

      const cur = data.current || {};
      const daily = data.daily || {};
      const place = loc.country ? `${loc.name}, ${loc.country}` : loc.name;
      const curCond = WMO_CODES[cur.weather_code ?? -1] || 'Clear';

      const formatDay = (idx: number, label: string) => {
        const dt = daily.time?.[idx] || '';
        const hi = daily.temperature_2m_max?.[idx];
        const lo = daily.temperature_2m_min?.[idx];
        const rain = daily.precipitation_probability_max?.[idx] ?? 0;
        const cond = WMO_CODES[daily.weather_code?.[idx] ?? -1] || 'Clear';
        return `${label} (${dt}): ${cond}, High ${hi}${unitSym} / Low ${lo}${unitSym}, Rain chance ${rain}%`;
      };

      const parts = [
        loc.fallbackNote ? `Note: ${loc.fallbackNote}.` : '',
        `Location: ${place}.`,
        `Current: ${cur.temperature_2m}${unitSym} (${curCond}), feels like ${cur.apparent_temperature}${unitSym}, humidity ${cur.relative_humidity_2m}%, wind ${cur.wind_speed_10m} km/h.`,
        formatDay(0, 'Today'),
        daily.time && daily.time.length > 1 ? formatDay(1, 'Tomorrow') : '',
        daily.time && daily.time.length > 2 ? formatDay(2, 'Day After Tomorrow') : '',
      ].filter(Boolean);

      const summary = parts.join(' | ');

      return {
        ok: true,
        summary,
        data: {
          location: place,
          current: {
            temperature: cur.temperature_2m,
            feelsLike: cur.apparent_temperature,
            humidity: cur.relative_humidity_2m,
            windKmh: cur.wind_speed_10m,
            condition: curCond,
            // for the weather around the companion: only what is falling now counts, not the day's forecast
            code: cur.weather_code,
            precipMm: cur.precipitation,
            snowCm: cur.snowfall,
            isDay: cur.is_day == null ? undefined : cur.is_day === 1,
          },
          latitude: loc.latitude,
          daily: (daily.time || []).map((date, idx) => ({
            date,
            condition: WMO_CODES[daily.weather_code?.[idx] ?? -1] || 'Clear',
            high: daily.temperature_2m_max?.[idx],
            low: daily.temperature_2m_min?.[idx],
            rainChance: daily.precipitation_probability_max?.[idx] ?? 0,
          })),
          unit: unitSym,
        },
      };
    } catch (err) {
      return {
        ok: false,
        summary: 'Unable to fetch live weather',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
