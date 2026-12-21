import pytest
from pydantic import ValidationError

from sendoff_ai.config import Settings


def settings(**overrides: object) -> Settings:
    return Settings(_env_file=None, **overrides)


def test_the_service_runs_without_gmail_set_up() -> None:
    assert settings().GOOGLE_CLIENT_ID is None


def test_a_google_client_needs_its_secret() -> None:
    with pytest.raises(ValidationError, match='GOOGLE_CLIENT_SECRET is required'):
        settings(GOOGLE_CLIENT_ID='id')


def test_the_google_secret_is_not_fetched_at_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(name: str) -> str:
        raise AssertionError(f'read {name} at startup')

    monkeypatch.setattr('sendoff_ai.config.read_secret_parameter', refuse)

    assert settings(GOOGLE_CLIENT_ID='id', GOOGLE_CLIENT_SECRET_PARAMETER='/p').GOOGLE_CLIENT_SECRET is None
