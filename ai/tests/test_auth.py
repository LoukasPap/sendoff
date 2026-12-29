import time
from types import SimpleNamespace
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from pydantic import ValidationError

from sendoff_ai.app import create_app
from sendoff_ai.auth import CognitoVerifier, CurrentUser, SignedInUser, create_authenticator
from sendoff_ai.config import Settings

POOL_ID = 'eu-central-1_TestPool1'
CLIENT_ID = 'web-client-id'
ISSUER = f'https://cognito-idp.eu-central-1.amazonaws.com/{POOL_ID}'

POOL_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class PoolKeys:
    """Stands in for the pool's JWKS: every token is checked against the pool's public key."""

    def get_signing_key_from_jwt(self, token: str) -> Any:
        return SimpleNamespace(key=POOL_KEY.public_key())


def token(key: Any = POOL_KEY, algorithm: str = 'RS256', **overrides: Any) -> str:
    now = int(time.time())
    claims = {
        'sub': 'user-123',
        'iss': ISSUER,
        'client_id': CLIENT_ID,
        'token_use': 'access',
        'iat': now,
        'exp': now + 3600,
        **overrides,
    }
    return jwt.encode({k: v for k, v in claims.items() if v is not None}, key, algorithm=algorithm)


def settings(**overrides: Any) -> Settings:
    return Settings(_env_file=None, **overrides)


def client(mode: str = 'cognito') -> TestClient:
    config = settings(AUTH_MODE=mode, COGNITO_USER_POOL_ID=POOL_ID, COGNITO_CLIENT_ID=CLIENT_ID)
    app = create_app(config, create_authenticator(config, PoolKeys()))

    @app.get('/ai/me')
    def me(user_id: CurrentUser) -> dict[str, str]:
        return {'userId': user_id}

    @app.get('/ai/google')
    def google(user: SignedInUser) -> dict[str, str | None]:
        return {'userId': user.id, 'googleId': user.google_id}

    return TestClient(app, raise_server_exceptions=False)


def get_me(bearer: str | None = None, **headers: str) -> Any:
    if bearer is not None:
        headers['authorization'] = f'Bearer {bearer}'
    return client().get('/ai/me', headers=headers)


def test_a_valid_access_token_gives_its_user() -> None:
    response = get_me(token())

    assert response.status_code == 200
    assert response.json() == {'userId': 'user-123'}


@pytest.mark.parametrize(
    ('username', 'google_id'),
    [
        ('Google_104567890123456789012', '104567890123456789012'),
        ('someone@example.com', None),
        ('Google_', None),
        (None, None),
    ],
)
def test_the_google_account_comes_from_cognitos_username(username: str | None, google_id: str | None) -> None:
    response = client().get('/ai/google', headers={'authorization': f'Bearer {token(username=username)}'})

    assert response.json() == {'userId': 'user-123', 'googleId': google_id}


def test_dev_users_have_no_google_account() -> None:
    response = client(mode='dev').get('/ai/google', headers={'x-dev-user-id': 'dev-user'})

    assert response.json() == {'userId': 'dev-user', 'googleId': None}


@pytest.mark.parametrize(
    ('case', 'bad_token'),
    [
        ('expired', token(iat=int(time.time()) - 7200, exp=int(time.time()) - 3600)),
        ('signed by another key', token(key=OTHER_KEY)),
        ('another user pool', token(iss='https://cognito-idp.eu-central-1.amazonaws.com/eu-central-1_Other')),
        ('another app client', token(client_id='someone-elses-client')),
        ('an id token', token(token_use='id')),
        ('no expiry', token(exp=None)),
        ('no user', token(sub=None)),
        ('unsigned', token(key=None, algorithm='none')),
        ('not a JWT', 'not-a-token'),
    ],
)
def test_bad_tokens_are_refused(case: str, bad_token: str) -> None:
    response = get_me(bad_token)

    assert response.status_code == 401, case
    assert response.json() == {'error': 'Invalid or expired token.'}


def test_a_request_without_a_bearer_token_is_refused() -> None:
    assert get_me().json() == {'error': 'Missing bearer token.'}
    assert get_me(authorization=f'Basic {token()}').status_code == 401
    # Dev mode's header means nothing when tokens are checked.
    assert get_me(**{'x-dev-user-id': 'user-123'}).status_code == 401


def test_the_health_check_needs_no_sign_in() -> None:
    assert client().get('/ai/health').status_code == 200


def test_dev_mode_trusts_the_header() -> None:
    dev = client(mode='dev')

    assert dev.get('/ai/me', headers={'x-dev-user-id': 'dev-user'}).json() == {'userId': 'dev-user'}
    missing = dev.get('/ai/me')
    assert missing.status_code == 401
    assert missing.json() == {'error': 'Missing x-dev-user-id header (AUTH_MODE=dev).'}


def test_dev_mode_is_refused_in_production() -> None:
    with pytest.raises(ValidationError, match='AUTH_MODE=dev is not allowed in production'):
        settings(ENV='production', AUTH_MODE='dev')


def test_cognito_mode_needs_the_pool_and_client() -> None:
    with pytest.raises(ValidationError, match='COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID are required'):
        settings(AUTH_MODE='cognito', COGNITO_USER_POOL_ID=POOL_ID)


def test_keys_come_from_the_pools_jwks_url() -> None:
    # The real PyJWKClient, built but never called here.
    verifier = CognitoVerifier(POOL_ID, CLIENT_ID)

    assert verifier.issuer == ISSUER
    assert verifier.keys.uri == f'{ISSUER}/.well-known/jwks.json'
