from functools import lru_cache
from typing import Annotated, Literal, Self

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

LlmProvider = Literal['groq', 'openai-compatible']


class Settings(BaseSettings):
    """The service's settings, read from the environment (and `.env` locally) and checked once at startup."""

    model_config = SettingsConfigDict(env_file='.env', env_file_encoding='utf-8', extra='ignore')

    ENV: Literal['development', 'test', 'production'] = 'development'
    PORT: int = 3002
    # Browser origins allowed to call the service, comma-separated. Defaults to the Vite dev server.
    CORS_ORIGINS: Annotated[list[str], NoDecode] = ['http://localhost:5173']

    # `cognito` verifies real Cognito access tokens. `dev` trusts an `x-dev-user-id` header (never in production).
    AUTH_MODE: Literal['cognito', 'dev'] = 'cognito'
    # The same user pool and app client as the Node API, so one sign-in works for both.
    COGNITO_USER_POOL_ID: str | None = None
    COGNITO_CLIENT_ID: str | None = None

    # Which LLM server to call. Both speak the OpenAI chat API; see llm.py for Groq's URL and default models.
    # `openai-compatible` is any other such server (vLLM, Ollama, Cloudflare Workers AI, …).
    LLM_PROVIDER: LlmProvider = 'groq'
    # Required for `openai-compatible`; overrides Groq's URL otherwise.
    LLM_BASE_URL: str | None = None
    # Required for `groq`. A local server such as Ollama needs none.
    LLM_API_KEY: SecretStr | None = None
    # On AWS: the SSM parameter holding the key. Read once at startup when LLM_API_KEY isn't set.
    LLM_API_KEY_PARAMETER: str | None = None
    # Override the provider's default models: `large` extracts, matches and drafts; `fast` triages.
    LLM_MODEL: str | None = None
    LLM_FAST_MODEL: str | None = None
    # Caps on every call, so a slow or rambling model can't hold a request or burn through a quota.
    LLM_MAX_TOKENS: int = 1024
    LLM_TIMEOUT_SECONDS: float = 20

    AWS_REGION: str = 'eu-central-1'
    # Set to point boto3 at LocalStack. Leave unset on AWS.
    AWS_ENDPOINT_URL: str | None = None

    # Connecting Gmail, with the same Google client as sign-in. Without an id it is off and the rest still runs.
    GOOGLE_CLIENT_ID: str | None = None
    GOOGLE_CLIENT_SECRET: SecretStr | None = None
    # On AWS: the SSM parameter holding the secret. Read when Gmail is first used, not at startup.
    GOOGLE_CLIENT_SECRET_PARAMETER: str | None = None
    # Where Google sends the browser back to. Must be listed, exactly, in the Google client's redirect URIs.
    GMAIL_CALLBACK_URL: str = 'http://localhost:3002/ai/gmail/callback'
    # The site, where the callback sends the browser on to.
    APP_URL: str = 'http://localhost:5173'
    INTEGRATIONS_TABLE_NAME: str = 'ai-integrations'
    # The KMS key (or alias) that encrypts Gmail refresh tokens.
    TOKENS_KEY_ID: str = 'alias/sendoff-ai-tokens'

    @field_validator('CORS_ORIGINS', mode='before')
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(',') if origin.strip()]
        return value

    @model_validator(mode='after')
    def _check_auth(self) -> Self:
        if self.AUTH_MODE == 'dev' and self.ENV == 'production':
            raise ValueError('AUTH_MODE=dev is not allowed in production')
        if self.AUTH_MODE == 'cognito' and not (self.COGNITO_USER_POOL_ID and self.COGNITO_CLIENT_ID):
            raise ValueError('COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID are required when AUTH_MODE=cognito')
        return self

    @model_validator(mode='after')
    def _check_llm(self) -> Self:
        if not self.LLM_API_KEY and self.LLM_API_KEY_PARAMETER:
            self.LLM_API_KEY = SecretStr(read_secret_parameter(self.LLM_API_KEY_PARAMETER))
        if self.LLM_PROVIDER == 'groq' and not self.LLM_API_KEY:
            raise ValueError('LLM_API_KEY is required when LLM_PROVIDER=groq')
        if self.LLM_PROVIDER == 'openai-compatible' and not (self.LLM_BASE_URL and self.LLM_MODEL):
            raise ValueError('LLM_BASE_URL and LLM_MODEL are required when LLM_PROVIDER=openai-compatible')
        return self

    @model_validator(mode='after')
    def _check_google(self) -> Self:
        if self.GOOGLE_CLIENT_ID and not (self.GOOGLE_CLIENT_SECRET or self.GOOGLE_CLIENT_SECRET_PARAMETER):
            raise ValueError('GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set')
        return self


def read_secret_parameter(name: str) -> str:
    """A SecureString from SSM Parameter Store, decrypted. The Lambda's role may read only its own parameters."""
    # Imported here: only the deployed service reads parameters, and boto3 is slow to import.
    import boto3

    response = boto3.client('ssm').get_parameter(Name=name, WithDecryption=True)
    return response['Parameter']['Value']


@lru_cache
def get_settings() -> Settings:
    return Settings()
