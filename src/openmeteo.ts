// Thin, read-only client for two public Open-Meteo endpoints. No API key: the
// free tier is keyless for non-commercial use, so there is no secret to leak.
import { z } from "zod";

const GEO_URL = process.env.OPEN_METEO_GEO_URL ?? "https://geocoding-api.open-meteo.com/v1/search";
const ARCHIVE_URL = process.env.OPEN_METEO_ARCHIVE_URL ?? "https://archive-api.open-meteo.com/v1/archive";
const TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS ?? 8000);

/** An error we can show to the model as-is: no stack, no URLs with internals. */
export class UpstreamError extends Error {}

// ---- Response schemas: never trust upstream JSON blindly -------------------
const GeoResult = z.object({
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  country: z.string().optional(),
  country_code: z.string().optional(),
  admin1: z.string().optional(),
  admin2: z.string().optional(),
  timezone: z.string().optional(),
  population: z.number().optional(),
});
const GeoResponse = z.object({ results: z.array(GeoResult).optional() });

const nums = z.array(z.number().nullable());
const ArchiveResponse = z.object({
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  daily: z.object({
    time: z.array(z.string()),
    precipitation_sum: nums,
    rain_sum: nums,
    wind_speed_10m_max: nums,
    wind_gusts_10m_max: nums,
    temperature_2m_max: nums,
    weather_code: nums,
  }),
});

// ---- One GET with a timeout, one retry on 5xx/network, and schema checks ----
async function getJson<T>(url: URL, schema: z.ZodType<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "kavach-weather-mcp/1.0 (course demo)" },
      });
      if (res.status >= 500 && attempt === 1) continue; // transient: retry once
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const reason = (body as { reason?: string } | null)?.reason;
        throw new UpstreamError(`Open-Meteo returned ${res.status}${reason ? `: ${reason}` : ""}`);
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new UpstreamError("Open-Meteo sent a response in an unexpected shape");
      return parsed.data;
    } catch (err) {
      if (err instanceof UpstreamError) throw err;
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      if (!timedOut && attempt === 1) continue; // network blip: retry once
      throw new UpstreamError(
        timedOut ? `Open-Meteo did not answer within ${TIMEOUT_MS} ms` : "Could not reach Open-Meteo (network error)",
      );
    }
  }
}

export async function findPlace(name: string, countryCode: string | undefined, count: number) {
  const url = new URL(GEO_URL);
  url.searchParams.set("name", name);
  url.searchParams.set("count", String(count));
  url.searchParams.set("language", "en");
  if (countryCode) url.searchParams.set("countryCode", countryCode);
  const data = await getJson(url, GeoResponse);
  return (data.results ?? []).map((r) => ({
    name: r.name,
    district: r.admin2,
    state: r.admin1,
    country: r.country,
    latitude: r.latitude,
    longitude: r.longitude,
    timezone: r.timezone,
  }));
}

// WMO weather codes, the ones that matter for claims.
const WMO: Record<number, string> = {
  0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
  45: "Fog", 48: "Depositing rime fog",
  51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle",
  61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
  71: "Slight snow", 73: "Snow", 75: "Heavy snow",
  80: "Slight rain showers", 81: "Rain showers", 82: "Violent rain showers",
  95: "Thunderstorm", 96: "Thunderstorm with slight hail", 99: "Thunderstorm with heavy hail",
};

export async function weatherOnDate(latitude: number, longitude: number, date: string, timezone: string) {
  const url = new URL(ARCHIVE_URL);
  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("start_date", date);
  url.searchParams.set("end_date", date);
  url.searchParams.set(
    "daily",
    "precipitation_sum,rain_sum,wind_speed_10m_max,wind_gusts_10m_max,temperature_2m_max,weather_code",
  );
  url.searchParams.set("timezone", timezone);
  const { daily, ...meta } = await getJson(url, ArchiveResponse);
  const code = daily.weather_code[0] ?? null;
  const day = {
    date: daily.time[0] ?? date,
    timezone: meta.timezone,
    grid_point: { latitude: meta.latitude, longitude: meta.longitude },
    precipitation_mm: daily.precipitation_sum[0] ?? null,
    rain_mm: daily.rain_sum[0] ?? null,
    max_wind_kmh: daily.wind_speed_10m_max[0] ?? null,
    max_gust_kmh: daily.wind_gusts_10m_max[0] ?? null,
    max_temp_c: daily.temperature_2m_max[0] ?? null,
    weather_code: code,
    conditions: code === null ? null : (WMO[code] ?? `WMO code ${code}`),
    source: ARCHIVE_URL.includes("open-meteo.com")
      ? "Open-Meteo Historical Weather API (reanalysis, about 9 km grid)"
      : `OFFLINE SAMPLE from ${new URL(ARCHIVE_URL).host}: not real observations`,
  };
  if (day.precipitation_mm === null && day.max_wind_kmh === null) {
    throw new UpstreamError(`No data for ${date} yet. The archive runs a few days behind; try an older date.`);
  }
  return day;
}
