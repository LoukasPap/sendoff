from functools import lru_cache
from typing import Annotated, Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """The service's settings, read from the environment (and `.env` locally) and checked once at startup."""

    model_config = SettingsConfigDict(env_file='.env', env_file_encoding='utf-8', extra='ignore')

    ENV: Literal['development', 'test', 'production'] = 'development'
    PORT: int = 3002
    # Browser origins allowed to call the service, comma-separated. Defaults to the Vite dev server.
    CORS_ORIGINS: Annotated[list[str], NoDecode] = ['http://localhost:5173']

    @field_validator('CORS_ORIGINS', mode='before')
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(',') if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
