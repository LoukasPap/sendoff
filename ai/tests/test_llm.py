import pytest
from langchain_openai import ChatOpenAI
from pydantic import ValidationError

from sendoff_ai import config
from sendoff_ai.config import Settings
from sendoff_ai.llm import chat_model


def settings(**overrides: object) -> Settings:
    # The key and provider come from conftest's environment unless a test overrides them.
    return Settings(_env_file=None, **overrides)


def test_groq_is_the_default_with_a_model_per_tier() -> None:
    large = chat_model(settings(LLM_API_KEY='gsk_mine'), 'large')
    fast = chat_model(settings(), 'fast')

    assert isinstance(large, ChatOpenAI)
    assert large.openai_api_base == 'https://api.groq.com/openai/v1'
    assert large.openai_api_key.get_secret_value() == 'gsk_mine'
    assert large.model_name == 'openai/gpt-oss-120b'
    assert fast.model_name == 'openai/gpt-oss-20b'


def test_groq_without_a_key_fails_at_startup() -> None:
    with pytest.raises(ValidationError, match='LLM_API_KEY is required'):
        settings(LLM_API_KEY=None)


def test_model_and_url_overrides() -> None:
    custom = settings(LLM_MODEL='big', LLM_BASE_URL='http://proxy/v1')

    assert chat_model(custom).model_name == 'big'
    assert chat_model(custom).openai_api_base == 'http://proxy/v1'
    # Without its own override, the fast tier uses the overridden large model, not the provider's default.
    assert chat_model(custom, 'fast').model_name == 'big'
    assert chat_model(settings(LLM_FAST_MODEL='tiny'), 'fast').model_name == 'tiny'


def test_openai_compatible_needs_a_url_and_a_model_but_no_key() -> None:
    with pytest.raises(ValidationError, match='LLM_BASE_URL and LLM_MODEL'):
        settings(LLM_PROVIDER='openai-compatible', LLM_BASE_URL='http://localhost:11434/v1')

    local = settings(
        LLM_PROVIDER='openai-compatible', LLM_BASE_URL='http://localhost:11434/v1', LLM_MODEL='m', LLM_API_KEY=None
    )
    model = chat_model(local, 'fast')
    assert model.openai_api_base == 'http://localhost:11434/v1'
    assert model.model_name == 'm'


def test_calls_are_capped_and_repeatable_by_default() -> None:
    model = chat_model(settings(LLM_MAX_TOKENS=300, LLM_TIMEOUT_SECONDS=5))

    assert model.max_tokens == 300
    assert model.request_timeout == 5
    assert model.temperature == 0
    assert chat_model(settings(), temperature=0.7).temperature == 0.7


def test_the_key_never_appears_in_settings_output() -> None:
    assert 'gsk_secret' not in repr(settings(LLM_API_KEY='gsk_secret'))


def test_the_key_is_read_from_ssm_when_not_set(monkeypatch: pytest.MonkeyPatch) -> None:
    reads: list[str] = []

    def fake_read(name: str) -> str:
        reads.append(name)
        return 'gsk_from_ssm'

    monkeypatch.setattr(config, 'read_secret_parameter', fake_read)

    from_ssm = settings(LLM_API_KEY=None, LLM_API_KEY_PARAMETER='/sendoff/groq-api-key')
    assert from_ssm.LLM_API_KEY.get_secret_value() == 'gsk_from_ssm'
    assert reads == ['/sendoff/groq-api-key']

    # A key set directly wins, and SSM isn't called at all.
    settings(LLM_API_KEY='gsk_direct', LLM_API_KEY_PARAMETER='/sendoff/groq-api-key')
    assert reads == ['/sendoff/groq-api-key']
