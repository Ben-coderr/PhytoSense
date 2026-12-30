from typing import Optional, List
from pydantic import BaseModel, Field, ConfigDict

class PlantBase(BaseModel):
    arabic_name: Optional[str] = None
    arabic_notes: Optional[str] = None
    french_name: Optional[str] = None
    french_notes: Optional[str] = None
    scientific_name: Optional[str] = None
    region: Optional[str] = None
    part_used: Optional[str] = None
    composition: Optional[str] = None
    composition_tags: Optional[str] = None
    biological_activity: Optional[str] = None
    activity_tags: Optional[str] = None
    family: Optional[str] = None
    author: Optional[str] = None

class PlantResponse(PlantBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

class PlantSearchResponse(PlantResponse):
    similarity_score: float

class AIPredictionResponse(BaseModel):
    predicted_activities: List[str] = Field(
        default_factory=list,
        description="Predicted biological/therapeutic activities. Empty when the catalogue holds nothing to reason from.",
    )
    reasoning: str = Field(description="Why these activities were predicted, or why none could be.")
    sufficient_data: bool = Field(
        default=True,
        description="False when no chemistry is recorded for this plant. Callers must show the gap, not fill it.",
    )
    based_on_compounds: List[str] = Field(
        default_factory=list,
        description="The recorded compounds the prediction actually used.",
    )

class SimilarPlant(BaseModel):
    name: str
    shared_compounds: List[str]
    match_reason: str

class ResearchResponse(BaseModel):
    scientific_name: str
    region: str = "Unknown"
    researched_compounds: List[str]
    similar_local_plants: List[SimilarPlant]
    predicted_activities: List[str]

class MetaResponse(BaseModel):
    provider: str
    degraded: bool = False
    cached: bool = False
    latency_ms: Optional[float] = None
