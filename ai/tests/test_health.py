from fastapi.testclient import TestClient

from sendoff_ai.app import create_app
from sendoff_ai.config import Settings
from sendoff_ai.lambda_api import handler


def client(**overrides: object) -> TestClient:
    return TestClient(create_app(Settings(_env_file=None, **overrides)))


def test_health_answers_ok() -> None:
    response = client().get('/ai/health')

    assert response.status_code == 200
    assert response.json() == {'status': 'ok'}


def test_routes_outside_ai_are_not_served() -> None:
    assert client().get('/health').status_code == 404


def test_cors_allows_the_configured_origin_only() -> None:
    app = client(CORS_ORIGINS='https://sendoff.example')

    allowed = app.get('/ai/health', headers={'origin': 'https://sendoff.example'})
    other = app.get('/ai/health', headers={'origin': 'https://evil.example'})

    assert allowed.headers['access-control-allow-origin'] == 'https://sendoff.example'
    assert 'access-control-allow-origin' not in other.headers


def test_docs_are_hidden_in_production() -> None:
    assert client(ENV='development').get('/ai/docs').status_code == 200
    # Production refuses dev auth, so this one checks real tokens (never called here).
    production = client(
        ENV='production', AUTH_MODE='cognito', COGNITO_USER_POOL_ID='eu-central-1_X', COGNITO_CLIENT_ID='c'
    )
    assert production.get('/ai/docs').status_code == 404


def test_lambda_handler_serves_an_api_gateway_event() -> None:
    # The shape API Gateway HTTP APIs send (payload format 2.0), trimmed to what Mangum reads.
    event = {
        'version': '2.0',
        'routeKey': 'ANY /ai/{proxy+}',
        'rawPath': '/ai/health',
        'rawQueryString': '',
        'headers': {'host': 'api.example'},
        'requestContext': {
            'http': {'method': 'GET', 'path': '/ai/health', 'protocol': 'HTTP/1.1', 'sourceIp': '127.0.0.1'},
            'stage': '$default',
        },
        'isBase64Encoded': False,
    }

    response = handler(event, None)

    assert response['statusCode'] == 200
    assert response['body'] == '{"status":"ok"}'
