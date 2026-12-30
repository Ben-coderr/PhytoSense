import logging
import os
from typing import Any, List, Optional
from google import genai
from google.genai import types

from ..base import Provider, RateLimited, BadResponse, ProviderError
from ...domain.schemas import AIPredictionResponse, ResearchResponse

logger = logging.getLogger("phytosense.llm.gemini")

# Google's model IDs move fast and the public docs disagree between locales, so
# this is not pinned to a guess. A wrong ID fails every call, and the router
# would then fall through to the deterministic rulebase silently -- which looks
# exactly like the model answering. `list_available_models` lets the deployment
# check its own key, and `UnknownModel` makes the failure explicit.
DEFAULT_MODEL = "gemini-2.5-flash"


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
        request should be a dict:
          {"task": "predict", "composition_tags": str, "composition_text": str}
          or
          {"task": "research_compounds", "scientific_name": str}
          or
          {"task": "research_synthesis", "prompt": str}
        """
        if not self.api_key:
            raise ProviderError("GEMINI_API_KEY is not configured")

        client = genai.Client(api_key=self.api_key)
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

        except UnknownModel:
            raise
        except Exception as e:
            message = str(e)
            # A wrong model ID is a configuration error, not a provider
            # outage: report it with the IDs this key actually offers instead
            # of letting it look like the service being down.
            if "404" in message or "not found" in message.lower() or "NOT_FOUND" in message:
                available = self.list_available_models()
                hint = (
                    f" Models available to this key: {', '.join(available[:12])}"
                    if available
                    else " Could not list the models available to this key."
                )
                raise UnknownModel(
                    f"Gemini rejected model '{self.model}'.{hint}"
                ) from e
            err_str = str(e).lower()
            if "429" in err_str or "quota" in err_str or "resource_exhausted" in err_str:
                raise RateLimited(retry_after=60.0, message="Gemini quota exhausted") from e
            raise ProviderError(f"Gemini API failure: {message}") from e

    def list_available_models(self) -> List[str]:
        """Model IDs this API key can use for text generation, newest first."""
        if not self.api_key:
            return []
        try:
            client = genai.Client(api_key=self.api_key)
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
