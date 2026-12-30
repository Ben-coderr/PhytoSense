"""
Regression tests for fabricated output.

The app reports on medicinal plants, pregnancy contraindications and glycaemic
support, so a confident guess is worse than an error. Every test here pins
behaviour that was previously wrong: asked about "Plastic chair", the API
returned compounds, similar plants and therapeutic activities.
"""

import asyncio

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.providers.base import CapabilityNotSupported
from app.providers.llm.rule_based import RuleBasedLLMProvider

client = TestClient(app)


# --- The rulebase must decline what it cannot derive ------------------------

def test_rulebase_refuses_literature_research():
    provider = RuleBasedLLMProvider()
    for task in ("research_compounds", "research_synthesis"):
        with pytest.raises(CapabilityNotSupported):
            asyncio.run(provider.call({"task": task, "scientific_name": "Plastic chair"}))


def test_rulebase_reports_insufficient_data_without_compounds():
    provider = RuleBasedLLMProvider()
    result = asyncio.run(
        provider.call({"task": "predict", "scientific_name": "Plastic chair", "compounds": []})
    )
    assert result.sufficient_data is False
    assert result.predicted_activities == []
    assert result.based_on_compounds == []


def test_rulebase_prediction_cites_the_compounds_it_used():
    provider = RuleBasedLLMProvider()
    result = asyncio.run(
        provider.call(
            {"task": "predict", "scientific_name": "Thymus sp.", "compounds": ["huile essentielle"]}
        )
    )
    assert result.sufficient_data is True
    assert result.based_on_compounds == ["huile essentielle"]
    # Must be marked as a chemical-class inference, not a measured result.
    assert "classe" in result.reasoning.lower()


def test_declining_a_task_does_not_trip_the_breaker():
    """
    A refused research call must not disable the prediction path. Before
    CapabilityNotSupported existed, three refusals would open the rulebase's
    circuit breaker and take prediction down with it.
    """
    from app.providers.breaker import CircuitBreaker
    from app.providers.quota import QuotaTracker
    from app.providers.router import ProviderRouter, Slot
    from app.providers.base import AllProvidersFailed

    slot = Slot(
        provider=RuleBasedLLMProvider(),
        breaker=CircuitBreaker(fail_threshold=1),
        quota=QuotaTracker(),
    )
    router = ProviderRouter(capability="llm", slots=[slot])

    async def scenario():
        for _ in range(3):
            with pytest.raises(AllProvidersFailed):
                await router.run({"task": "research_compounds", "scientific_name": "X"})
        assert slot.breaker.state == "closed"
        assert slot.ewma_ok == 1.0
        # Prediction still works after the refusals.
        res = await router.run(
            {"task": "predict", "scientific_name": "Y", "compounds": ["tanin"]}
        )
        assert res.value.sufficient_data is True

    asyncio.run(scenario())


# --- Endpoints must say "unavailable", never improvise ----------------------

def test_research_endpoint_refuses_without_ai_provider():
    res = client.post("/v1/research", json={"scientific_name": "Plastic chair"})
    # 503 when unconfigured; if a key is present the model must still answer
    # about a real plant rather than fabricate for a non-plant.
    if res.status_code == 503:
        detail = res.json()["detail"]
        assert detail["requires_api_key"] is True
        assert "AI provider" in detail["message"]
    else:
        assert res.status_code == 200


def test_identify_without_vision_provider_is_unavailable_not_invented():
    import base64

    res = client.post(
        "/v1/identify",
        json={"image_base64": base64.b64encode(b"not a real image").decode()},
    )
    assert res.status_code in (404, 503)
    if res.status_code == 503:
        assert res.json()["detail"]["error"] == "identification_unavailable"


# --- Search must return nothing rather than something plausible -------------

@pytest.mark.parametrize("query", ["xyzzy", "table", "de la plante", "qqqqqq"])
def test_search_returns_no_match_for_nonsense(query):
    res = client.get("/v1/plants/search", params={"q": query})
    assert res.status_code == 200
    data = res.json()
    assert data["found_local"] is False, f"{query!r} should not match a plant"
    assert data["results"] == []


@pytest.mark.parametrize(
    "query,expected",
    [("thymus", "thymus"), ("Nigela sativa", "nigella"), ("romarin", "rosmarinus")],
)
def test_search_still_finds_real_plants(query, expected):
    """Strictness must not have broken legitimate search, including typos."""
    res = client.get("/v1/plants/search", params={"q": query})
    data = res.json()
    assert data["found_local"] is True, f"{query!r} should match"
    assert any(expected in r["scientific_name"].lower() for r in data["results"])


def test_prediction_endpoint_flags_plants_without_chemistry():
    """Every plant must either predict from real compounds or declare the gap."""
    listing = client.get("/v1/plants", params={"limit": 100}).json()
    checked = 0
    for item in listing["items"]:
        res = client.get(f"/v1/plants/{item['id']}/predict")
        assert res.status_code == 200
        body = res.json()
        if body["sufficient_data"]:
            assert body["predicted_activities"]
            assert body["based_on_compounds"], "a prediction must cite its compounds"
        else:
            assert body["predicted_activities"] == []
        checked += 1
    assert checked > 50


# ---------------------------------------------------------------------------
# Agronomy: no synthesised weather, no assumed soil measurements
# ---------------------------------------------------------------------------

def test_weather_unavailable_returns_503_not_invented_numbers(monkeypatch):
    """
    When Open-Meteo cannot be reached the endpoints must say so.

    The provider used to answer with a week of weather derived from the
    latitude -- a fixed temperature, rain every fourth day, a fixed ET0 -- and
    every downstream figure was computed from it without any marker.
    """
    from app.providers.agro.open_meteo import WeatherUnavailable
    from app.services.cultivation_service import cultivation_service

    async def _unavailable(*args, **kwargs):
        raise WeatherUnavailable("network down")

    monkeypatch.setattr(
        cultivation_service.weather_provider, "get_agro_weather", _unavailable
    )

    for call in (
        lambda: client.post(
            "/v1/cultivation/suitability",
            json={"lat": 36.75, "lon": 3.06, "scientific_name": "Thymus vulgaris"},
        ),
        lambda: client.get(
            "/v1/cultivation/irrigation?lat=36.75&lon=3.06&scientific_name=Thymus%20vulgaris"
        ),
        lambda: client.get(
            "/v1/cultivation/calendar?lat=36.75&lon=3.06&scientific_name=Thymus%20vulgaris"
        ),
    ):
        res = call()
        assert res.status_code == 503, res.text
        assert res.json()["detail"]["error"] == "weather_unavailable"


def test_no_synthesised_weather_fallback_exists():
    """The latitude-derived weather generator must stay deleted."""
    from app.providers.agro import open_meteo

    assert not hasattr(open_meteo.OpenMeteoProvider, "_fallback_agro_weather")


def test_soil_ph_is_not_assumed(monkeypatch):
    """
    Soil pH must only be scored when measured. It used to default to 7.2 and be
    returned as `current_val`, indistinguishable from a real soil test.
    """
    from app.services.cultivation_service import cultivation_service

    async def _weather(*args, **kwargs):
        return {
            "source": "test",
            "lat": 36.75,
            "lon": 3.06,
            "current_soil_temp_c": 14.0,
            "current_soil_moisture_m3m3": 0.2,
            "forecast": [],
            "summary_7d": {
                "t_min": 9.0, "t_max": 20.0, "t_mean": 14.5,
                "rain_sum_mm": 5.0, "et0_sum_mm": 12.0,
                "annual_rain_mm": None,
            },
        }

    monkeypatch.setattr(cultivation_service.weather_provider, "get_agro_weather", _weather)

    res = client.post(
        "/v1/cultivation/suitability",
        json={"lat": 36.75, "lon": 3.06, "scientific_name": "Thymus vulgaris"},
    )
    assert res.status_code == 200
    body = res.json()
    assert "soil_ph" not in body["factors"]
    assert "soil_ph" in body["not_assessed"]
    # Rainfall was unavailable too, so it must not be scored either.
    assert "precipitation" not in body["factors"]
    assert "precipitation" in body["not_assessed"]

    # With a measurement supplied, it is scored and marked as measured.
    res2 = client.post(
        "/v1/cultivation/suitability",
        json={"lat": 36.75, "lon": 3.06, "scientific_name": "Thymus vulgaris", "soil_ph": 7.8},
    )
    assert res2.status_code == 200
    factors = res2.json()["factors"]
    assert factors["soil_ph"]["current_val"] == 7.8
    assert factors["soil_ph"]["measured"] is True


def test_annual_rainfall_is_measured_not_extrapolated():
    """
    Annual rainfall must come from the archive, never from a week of forecast.
    The old proxy was `week_total * 52 * 0.4 + 350`.
    """
    from pathlib import Path

    src = Path(__file__).resolve().parents[1] / "app" / "providers" / "agro" / "open_meteo.py"
    text = src.read_text(encoding="utf-8")
    assert "* 52.0 * 0.4" not in text
    assert "estimated_annual_rain_mm" not in text
    assert "ARCHIVE_URL" in text


# ---------------------------------------------------------------------------
# The mobile bundle must carry the real catalogue, not a parallel invented one
# ---------------------------------------------------------------------------

def test_mobile_seed_matches_curated_catalogue():
    """
    The offline mobile engine scores this exported seed. If it drifts from the
    database, the app ships different answers offline than online.
    """
    import json
    from pathlib import Path

    from app.db import repository as repo

    seed_path = (
        Path(__file__).resolve().parents[3]
        / "apps" / "mobile" / "src" / "lib" / "db" / "plants_seed.json"
    )
    if not seed_path.exists():
        import pytest

        pytest.skip("mobile seed not exported in this checkout")

    seed = json.loads(seed_path.read_text(encoding="utf-8"))
    catalogue = repo.all_plants_with_context()

    assert len(seed) == len(catalogue)
    by_id = {p["id"]: p for p in catalogue}
    for entry in seed:
        plant = by_id[entry["id"]]
        assert entry["accepted_name"] == plant["scientific_name"]
        assert len(entry["activities"]) == len(plant["activities"])
        assert len(entry["safety_flags"]) == len(plant["safety_flags"])


# ---------------------------------------------------------------------------
# Every therapeutic surface carries a disclaimer, in the language asked for
# ---------------------------------------------------------------------------

def test_therapeutic_surfaces_carry_a_disclaimer_in_each_language():
    """
    The catalogue is built from academic phytochemistry studies and holds no
    doses. A ranked list of plants for a health need must say so, in the
    language the UI is using -- only /v1/diagnose used to carry any disclaimer
    at all, and only in French.
    """
    for lang in ("fr", "en", "ar"):
        rec = client.post(
            "/v1/recommend", json={"needs": ["skin.acne"], "limit": 1, "lang": lang}
        )
        assert rec.status_code == 200
        assert rec.json()["disclaimer"].strip()

        monograph = client.get(f"/v1/plants/1?lang={lang}")
        assert monograph.status_code == 200
        assert monograph.json()["disclaimer"].strip()

        diag = client.post(
            "/v1/diagnose",
            json={"symptoms": ["white_spots"], "language": lang},
        )
        assert diag.status_code == 200
        assert diag.json()["disclaimer"].strip()

    # The three languages must actually differ, i.e. not silently fall back.
    texts = {
        lang: client.post(
            "/v1/recommend", json={"needs": ["skin.acne"], "limit": 1, "lang": lang}
        ).json()["disclaimer"]
        for lang in ("fr", "en", "ar")
    }
    assert len(set(texts.values())) == 3


def test_diagnosis_content_is_localised():
    """
    Descriptions, treatments and prevention used to come back in French
    whatever the requested language, so the English and Arabic UIs showed
    French prose in the middle of their own text.
    """
    bodies = {}
    for lang in ("fr", "en", "ar"):
        res = client.post(
            "/v1/diagnose",
            json={"symptoms": ["white_spots", "powdery_coating"], "language": lang},
        )
        assert res.status_code == 200
        top = res.json()["results"][0]
        bodies[lang] = (top["description"], tuple(top["organic_treatment"]), top["prevention"])

    assert len({b[0] for b in bodies.values()}) == 3
    assert len({b[1] for b in bodies.values()}) == 3
    assert len({b[2] for b in bodies.values()}) == 3
    # Arabic must actually be Arabic script.
    assert any("\u0600" <= c <= "\u06FF" for c in bodies["ar"][0])


def test_agronomy_factors_have_human_labels():
    """The UI rendered raw keys such as 'temperature_min' to users."""
    from app.services.cultivation_service import factor_label

    for key in ("temperature_min", "temperature_mean", "precipitation", "soil_ph"):
        for lang in ("fr", "en", "ar"):
            label = factor_label(key, lang)
            assert label and label != key


# ---------------------------------------------------------------------------
# Provider failure handling: a busy model is not a missing key
# ---------------------------------------------------------------------------

def test_gemini_call_applies_its_timeout(monkeypatch):
    """
    The SDK calls are synchronous. Called straight from `async def call` they
    blocked the whole event loop, and `timeout_s` was stored but never applied,
    so a hung request hung the entire API -- observed running over seven
    minutes against a live key.

    The elapsed time is measured inside the loop on purpose. A worker thread
    cannot be killed, so the abandoned call runs to completion in the
    background and `asyncio.run` waits for it at shutdown; what matters is that
    the caller is released on time, not that the thread stops.
    """
    import asyncio
    import time

    from app.providers.base import RateLimited
    from app.providers.llm.gemini import GeminiLLMProvider

    provider = GeminiLLMProvider(api_key="test-key", timeout_s=0.3)

    def _hang(_request):
        time.sleep(5)  # far longer than timeout_s
        return "should never be returned"

    monkeypatch.setattr(provider, "_call_sync", _hang)

    async def run_it():
        started = time.monotonic()
        with pytest.raises(RateLimited) as excinfo:
            await provider.call({"task": "research_compounds", "scientific_name": "x"})
        return time.monotonic() - started, str(excinfo.value)

    elapsed, message = asyncio.run(run_it())

    assert elapsed < 2.0, f"caller not released on time: took {elapsed:.1f}s"
    assert "did not respond" in message.lower()


@pytest.mark.parametrize(
    "message",
    [
        "503 UNAVAILABLE. This model is currently experiencing high demand.",
        "504 DEADLINE_EXCEEDED. Deadline expired before operation could complete.",
        "The model is overloaded. Please try again later.",
    ],
)
def test_transient_gemini_errors_are_retryable_not_hard_failures(monkeypatch, message):
    """
    Free tiers answer "high demand" under load. Treated as a plain failure it
    opened the circuit breaker and took the provider out for everyone, so a
    busy minute was indistinguishable from the feature being broken.
    """
    import asyncio

    from app.providers.base import RateLimited
    from app.providers.llm.gemini import GeminiLLMProvider

    provider = GeminiLLMProvider(api_key="test-key", timeout_s=5.0)

    def _boom(_request):
        raise RuntimeError(message)

    monkeypatch.setattr(provider, "_call_sync", _boom)

    with pytest.raises(RateLimited):
        asyncio.run(provider.call({"task": "research_compounds", "scientific_name": "x"}))


def test_configured_but_failing_provider_does_not_claim_a_key_is_missing():
    """
    Telling someone to set GEMINI_API_KEY when they already have one sends them
    after a configuration problem that is not there.
    """
    from app.providers.base import AllProvidersFailed
    from app.services.research_service import _unavailable_reason

    nothing_configured = AllProvidersFailed([])
    message, needs_key = _unavailable_reason(nothing_configured)
    assert needs_key is True
    assert "GEMINI_API_KEY" in message

    tried_and_failed = AllProvidersFailed(
        [("gemini", "503 UNAVAILABLE: high demand"), ("groq", "403 blocked")]
    )
    message, needs_key = _unavailable_reason(tried_and_failed)
    assert needs_key is False
    assert "GEMINI_API_KEY" not in message
    assert "gemini" in message
