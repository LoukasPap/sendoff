"""The one place that knows which LLM the service talks to.

Every provider here serves open-weight models through the OpenAI chat API, so they all go through
LangChain's `ChatOpenAI` with a different URL, key and model name. Switching provider is a settings change.
"""

from dataclasses import dataclass
from typing import Any, Literal

from langchain_core.language_models import BaseChatModel
from langchain_openai import ChatOpenAI

from sendoff_ai.config import LlmProvider, Settings

# `large` extracts, matches and drafts. `fast` is the cheap first pass, e.g. "is this email about a job?".
Tier = Literal['large', 'fast']


@dataclass(frozen=True)
class Provider:
    base_url: str | None
    large: str | None
    fast: str | None


# Default models are a starting point: providers retire models, so check the provider's model list
# (`uv run python -m sendoff_ai.llm_check --models`) and override with LLM_MODEL / LLM_FAST_MODEL.
PROVIDERS: dict[LlmProvider, Provider] = {
    'groq': Provider('https://api.groq.com/openai/v1', large='openai/gpt-oss-120b', fast='openai/gpt-oss-20b'),
    # Any other OpenAI-compatible server (vLLM, Ollama, Cloudflare Workers AI, …): URL and model come from settings.
    'openai-compatible': Provider(None, large=None, fast=None),
}


def model_name(settings: Settings, tier: Tier = 'large') -> str:
    provider = PROVIDERS[settings.LLM_PROVIDER]
    override = settings.LLM_MODEL if tier == 'large' else settings.LLM_FAST_MODEL or settings.LLM_MODEL
    name = override or (provider.large if tier == 'large' else provider.fast)
    if not name:
        raise ValueError(f'No {tier} model for LLM_PROVIDER={settings.LLM_PROVIDER}; set LLM_MODEL.')
    return name


def base_url(settings: Settings) -> str:
    url = settings.LLM_BASE_URL or PROVIDERS[settings.LLM_PROVIDER].base_url
    if not url:
        raise ValueError(f'No URL for LLM_PROVIDER={settings.LLM_PROVIDER}; set LLM_BASE_URL.')
    return url


def chat_model(settings: Settings, tier: Tier = 'large', **options: Any) -> BaseChatModel:
    """A chat model for this tier. `options` go to `ChatOpenAI` and override the defaults below, e.g.
    `temperature=0.7` for drafting, or a shorter `timeout` and no retries for a request with a deadline."""
    # A local server may need no key, but the OpenAI client refuses to start without one.
    key = settings.LLM_API_KEY.get_secret_value() if settings.LLM_API_KEY else 'unused'
    defaults: dict[str, Any] = {
        # Repeatable answers: extraction and matching should not vary from run to run.
        'temperature': 0,
        'max_tokens': settings.LLM_MAX_TOKENS,
        'timeout': settings.LLM_TIMEOUT_SECONDS,
        # Retries a rate limit or a dropped connection twice, with backoff, before failing the request.
        'max_retries': 2,
    }
    return ChatOpenAI(base_url=base_url(settings), api_key=key, model=model_name(settings, tier), **defaults | options)
