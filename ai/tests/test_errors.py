from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

from sendoff_ai.app import create_app
from sendoff_ai.config import Settings


class Body(BaseModel):
    role: str = Field(min_length=1)
    salary: int


def client() -> TestClient:
    app = create_app(Settings(_env_file=None))

    @app.post('/ai/echo')
    def echo(body: Body) -> Body:
        return body

    @app.get('/ai/boom')
    def boom() -> None:
        raise RuntimeError('secret internals')

    return TestClient(app, raise_server_exceptions=False)


def test_errors_use_the_node_apis_shape() -> None:
    api = client()

    assert api.get('/ai/nowhere').json() == {'error': 'Not found.'}
    assert api.delete('/ai/health').status_code == 405


def test_an_invalid_body_lists_its_issues_by_field() -> None:
    response = client().post('/ai/echo', json={'role': '', 'salary': 'lots'})

    assert response.status_code == 400
    body = response.json()
    assert body['error'] == 'Invalid request.'
    assert [issue['path'] for issue in body['issues']] == ['role', 'salary']


def test_an_unexpected_error_hides_its_details() -> None:
    response = client().get('/ai/boom')

    assert response.status_code == 500
    assert response.json() == {'error': 'Something went wrong.'}
