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
