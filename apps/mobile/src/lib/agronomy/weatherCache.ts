/**
 * Last-known weather, kept so the offline agronomy engine has real numbers to
 * compute from.
 *
 * Nothing is synthesised here. If the device has never had a successful
 * forecast for a location, there is no cache entry, and the offline engine
 * says so rather than producing a figure.
 */

// Stored in the app's existing SQLite database rather than through a new
// storage dependency.
import { getDatabase } from '../db/sqlite';

export interface CachedDay {
  date: string;
  et0_mm: number;
  rain_mm: number;
  temp_max: number;
  temp_min: number;
}

export interface CachedWeather {
  lat: number;
  lon: number;
  location_name: string | null;
  cached_at: string;
  days: CachedDay[];
  /** Annual climate normals, when the forecast response carried them. */
  annual_rain_mm: number | null;
}

/** Round coordinates so nearby requests share one cache entry (~1 km). */
function keyFor(lat: number, lon: number): string {
  return `${lat.toFixed(2)}_${lon.toFixed(2)}`;
}

export async function saveWeather(entry: CachedWeather): Promise<void> {
  try {
    const db = await getDatabase();
    await db.runAsync(
      `INSERT INTO weather_cache (location_key, payload, cached_at)
       VALUES (?, ?, ?)
       ON CONFLICT(location_key) DO UPDATE SET payload = excluded.payload, cached_at = excluded.cached_at`,
      [keyFor(entry.lat, entry.lon), JSON.stringify(entry), entry.cached_at]
    );
  } catch {
    // A cache write failing must never break the request that just succeeded.
  }
}

export async function loadWeather(lat: number, lon: number): Promise<CachedWeather | null> {
  try {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM weather_cache WHERE location_key = ?',
      [keyFor(lat, lon)]
    );
    if (!row?.payload) return null;
    const parsed = JSON.parse(row.payload) as CachedWeather;
    return parsed?.days?.length ? parsed : null;
  } catch {
    return null;
  }
}

/** How old the cached data is, for labelling an estimate honestly. */
export function cacheAgeDays(entry: CachedWeather): number {
  const ms = Date.now() - new Date(entry.cached_at).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}
