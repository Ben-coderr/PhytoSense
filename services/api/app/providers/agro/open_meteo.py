import datetime
import logging
from typing import Dict, Any, List, Optional

import httpx

logger = logging.getLogger("phytosense.agro.open_meteo")


class WeatherUnavailable(Exception):
    """
    Raised when no real weather could be retrieved.

    This exists so the API can report that it does not know, which is the
    honest answer. The provider previously answered with a week of weather
    synthesised from latitude alone -- a fixed temperature, rain every fourth
    day, a fixed ET0 -- labelled "climate-normals-fallback" and otherwise
    indistinguishable from measured data downstream. Every agronomy figure the
    app showed was then computed from numbers nobody had measured.
    """


class OpenMeteoProvider:
    """
    Open-Meteo agro-meteorological provider (free, no key required).

    Daily FAO-56 reference evapotranspiration (ET0), temperatures,
    precipitation and soil conditions, plus real trailing-year rainfall from
    the archive endpoint.
    """

    BASE_URL = "https://api.open-meteo.com/v1/forecast"
    ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"

    def __init__(self) -> None:
        # Trailing-year rainfall changes slowly; one lookup per location per
        # process is plenty, and it keeps the archive call off the hot path.
        self._annual_rain_cache: Dict[tuple, Optional[float]] = {}

    async def get_agro_weather(self, lat: float, lon: float, days: int = 7) -> Dict[str, Any]:
        params = {
            "latitude": lat,
            "longitude": lon,
            "daily": [
                "temperature_2m_max",
                "temperature_2m_min",
                "temperature_2m_mean",
                "precipitation_sum",
                "et0_fao_evapotranspiration"
            ],
            "hourly": [
                "soil_temperature_0cm",
                "soil_moisture_0_to_1cm"
            ],
            "timezone": "auto",
            "forecast_days": min(max(days, 1), 14)
        }

        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(self.BASE_URL, params=params)
                if resp.status_code != 200:
                    raise WeatherUnavailable(
                        f"Open-Meteo returned HTTP {resp.status_code}"
                    )
                data = resp.json()
        except WeatherUnavailable:
            raise
        except Exception as e:
            raise WeatherUnavailable(f"Open-Meteo request failed: {e}") from e

        annual_rain = await self._get_annual_rain(lat, lon)
        return self._parse_response(data, lat, lon, annual_rain)

    async def _get_annual_rain(self, lat: float, lon: float) -> Optional[float]:
        """
        Measured precipitation over the trailing 365 days, from Open-Meteo's
        archive. Returns None if it cannot be retrieved -- the suitability
        calculation then leaves rainfall out instead of scoring a guess.

        This replaces `total_rain * 52 * 0.4 + 350`, which turned one week of
        forecast into an "annual" figure and was displayed to the user as
        mm/an next to the crop's documented range.
        """
        key = (round(lat, 2), round(lon, 2))
        if key in self._annual_rain_cache:
            return self._annual_rain_cache[key]

        end = datetime.date.today() - datetime.timedelta(days=6)  # archive lag
        start = end - datetime.timedelta(days=364)
        params = {
            "latitude": lat,
            "longitude": lon,
            "start_date": start.isoformat(),
            "end_date": end.isoformat(),
            "daily": "precipitation_sum",
            "timezone": "auto",
        }

        result: Optional[float] = None
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(self.ARCHIVE_URL, params=params)
                if resp.status_code == 200:
                    values = [
                        v
                        for v in (resp.json().get("daily", {}).get("precipitation_sum") or [])
                        if v is not None
                    ]
                    # Only trust a reasonably complete year.
                    if len(values) >= 300:
                        result = round(sum(values), 1)
                    else:
                        logger.warning(
                            "Archive returned only %d days for %s; annual rainfall omitted",
                            len(values), key,
                        )
                else:
                    logger.warning("Archive returned HTTP %s for %s", resp.status_code, key)
        except Exception as e:
            logger.warning("Archive request failed for %s: %s", key, e)

        self._annual_rain_cache[key] = result
        return result

    def _parse_response(
        self,
        data: Dict[str, Any],
        lat: float,
        lon: float,
        annual_rain: Optional[float] = None,
    ) -> Dict[str, Any]:
        daily = data.get("daily", {})
        dates = daily.get("time", [])
        t_max = daily.get("temperature_2m_max", [])
        t_min = daily.get("temperature_2m_min", [])
        t_mean = daily.get("temperature_2m_mean", [])
        rain = daily.get("precipitation_sum", [])
        et0 = daily.get("et0_fao_evapotranspiration", [])

        # Hourly soil averages
        hourly = data.get("hourly", {})
        soil_temps = hourly.get("soil_temperature_0cm", [])
        soil_moistures = hourly.get("soil_moisture_0_to_1cm", [])

        avg_soil_temp = (
            sum(soil_temps) / len(soil_temps) if soil_temps else (sum(t_mean) / len(t_mean) if t_mean else 18.0)
        )
        avg_soil_moisture = (
            sum(soil_moistures) / len(soil_moistures) if soil_moistures else 0.22
        )

        # A day missing any field is dropped rather than padded with a stand-in
        # value (it used to default to 22 degrees, 12 degrees, 3.5 mm of ET0).
        days_list = []
        for i in range(len(dates)):
            if i >= min(len(t_max), len(t_min), len(t_mean), len(rain), len(et0)):
                break
            if any(v is None for v in (t_max[i], t_min[i], t_mean[i], rain[i], et0[i])):
                continue
            days_list.append({
                "date": dates[i],
                "temp_max": t_max[i],
                "temp_min": t_min[i],
                "temp_mean": t_mean[i],
                "rain_mm": rain[i],
                "et0_mm": et0[i],
            })

        if not days_list:
            raise WeatherUnavailable("Open-Meteo returned no complete forecast days")

        t_max = [d["temp_max"] for d in days_list]
        t_min = [d["temp_min"] for d in days_list]
        t_mean = [d["temp_mean"] for d in days_list]
        rain = [d["rain_mm"] for d in days_list]
        et0 = [d["et0_mm"] for d in days_list]

        overall_min = min(t_min) if t_min else 10.0
        overall_max = max(t_max) if t_max else 25.0
        overall_mean = sum(t_mean) / len(t_mean) if t_mean else 17.5
        total_rain = sum(rain) if rain else 0.0
        total_et0 = sum(et0) if et0 else 24.5

        return {
            "source": "open-meteo",
            "lat": lat,
            "lon": lon,
            "elevation": data.get("elevation", 0),
            "current_soil_temp_c": round(avg_soil_temp, 1),
            "current_soil_moisture_m3m3": round(avg_soil_moisture, 3),
            "forecast": days_list,
            "summary_7d": {
                "t_min": round(overall_min, 1),
                "t_max": round(overall_max, 1),
                "t_mean": round(overall_mean, 1),
                "rain_sum_mm": round(total_rain, 1),
                "et0_sum_mm": round(total_et0, 1),
                # Measured over the trailing 365 days, or None when the
                # archive could not be reached. Never extrapolated.
                "annual_rain_mm": annual_rain,
            },
        }
