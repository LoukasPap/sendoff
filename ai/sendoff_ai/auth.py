"""Who is calling. Every route except the health check depends on `CurrentUser`.

The user id is always the `sub` of a verified Cognito access token, the same id the Node API stores
applications under. It never comes from the request body or URL. `SignedInUser` also has the user's Google
account, which connecting Gmail must match.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Any, Protocol

import jwt
from fastapi import Depends, Request
from jwt import PyJWKClient

from sendoff_ai.config import Settings
from sendoff_ai.errors import HttpError

# Cognito names a user who signed in with Google `Google_<their Google account id>`.
GOOGLE_PREFIX = 'Google_'


@dataclass(frozen=True)
class User:
    id: str
    # The Google account's permanent id (Google's `sub`). None for the dev user.
    google_id: str | None = None


# Reads the request's credentials and returns the user, or raises a 401.
Authenticator = Callable[[Request], User]


class SigningKeys(Protocol):
    """Finds the public key a token was signed with. `PyJWKClient` in production, a fake in the tests."""

    def get_signing_key_from_jwt(self, token: str) -> Any: ...


class CognitoVerifier:
    """Checks a Cognito access token the way `aws-jwt-verify` does for the Node API."""

    def __init__(self, user_pool_id: str, client_id: str, keys: SigningKeys | None = None) -> None:
        # A pool id starts with its region: `eu-central-1_AbCdEf123`.
        region = user_pool_id.split('_', 1)[0]
        self.issuer = f'https://cognito-idp.{region}.amazonaws.com/{user_pool_id}'
        self.client_id = client_id
        # The pool's public keys, fetched once and kept for each warm Lambda instance. An unknown key id
        # (after Cognito rotates its keys) fetches them again.
        self.keys = keys or PyJWKClient(f'{self.issuer}/.well-known/jwks.json', cache_keys=True, timeout=5)

    def verify(self, token: str) -> User:
        """Returns the user, or raises `jwt.InvalidTokenError` (a `PyJWKClientError` for an unknown key)."""
        key = self.keys.get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            # Only Cognito's algorithm, so a token can't pick a weaker one (or `none`).
            algorithms=['RS256'],
            issuer=self.issuer,
            options={'require': ['exp', 'iat', 'iss', 'sub', 'token_use', 'client_id'], 'verify_aud': False},
        )
        # Access tokens carry `client_id` instead of `aud`. An id token, or one for another app, is refused.
        if claims['token_use'] != 'access':
            raise jwt.InvalidTokenError('Not an access token.')
        if claims['client_id'] != self.client_id:
            raise jwt.InvalidTokenError('Token is for another app client.')
        username = claims.get('username')
        google_id = (
            username.removeprefix(GOOGLE_PREFIX)
            if isinstance(username, str) and username.startswith(GOOGLE_PREFIX)
            else None
        )
        return User(claims['sub'], google_id or None)


def create_authenticator(settings: Settings, keys: SigningKeys | None = None) -> Authenticator:
    if settings.AUTH_MODE == 'dev':

        def dev_user(request: Request) -> User:
            user_id = request.headers.get('x-dev-user-id')
            if not user_id:
                raise HttpError(401, 'Missing x-dev-user-id header (AUTH_MODE=dev).')
            return User(user_id)

        return dev_user

    # The settings check makes sure both ids are set in this mode.
    verifier = CognitoVerifier(settings.COGNITO_USER_POOL_ID or '', settings.COGNITO_CLIENT_ID or '', keys)

    def cognito_user(request: Request) -> User:
        scheme, _, token = request.headers.get('authorization', '').partition(' ')
        if scheme.lower() != 'bearer' or not token:
            raise HttpError(401, 'Missing bearer token.')
        try:
            return verifier.verify(token)
        except jwt.PyJWKClientConnectionError:
            # Cognito's keys couldn't be fetched: our problem, not a bad token. Becomes a 500.
            raise
        except (jwt.InvalidTokenError, jwt.PyJWKClientError) as error:
            raise HttpError(401, 'Invalid or expired token.') from error

    return cognito_user


def _signed_in_user(request: Request) -> User:
    authenticate: Authenticator = request.app.state.authenticate
    return authenticate(request)


def _current_user(user: Annotated[User, Depends(_signed_in_user)]) -> str:
    return user.id


# A route parameter typed `CurrentUser` gets the signed-in user's id, or the request fails with 401.
CurrentUser = Annotated[str, Depends(_current_user)]
# The same, with the user's Google account. FastAPI checks the token once even when a route uses both.
SignedInUser = Annotated[User, Depends(_signed_in_user)]
