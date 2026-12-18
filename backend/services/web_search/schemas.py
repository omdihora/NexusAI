from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError


class SportsScoreRowSchema(BaseModel):
    team: str = Field(..., min_length=1, max_length=120)
    score: str = Field(..., min_length=1, max_length=80)
    overs: str = ''
    innings: str = ''
    batting: bool = False
    source: str = ''


class SportsScorecardSchema(BaseModel):
    type: Literal['sports_scorecard'] = 'sports_scorecard'
    title: str = Field(..., min_length=1, max_length=160)
    match_meta: str = ''
    venue: str = ''
    toss: str = ''
    status_badge: str = ''
    status_note: str = ''
    run_rate: str = ''
    rows: list[SportsScoreRowSchema] = Field(..., min_length=1, max_length=4)
    verified_at: str = ''
    refreshable: bool = True
    source_domain: str = ''
    source_url: str = ''


class WeatherHourlySlotSchema(BaseModel):
    time: str
    temp_c: float | None = None
    rain_pct: float | int | None = None
    condition: str = ''
    icon_kind: str = 'sun'


class WeatherForecastDaySchema(BaseModel):
    date: str
    max_c: float | None = None
    min_c: float | None = None
    rain_pct: float | int | None = None
    condition: str = ''
    icon_kind: str = 'sun'
    sunrise: str = ''
    sunset: str = ''


class WeatherCardSchema(BaseModel):
    type: Literal['weather'] = 'weather'
    title: str
    temperature_c: float | None = None
    feels_like_c: float | None = None
    humidity_pct: float | int | None = None
    precipitation_mm: float | None = None
    wind_kmh: float | None = None
    weather_code: int | None = None
    condition: str = ''
    icon_kind: str = 'sun'
    sunrise: str = ''
    sunset: str = ''
    us_aqi: int | float | None = None
    pm2_5: float | None = None
    observed_at: str = ''
    timezone: str = ''
    hourly: list[WeatherHourlySlotSchema] = Field(default_factory=list)
    forecast: list[WeatherForecastDaySchema] = Field(default_factory=list)
    source_url: str | None = None
    refreshable: bool = True


class LocationPermissionRequiredSchema(BaseModel):
    type: Literal['location_permission_required'] = 'location_permission_required'
    title: str = 'Location access needed'
    reason: str = 'missing'
    message: str = 'Enable location access so NexusAI can check live conditions and nearby results for your area without asking for your city.'
    can_prompt_browser: bool = True
    requested_query: str = ''


class FinanceRowSchema(BaseModel):
    asset: str
    price: str
    price_inr: str = ''
    change_24h: str = '—'
    kind: str = ''


class FinanceCardSchema(BaseModel):
    type: Literal['finance'] = 'finance'
    title: str
    rows: list[FinanceRowSchema] = Field(..., min_length=1)
    retrieved_at: str = ''
    refreshable: bool = True


class LiveNewsBriefItemSchema(BaseModel):
    headline: str = Field(..., min_length=1, max_length=200)
    summary: str = ''
    published_at: str = ''


class LiveNewsBriefSchema(BaseModel):
    type: Literal['live_news_brief'] = 'live_news_brief'
    title: str
    category: str = 'All News'
    freshness: str = '24h'
    items: list[LiveNewsBriefItemSchema] = Field(..., min_length=1, max_length=6)
    verified_at: str = ''
    refreshable: bool = True


_CARD_MODELS = {
    'sports_scorecard': SportsScorecardSchema,
    'weather': WeatherCardSchema,
    'finance': FinanceCardSchema,
    'live_news_brief': LiveNewsBriefSchema,
    'location_permission_required': LocationPermissionRequiredSchema,
}


def validate_rich_card(raw_card: dict[str, Any]) -> dict[str, Any] | None:
    if not isinstance(raw_card, dict):
        return None
    ctype = raw_card.get('type')
    model_cls = _CARD_MODELS.get(str(ctype or ''))
    if not model_cls:
        return raw_card
    try:
        return model_cls.model_validate(raw_card).model_dump()
    except ValidationError:
        return None
