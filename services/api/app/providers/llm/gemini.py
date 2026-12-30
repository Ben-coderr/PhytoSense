import asyncio
import logging
import os
from typing import Any, List, Optional
from google import genai
from google.genai import types

from ..base import (
    BadResponse,
    CapabilityNotSupported,
    Provider,
    ProviderError,
    RateLimited,
)
from ...domain.schemas import AIPredictionResponse, ResearchResponse

logger = logging.getLogger("phytosense.llm.gemini")

# Verified against a live key's own ListModels response, which is the only
# authoritative source: Google's public docs disagree between locales.
# gemini-2.5-flash is deprecated and auto-routes elsewhere, so it is a poor
# default even though it still resolves. gemini-3.8-flash exists and is stable
# but is a heavy reasoning model: it returned 504 DEADLINE_EXCEEDED on this
# workload, where the lite model answers in under four seconds. Compound
# extraction and literature synthesis are not reasoning-heavy, so the lite
# model is the better fit as well as the faster one.
#
# A wrong ID fails every call while the router falls through to the
# deterministic rulebase, which looks exactly like the model answering. So
# `list_available_models` lets a deployment check its own key, and
# `UnknownModel` names the alternatives instead of failing silently.
DEFAULT_MODEL = "gemini-3.5-flash-lite"


class UnknownModel(ProviderError):
    """The configured model ID was rejected. Names the IDs the key can use."""

class GeminiLLMProvider(Provider):
    name = "gemini"

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None, timeout_s: float = 12.0, priority: int = 1):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY")
        self.model = model or os.getenv("GEMINI_MODEL", DEFAULT_MODEL)
        self.timeout_s = timeout_s
        self.priority = priority

    async def call(self, request: Any) -> Any:
        """
        Run the blocking SDK call off the event loop, under a real timeout,
        and classify whatever it raises.

        The classification lives here rather than around the SDK work so that
        it covers every failure path and can be exercised without a network.
        """
        try:
            return await asyncio.wait_for(
                asyncio.to_thread(self._call_sync, request),
                timeout=self.timeout_s,
            )
        except asyncio.TimeoutError as e:
            # A stalled call is transient, not a broken configuration.
            raise RateLimited(
                retry_after=20.0,
                message=(
                    f"Gemini did not respond within {self.timeout_s:.0f}s "
                    f"(model '{self.model}')"
                ),
            ) from e
        except (CapabilityNotSupported, UnknownModel, RateLimited):
            raise
        except Exception as e:
            raise self._classify(e) from e

    def _classify(self, exc: Exception) -> ProviderError:
        """Map an SDK exception onto the right provider error."""
        message = str(exc)
        lowered = message.lower()

        # A wrong model ID is a configuration error, not an outage: report it
        # with the IDs this key actually offers. Left unclassified, the router
        # falls through to the deterministic rulebase, which looks exactly
        # like the model having answered.
        if "404" in message or "not found" in lowered:
            available = self.list_available_models()
            hint = (
                f" Models available to this key: {', '.join(available[:12])}"
                if available
                else " Could not list the models available to this key."
            )
            return UnknownModel(f"Gemini rejected model '{self.model}'.{hint}")

        if "429" in lowered or "quota" in lowered or "resource_exhausted" in lowered:
            return RateLimited(retry_after=60.0, message="Gemini quota exhausted")

        # "503 UNAVAILABLE: this model is currently experiencing high demand"
        # is transient capacity, common on free tiers. Treated as a plain
        # failure it opened the circuit breaker and took the provider out for
        # everyone, so a busy minute looked like the feature being broken.
        if any(
            token in lowered
            for token in ("503", "unavailable", "high demand", "overloaded",
                          "deadline_exceeded", "504", "try again later")
        ):
            return RateLimited(
                retry_after=20.0,
                message=f"Gemini temporarily unavailable: {message[:160]}",
            )

        return ProviderError(f"Gemini API failure: {message}")

    def _call_sync(self, request: Any) -> Any:
        """
        request should be a dict:
          {"task": "predict", "composition_tags": str, "composition_text": str}
          or
          {"task": "research_compounds", "scientific_name": str}
          or
          {"task": "research_synthesis", "prompt": str}
        """
        if not self.api_key:
            raise ProviderError("GEMINI_API_KEY is not configured")

        client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(timeout=int(self.timeout_s * 1000)),
        )
        task = request.get("task")

        try:
            if task == "predict":
                compounds = ", ".join(request.get("compounds") or []) or "none recorded"
                text = request.get("composition_text") or "none recorded"
                name = request.get("scientific_name") or "unspecified"
                prompt = (
                    "You are an expert phytochemist and pharmacologist.\n"
                    "Predict the likely therapeutic activities of this medicinal plant "
                    "from its recorded chemistry.\n"
                    "Ground every prediction in the compounds listed. If the chemistry "
                    "is absent or too vague to support a prediction, set sufficient_data "
                    "to false and return an empty predicted_activities list rather than "
                    "generic phytochemistry.\n\n"
                    f"Plant: {name}\n"
                    f"Recorded compound classes: {compounds}\n"
                    f"Detailed composition text: {text}\n"
                )
                response = client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=AIPredictionResponse,
                        temperature=0.2,
                    ),
                )
                prediction = AIPredictionResponse.model_validate_json(response.text)
                # An empty activity list means "nothing to say", whatever the
                # model set sufficient_data to.
                if not prediction.predicted_activities:
                    prediction.sufficient_data = False
                return prediction

            elif task == "research_compounds":
                scientific_name = request.get("scientific_name", "")
                prompt = (
                    f"You are an expert botanical researcher. I have identified a plant: {scientific_name}.\n"
                    "Identify its primary active chemical compounds (e.g., specific alkaloids, terpenes, flavonoids, etc.).\n"
                    "Return ONLY a JSON list of these compounds under key 'researched_compounds'."
                )
                from pydantic import BaseModel
                class CompoundList(BaseModel):
                    researched_compounds: list[str]

                response = client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=CompoundList,
                        temperature=0.1,
                    ),
                )
                data = CompoundList.model_validate_json(response.text)
                return data.researched_compounds

            elif task == "research_synthesis":
                prompt = request.get("prompt", "")
                response = client.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=ResearchResponse,
                        temperature=0.2,
                    ),
                )
                return ResearchResponse.model_validate_json(response.text)

            else:
                raise BadResponse(f"Unknown task type: {task}")

        except Exception:
            raise

    def list_available_models(self) -> List[str]:
        """Model IDs this API key can use for text generation, newest first."""
        if not self.api_key:
            return []
        try:
            client = genai.Client(
                api_key=self.api_key,
                http_options=types.HttpOptions(timeout=int(self.timeout_s * 1000)),
            )
            names = []
            for m in client.models.list():
                actions = getattr(m, "supported_actions", None) or []
                if actions and "generateContent" not in actions:
                    continue
                name = (getattr(m, "name", "") or "").replace("models/", "")
                if name:
                    names.append(name)
            return sorted(names, reverse=True)
        except Exception as e:
            logger.warning("Could not list Gemini models: %s", e)
            return []
