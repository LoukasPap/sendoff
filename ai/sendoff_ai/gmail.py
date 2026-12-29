"""Connecting a user's Gmail account: Google's consent flow, and the refresh tokens it gives us.

Connecting takes two requests. `start` saves a short-lived row under a random `state` and returns Google's
consent page. Google then sends the browser to our callback with that `state` and a code, and `finish` swaps
the code for a refresh token. The callback has no sign-in token, so the `state` row is how it knows the user.

Only the Google account the user signed in with can be connected: Google's page opens on it (`login_hint`), and
`finish` refuses any other account Google answers for.

Refresh tokens are encrypted with KMS before they are stored, bound to the user's id: one user's token can't be
decrypted as another's, and reading the table alone gives nothing usable.
"""

import base64
import contextlib
import functools
import hashlib
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cached_property
from typing import Any, Literal
from urllib.parse import urlencode

import httpx
import jwt

from sendoff_ai.auth import User
from sendoff_ai.config import Settings, read_secret_parameter

AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN_URL = 'https://oauth2.googleapis.com/token'
REVOKE_URL = 'https://oauth2.googleapis.com/revoke'

SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send'
# `openid email` only to show which Gmail account is connected. Nothing that reads mail.
SCOPES = ('openid', 'email', SEND_SCOPE)

STATE_SECONDS = 600  # time to get through Google's consent page
GOOGLE_SECONDS = 10

# Where the callback sends the browser back to, as `?gmail=<outcome>`.
Outcome = Literal['connected', 'cancelled', 'missing-permission', 'wrong-account', 'error']


class GoogleError(Exception):
    """Google refused or didn't answer. The message is for the logs, never for the user."""


@dataclass(frozen=True)
class Connection:
    email: str
    needs_reconnect: bool


@dataclass(frozen=True)
class Grant:
    refresh_token: str
    # The Google account that granted it: its permanent id (`sub`) and address.
    google_id: str
    email: str
    scopes: frozenset[str]


@dataclass(frozen=True)
class Started:
    """A connection being made, saved under its `state` until Google sends the browser back."""

    user: User  # with the Google account they signed in with, which Google's answer must match
    verifier: str  # PKCE


class Google:
    """The three calls to Google's OAuth server. Plain HTTP; a mock transport stands in for Google in the tests."""

    def __init__(
        self,
        client_id: str,
        client_secret: Callable[[], str],
        redirect_uri: str,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.client_id = client_id
        self.client_secret = client_secret
        self.redirect_uri = redirect_uri
        self.transport = transport

    # Built on first use, so instances that only serve autofill don't pay for it at startup.
    @cached_property
    def http(self) -> httpx.Client:
        return httpx.Client(timeout=GOOGLE_SECONDS, transport=self.transport)

    def consent_url(self, state: str, verifier: str, google_id: str | None) -> str:
        query = {
            'client_id': self.client_id,
            'redirect_uri': self.redirect_uri,
            'response_type': 'code',
            'scope': ' '.join(SCOPES),
            'state': state,
            'code_challenge': _challenge(verifier),
            'code_challenge_method': 'S256',
            # A refresh token, and one every time: without `consent` Google gives it only on the first grant.
            'access_type': 'offline',
            'prompt': 'consent',
        }
        if google_id:
            # Opens on the signed-in account instead of Google's account list. Google still offers "Use another
            # account", so `finish` checks which one answered.
            query['login_hint'] = google_id
        return f'{AUTH_URL}?{urlencode(query)}'

    def exchange(self, code: str, verifier: str) -> Grant:
        body = self._post(
            TOKEN_URL,
            {
                'code': code,
                'code_verifier': verifier,
                'client_id': self.client_id,
                'client_secret': self.client_secret(),
                'redirect_uri': self.redirect_uri,
                'grant_type': 'authorization_code',
            },
        )
        refresh_token, id_token = body.get('refresh_token'), body.get('id_token')
        if not (isinstance(refresh_token, str) and isinstance(id_token, str)):
            raise GoogleError('token answer without a refresh token or id token')
        # Straight from Google over HTTPS, so its signature needn't be checked (Google's own advice).
        claims = jwt.decode(id_token, options={'verify_signature': False})
        google_id, email = claims.get('sub'), claims.get('email')
        if not (isinstance(google_id, str) and isinstance(email, str)):
            raise GoogleError('id token without a sub or email')
        return Grant(refresh_token, google_id, email, frozenset(str(body.get('scope', '')).split()))

    def revoke(self, token: str) -> None:
        self._post(REVOKE_URL, {'token': token})

    def _post(self, url: str, form: dict[str, str]) -> dict[str, Any]:
        try:
            response = self.http.post(url, data=form)
        except httpx.HTTPError as error:
            raise GoogleError(f'{url}: {type(error).__name__}') from error
        if response.status_code != 200:
            # Google's error code only ("invalid_grant", …): the body can echo what we sent.
            raise GoogleError(f'{url}: {response.status_code} {_error_code(response)}')
        return response.json() if response.content else {}


class Store:
    """The `ai-integrations` table: `gmail#<userId>` per connected account, `state#<state>` per connection being made."""

    def __init__(self, settings: Settings, clock: Callable[[], float] = time.time) -> None:
        self.table = settings.INTEGRATIONS_TABLE_NAME
        self.key_id = settings.TOKENS_KEY_ID
        self.region = settings.AWS_REGION
        self.endpoint = settings.AWS_ENDPOINT_URL
        self.clock = clock

    # Built on first use: boto3 is slow to import, and autofill never needs it.
    @cached_property
    def dynamodb(self) -> Any:
        return self._client('dynamodb')

    @cached_property
    def kms(self) -> Any:
        return self._client('kms')

    def _client(self, service: str) -> Any:
        import boto3

        # LocalStack accepts any credentials; on AWS boto3 finds the Lambda's role itself.
        local = {'aws_access_key_id': 'test', 'aws_secret_access_key': 'test'} if self.endpoint else {}
        return boto3.client(service, region_name=self.region, endpoint_url=self.endpoint, **local)

    def save_state(self, state: str, started: Started) -> None:
        item = {
            'pk': {'S': f'state#{state}'},
            'userId': {'S': started.user.id},
            'verifier': {'S': started.verifier},
            'expiresAt': {'N': str(int(self.clock()) + STATE_SECONDS)},
        }
        if started.user.google_id:
            item['googleId'] = {'S': started.user.google_id}
        self.dynamodb.put_item(TableName=self.table, Item=item)

    def take_state(self, state: str) -> Started | None:
        """What was saved under `state`, deleted in the same call so it works only once."""
        old = self.dynamodb.delete_item(
            TableName=self.table, Key={'pk': {'S': f'state#{state}'}}, ReturnValues='ALL_OLD'
        ).get('Attributes')
        # DynamoDB's TTL can take days to remove a row, so the expiry is checked here too.
        if not old or int(old['expiresAt']['N']) < self.clock():
            return None
        return Started(User(old['userId']['S'], old.get('googleId', {}).get('S')), old['verifier']['S'])

    def save(self, user_id: str, email: str, refresh_token: str) -> None:
        encrypted = self.kms.encrypt(
            KeyId=self.key_id, Plaintext=refresh_token.encode(), EncryptionContext={'userId': user_id}
        )['CiphertextBlob']
        item = {
            'pk': {'S': f'gmail#{user_id}'},
            'email': {'S': email},
            'refreshToken': {'B': encrypted},
            'connectedAt': {'S': datetime.now(UTC).isoformat(timespec='seconds')},
            'needsReconnect': {'BOOL': False},
        }
        self.dynamodb.put_item(TableName=self.table, Item=item)

    def get(self, user_id: str) -> Connection | None:
        item = self._item(user_id)
        if not item:
            return None
        return Connection(item['email']['S'], item['needsReconnect']['BOOL'])

    def remove(self, user_id: str) -> str | None:
        """Deletes the connection and returns its refresh token, in one call. None when there was none."""
        old = self.dynamodb.delete_item(
            TableName=self.table, Key={'pk': {'S': f'gmail#{user_id}'}}, ReturnValues='ALL_OLD'
        ).get('Attributes')
        if not old:
            return None
        return self.kms.decrypt(CiphertextBlob=old['refreshToken']['B'], EncryptionContext={'userId': user_id})[
            'Plaintext'
        ].decode()

    def _item(self, user_id: str) -> dict[str, Any] | None:
        response = self.dynamodb.get_item(
            TableName=self.table, Key={'pk': {'S': f'gmail#{user_id}'}}, ConsistentRead=True
        )
        return response.get('Item')


class Gmail:
    """Connect, check and disconnect a user's Gmail account."""

    def __init__(self, google: Google, store: Store) -> None:
        self.google = google
        self.store = store

    def start(self, user: User) -> str:
        """Google's consent page for this user, open on their Google account."""
        state = secrets.token_urlsafe(32)
        started = Started(user, secrets.token_urlsafe(64))
        self.store.save_state(state, started)
        return self.google.consent_url(state, started.verifier, user.google_id)

    def finish(self, state: str | None, code: str | None, error: str | None) -> Outcome:
        """Google's answer at the callback: `code` when the user allowed access, `error` when they didn't."""
        started = self.store.take_state(state) if state else None
        if not started:
            return 'error'  # unknown, used or expired `state`: not a connection we started
        if error:
            return 'cancelled' if error == 'access_denied' else 'error'
        if not code:
            return 'error'
        grant = self.google.exchange(code, started.verifier)
        # Only the account the user signed in with. The dev user has none, so locally any account connects.
        expected = started.user.google_id
        if expected and grant.google_id != expected:
            self._revoke(grant.refresh_token)
            return 'wrong-account'
        # Google lets the user untick "send email" on the consent page. Then the token is no use to us.
        if SEND_SCOPE not in grant.scopes:
            self._revoke(grant.refresh_token)
            return 'missing-permission'
        self.store.save(started.user.id, grant.email, grant.refresh_token)
        return 'connected'

    def status(self, user_id: str) -> Connection | None:
        return self.store.get(user_id)

    def disconnect(self, user_id: str) -> bool:
        """Revokes the token at Google and forgets it. False when it wasn't connected."""
        token = self.store.remove(user_id)
        if token is None:
            return False
        self._revoke(token)
        return True

    def _revoke(self, token: str) -> None:
        # Best effort: the token is forgotten either way, and the user can also remove access in their Google account.
        with contextlib.suppress(GoogleError):
            self.google.revoke(token)


def create_gmail(settings: Settings) -> Gmail | None:
    """None when no Google client is set: the service runs, and the Gmail routes say it isn't set up."""
    if not settings.GOOGLE_CLIENT_ID:
        return None
    google = Google(settings.GOOGLE_CLIENT_ID, _client_secret(settings), settings.GMAIL_CALLBACK_URL)
    return Gmail(google, Store(settings))


def _client_secret(settings: Settings) -> Callable[[], str]:
    """The Google client secret, read from SSM on first use (not at startup) and kept for the instance's life."""
    given, parameter = settings.GOOGLE_CLIENT_SECRET, settings.GOOGLE_CLIENT_SECRET_PARAMETER or ''

    @functools.cache
    def secret() -> str:
        return given.get_secret_value() if given else read_secret_parameter(parameter)

    return secret


def _challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b'=').decode()


def _error_code(response: httpx.Response) -> str:
    try:
        error = response.json().get('error')
    except ValueError:
        return ''
    return error if isinstance(error, str) else ''
