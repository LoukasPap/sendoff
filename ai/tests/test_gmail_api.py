import logging
from collections.abc import Iterator
from typing import Any
from urllib.parse import parse_qs, urlsplit

import boto3
import httpx
import jwt
import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from moto import mock_aws

from sendoff_ai import gmail as gmail_module
from sendoff_ai.app import _without_query, create_app
from sendoff_ai.auth import User
from sendoff_ai.config import Settings
from sendoff_ai.errors import HttpError
from sendoff_ai.gmail import REVOKE_URL, SEND_SCOPE, STATE_SECONDS, TOKEN_URL, Gmail, Google, Store, _challenge
from sendoff_ai.gmail_api import NOT_SET_UP
from tests.fakes import log_line

SIGNED_IN = {'x-dev-user-id': 'user-1'}
GOOGLE_ID = '104567890123456789012'
# Signed in with Google, like on AWS: Cognito's token names the Google account.
WITH_GOOGLE = {**SIGNED_IN, 'x-test-google-id': GOOGLE_ID}
TABLE = 'ai-integrations'
KEY_ALIAS = 'alias/sendoff-ai-tokens'
CALLBACK = 'https://api.example/ai/gmail/callback'
APP_URL = 'https://app.example'
REFRESH_TOKEN = '1//refresh-token-from-google'
EMAIL = 'me@gmail.com'


class FakeGoogle:
    """Google's token and revoke endpoints. Records each request's form."""

    def __init__(self) -> None:
        self.scope = f'openid {SEND_SCOPE} https://www.googleapis.com/auth/userinfo.email'
        self.token_error: str | None = None
        self.revoke_status = 200
        # The Google account the user picks on the consent page.
        self.account = GOOGLE_ID
        self.calls: list[tuple[str, dict[str, str]]] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        form = {key: values[0] for key, values in parse_qs(request.content.decode()).items()}
        url = str(request.url)
        self.calls.append((url, form))
        if url == TOKEN_URL:
            if self.token_error:
                return httpx.Response(400, json={'error': self.token_error, 'error_description': 'Bad Request'})
            id_token = jwt.encode(
                {'email': EMAIL, 'sub': self.account}, 'unused-signing-key-for-the-fake-id-token', algorithm='HS256'
            )
            return httpx.Response(
                200,
                json={
                    'access_token': 'ya29.x',
                    'refresh_token': REFRESH_TOKEN,
                    'id_token': id_token,
                    'scope': self.scope,
                },
            )
        if url == REVOKE_URL:
            return httpx.Response(self.revoke_status)
        return httpx.Response(404)

    def urls(self) -> list[str]:
        return [url for url, _ in self.calls]


class Clock:
    def __init__(self) -> None:
        self.now = 1_800_000_000.0

    def __call__(self) -> float:
        return self.now


def settings(**overrides: Any) -> Settings:
    return Settings(
        _env_file=None,
        **{
            'GOOGLE_CLIENT_ID': 'client-id.apps.googleusercontent.com',
            'GOOGLE_CLIENT_SECRET': 'client-secret',
            'GMAIL_CALLBACK_URL': CALLBACK,
            'APP_URL': APP_URL + '/',
            'AWS_REGION': 'eu-north-1',
            **overrides,
        },
    )


@pytest.fixture
def aws(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """DynamoDB and KMS in memory, with the same table and key as Terraform creates."""
    for name in ('AWS_PROFILE', 'AWS_ENDPOINT_URL'):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv('AWS_ACCESS_KEY_ID', 'testing')
    monkeypatch.setenv('AWS_SECRET_ACCESS_KEY', 'testing')
    with mock_aws():
        boto3.client('dynamodb', region_name='eu-north-1').create_table(
            TableName=TABLE,
            KeySchema=[{'AttributeName': 'pk', 'KeyType': 'HASH'}],
            AttributeDefinitions=[{'AttributeName': 'pk', 'AttributeType': 'S'}],
            BillingMode='PAY_PER_REQUEST',
        )
        kms = boto3.client('kms', region_name='eu-north-1')
        kms.create_alias(AliasName=KEY_ALIAS, TargetKeyId=kms.create_key()['KeyMetadata']['KeyId'])
        yield


@pytest.fixture
def google() -> FakeGoogle:
    return FakeGoogle()


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def app(aws: None, google: FakeGoogle, clock: Clock) -> TestClient:
    config = settings()
    application = create_app(config)
    application.state.authenticate = signed_in_user
    secret = config.GOOGLE_CLIENT_SECRET.get_secret_value() if config.GOOGLE_CLIENT_SECRET else ''
    application.state.gmail = Gmail(
        Google(config.GOOGLE_CLIENT_ID or '', lambda: secret, CALLBACK, transport=httpx.MockTransport(google)),
        Store(config, clock=clock),
    )
    return TestClient(application, follow_redirects=False)


def signed_in_user(request: Request) -> User:
    """Dev sign-in, plus the Google account Cognito's token would name."""
    user_id = request.headers.get('x-dev-user-id')
    if not user_id:
        raise HttpError(401, 'Not signed in.')
    return User(user_id, request.headers.get('x-test-google-id'))


def connect(app: TestClient, headers: dict[str, str] = SIGNED_IN) -> dict[str, str]:
    """Starts a connection and returns the consent page's query."""
    response = app.post('/ai/gmail/connect', headers=headers)
    assert response.status_code == 200
    query = parse_qs(urlsplit(response.json()['url']).query)
    return {key: values[0] for key, values in query.items()}


def callback(app: TestClient, **query: str) -> str:
    """Google's redirect back. Returns the `gmail` outcome the site gets."""
    response = app.get('/ai/gmail/callback', params=query)
    assert response.status_code == 303
    location = urlsplit(response.headers['location'])
    assert f'{location.scheme}://{location.netloc}' == APP_URL
    return parse_qs(location.query)['gmail'][0]


def gmail_row(user_id: str = 'user-1') -> dict[str, Any] | None:
    response = boto3.client('dynamodb', region_name='eu-north-1').get_item(
        TableName=TABLE, Key={'pk': {'S': f'gmail#{user_id}'}}
    )
    return response.get('Item')


# Connecting


def test_connect_sends_the_user_to_google_for_send_only(app: TestClient) -> None:
    query = connect(app)

    assert query['client_id'] == 'client-id.apps.googleusercontent.com'
    assert query['redirect_uri'] == CALLBACK
    assert query['response_type'] == 'code'
    assert query['scope'].split() == ['openid', 'email', SEND_SCOPE]
    assert query['access_type'] == 'offline'
    assert query['prompt'] == 'consent'
    assert query['code_challenge_method'] == 'S256'
    assert len(query['state']) >= 40


def test_googles_page_opens_on_the_signed_in_account(app: TestClient) -> None:
    assert connect(app, WITH_GOOGLE)['login_hint'] == GOOGLE_ID
    # The dev user has no Google account, so Google shows its account list.
    assert 'login_hint' not in connect(app)


def test_the_signed_in_account_connects(app: TestClient) -> None:
    assert callback(app, state=connect(app, WITH_GOOGLE)['state'], code='google-code') == 'connected'
    assert app.get('/ai/gmail', headers=WITH_GOOGLE).json()['email'] == EMAIL


def test_another_google_account_is_refused(app: TestClient, google: FakeGoogle) -> None:
    google.account = '999999999999999999999'

    assert callback(app, state=connect(app, WITH_GOOGLE)['state'], code='google-code') == 'wrong-account'
    assert gmail_row() is None
    # Its token is handed back.
    assert google.calls[-1] == (REVOKE_URL, {'token': REFRESH_TOKEN})


def test_a_full_connection(app: TestClient, google: FakeGoogle, capsys: pytest.CaptureFixture[str]) -> None:
    query = connect(app)

    assert callback(app, state=query['state'], code='google-code') == 'connected'
    assert app.get('/ai/gmail', headers=SIGNED_IN).json() == {
        'connected': True,
        'email': EMAIL,
        'needsReconnect': False,
    }

    # The code was exchanged with the verifier that matches the challenge Google saw.
    url, form = google.calls[0]
    assert url == TOKEN_URL
    assert form['code'] == 'google-code'
    assert form['client_secret'] == 'client-secret'
    assert form['redirect_uri'] == CALLBACK
    assert _challenge(form['code_verifier']) == query['code_challenge']

    # Nothing private in the logs.
    logs = capsys.readouterr().out
    for private in (REFRESH_TOKEN, 'google-code', query['state'], EMAIL, 'user-1', 'client-secret'):
        assert private not in logs


def test_the_refresh_token_is_stored_encrypted_for_that_user_only(app: TestClient) -> None:
    callback(app, state=connect(app)['state'], code='google-code')

    row = gmail_row()
    assert row
    ciphertext = row['refreshToken']['B']
    assert REFRESH_TOKEN.encode() not in ciphertext

    kms = boto3.client('kms', region_name='eu-north-1')
    assert kms.decrypt(CiphertextBlob=ciphertext, EncryptionContext={'userId': 'user-1'})['Plaintext'] == (
        REFRESH_TOKEN.encode()
    )
    with pytest.raises(kms.exceptions.InvalidCiphertextException):
        kms.decrypt(CiphertextBlob=ciphertext, EncryptionContext={'userId': 'user-2'})


def test_a_state_works_only_once(app: TestClient, google: FakeGoogle) -> None:
    state = connect(app)['state']

    assert callback(app, state=state, code='google-code') == 'connected'
    assert callback(app, state=state, code='google-code') == 'error'
    assert google.urls() == [TOKEN_URL]


def test_an_expired_state_is_refused(app: TestClient, google: FakeGoogle, clock: Clock) -> None:
    state = connect(app)['state']
    clock.now += STATE_SECONDS + 1

    assert callback(app, state=state, code='google-code') == 'error'
    assert google.calls == []
    assert gmail_row() is None


@pytest.mark.parametrize('query', [{'code': 'google-code'}, {'state': 'made-up', 'code': 'google-code'}, {}])
def test_a_callback_we_did_not_start_is_refused(app: TestClient, google: FakeGoogle, query: dict[str, str]) -> None:
    assert callback(app, **query) == 'error'
    assert google.calls == []


def test_cancelling_on_googles_page(app: TestClient, google: FakeGoogle) -> None:
    state = connect(app)['state']

    assert callback(app, state=state, error='access_denied') == 'cancelled'
    assert google.calls == []
    # The state is used up anyway.
    assert callback(app, state=state, code='google-code') == 'error'


def test_unticking_send_email_saves_nothing(app: TestClient, google: FakeGoogle) -> None:
    google.scope = 'openid https://www.googleapis.com/auth/userinfo.email'

    assert callback(app, state=connect(app)['state'], code='google-code') == 'missing-permission'
    assert gmail_row() is None
    # The token we can't use is handed back.
    assert google.calls[-1] == (REVOKE_URL, {'token': REFRESH_TOKEN})


def test_google_refusing_the_code(app: TestClient, google: FakeGoogle, capsys: pytest.CaptureFixture[str]) -> None:
    google.token_error = 'invalid_grant'
    state = connect(app)['state']
    capsys.readouterr()

    assert callback(app, state=state, code='google-code') == 'error'
    assert gmail_row() is None
    line = log_line(capsys)
    assert line['result'] == 'error'
    assert line['reason'] == f'{TOKEN_URL}: 400 invalid_grant'


def test_connecting_again_replaces_the_connection(app: TestClient) -> None:
    callback(app, state=connect(app)['state'], code='first')
    callback(app, state=connect(app)['state'], code='second')

    assert app.get('/ai/gmail', headers=SIGNED_IN).json()['connected'] is True


# Status and disconnecting


def test_status_when_not_connected(app: TestClient) -> None:
    assert app.get('/ai/gmail', headers=SIGNED_IN).json() == {
        'connected': False,
        'email': None,
        'needsReconnect': False,
    }


def test_each_user_sees_only_their_own_connection(app: TestClient) -> None:
    callback(app, state=connect(app)['state'], code='google-code')

    assert app.get('/ai/gmail', headers={'x-dev-user-id': 'user-2'}).json()['connected'] is False


def test_disconnect_revokes_and_forgets_the_token(app: TestClient, google: FakeGoogle) -> None:
    callback(app, state=connect(app)['state'], code='google-code')

    assert app.delete('/ai/gmail', headers=SIGNED_IN).status_code == 204
    assert google.calls[-1] == (REVOKE_URL, {'token': REFRESH_TOKEN})
    assert gmail_row() is None
    assert app.get('/ai/gmail', headers=SIGNED_IN).json()['connected'] is False


def test_disconnect_forgets_the_token_even_when_google_fails(app: TestClient, google: FakeGoogle) -> None:
    callback(app, state=connect(app)['state'], code='google-code')
    google.revoke_status = 503

    assert app.delete('/ai/gmail', headers=SIGNED_IN).status_code == 204
    assert gmail_row() is None


def test_disconnect_when_not_connected(app: TestClient, google: FakeGoogle) -> None:
    assert app.delete('/ai/gmail', headers=SIGNED_IN).status_code == 204
    assert google.calls == []


# Sign-in and setup


@pytest.mark.parametrize(
    ('method', 'path'), [('POST', '/ai/gmail/connect'), ('GET', '/ai/gmail'), ('DELETE', '/ai/gmail')]
)
def test_these_routes_need_sign_in(app: TestClient, method: str, path: str) -> None:
    assert app.request(method, path).status_code == 401


def test_without_a_google_client_gmail_is_off() -> None:
    app = TestClient(create_app(Settings(_env_file=None)), follow_redirects=False)

    assert app.post('/ai/gmail/connect', headers=SIGNED_IN).json() == {'error': NOT_SET_UP}
    assert app.post('/ai/gmail/connect', headers=SIGNED_IN).status_code == 503
    assert app.delete('/ai/gmail', headers=SIGNED_IN).status_code == 503
    assert app.get('/ai/gmail', headers=SIGNED_IN).json()['connected'] is False
    assert app.get('/ai/gmail/callback', params={'state': 's', 'code': 'c'}).headers['location'] == (
        'http://localhost:5173/?gmail=error'
    )


def test_the_secret_is_read_from_ssm_once_when_first_needed(monkeypatch: pytest.MonkeyPatch) -> None:
    reads: list[str] = []

    def read(name: str) -> str:
        reads.append(name)
        return 'from-ssm'

    monkeypatch.setattr(gmail_module, 'read_secret_parameter', read)
    gmail = gmail_module.create_gmail(
        settings(GOOGLE_CLIENT_SECRET=None, GOOGLE_CLIENT_SECRET_PARAMETER='/sendoff/google-client-secret')
    )
    assert gmail is not None
    assert reads == []

    assert gmail.google.client_secret() == 'from-ssm'
    assert gmail.google.client_secret() == 'from-ssm'
    assert reads == ['/sendoff/google-client-secret']


def test_uvicorns_request_log_leaves_out_queries() -> None:
    def line(path: str) -> str:
        record = logging.LogRecord(
            'uvicorn.access',
            logging.INFO,
            '',
            0,
            '%s - "%s %s HTTP/%s" %d',
            ('127.0.0.1:1', 'GET', path, '1.1', 303),
            None,
        )
        assert _without_query(record)
        return record.getMessage()

    assert line('/ai/gmail/callback?state=s3cret&code=4/abc') == '127.0.0.1:1 - "GET /ai/gmail/callback HTTP/1.1" 303'
    assert line('/ai/health') == '127.0.0.1:1 - "GET /ai/health HTTP/1.1" 303'
