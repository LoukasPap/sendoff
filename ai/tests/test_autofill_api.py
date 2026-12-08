import json
from collections.abc import Callable
from typing import Any

import httpx
import openai
import pytest
from fastapi.testclient import TestClient

from sendoff_ai.app import create_app
from sendoff_ai.autofill import Structured
from sendoff_ai.autofill.jobposting import JobDetails, Salary
from sendoff_ai.autofill_api import BUSY, MAX_TEXT, MAX_URL, NO_JOB_IN_TEXT
from sendoff_ai.config import Settings
from sendoff_ai.fetch import UNREADABLE, FetchError, Page
from tests.fakes import REQUEST, FakeModel, answer

SIGNED_IN = {'x-dev-user-id': 'user-1'}
JOB = JobDetails(
    title='Backend Engineer',
    company='Acme',
    salaries=(Salary(min=55000, max=65000, currency='EUR', period='year'),),
)
A_PAGE = Page(url='https://acme.example/jobs/1', html='<p>Careers at Acme</p>')


class Reader:
    """A fake read_structured: gives `found`, or raises `error`, and records the links it was asked for."""

    def __init__(self, found: Structured | None = None, error: FetchError | None = None) -> None:
        self.found, self.error = found, error
        self.asked: list[str] = []

    def __call__(self, url: str) -> Structured:
        self.asked.append(url)
        if self.error:
            raise self.error
        assert self.found
        return self.found


def client(read: Callable[[str], Structured], model: FakeModel) -> TestClient:
    app = create_app(Settings(_env_file=None))
    app.state.read_job = read
    app.state.model_for = model
    return TestClient(app)


def post(app: TestClient, body: dict[str, Any], headers: dict[str, str] = SIGNED_IN) -> httpx.Response:
    return app.post('/ai/autofill', json=body, headers=headers)


def log_line(capsys: pytest.CaptureFixture[str]) -> dict[str, Any]:
    lines = capsys.readouterr().out.strip().splitlines()
    assert len(lines) == 1
    return json.loads(lines[0])


# From a link


def test_a_link_read_from_the_page(capsys: pytest.CaptureFixture[str]) -> None:
    model = FakeModel()
    read = Reader(Structured(found_at='Lever', details=JOB, page=None, via='page_data'))

    response = post(client(read, model), {'url': 'https://jobs.lever.co/acme/1'})

    assert response.status_code == 200
    assert response.json() == {
        'suggestion': {
            'url': 'https://jobs.lever.co/acme/1',
            'role': 'Backend Engineer',
            'company': 'Acme',
            'salary': 55000,
            'salaryMax': 65000,
            'foundAt': 'Lever',
            'notes': 'Salary: EUR 55,000–65,000 per year',
            'sources': {'role': 'page', 'company': 'page', 'salary': 'page', 'notes': 'page'},
        },
        'message': None,
        'paste': False,
        'busy': False,
    }
    assert model.calls == []
    log = log_line(capsys)
    assert log == {
        'event': 'autofill',
        'input': 'link',
        'site': 'Lever',
        'host': 'jobs.lever.co',
        'via': 'page_data',
        'found': ['role', 'company', 'salary', 'notes'],
        'fetch_error': None,
        'status': None,
        'llm': None,
        'ms': log['ms'],
    }


def test_the_llm_fills_what_the_page_left_empty(capsys: pytest.CaptureFixture[str]) -> None:
    page = Page(url=A_PAGE.url, html='<h1>Backend Engineer</h1><p>Acme is hiring</p>')
    model = FakeModel(answer(title='Backend Engineer', company='Acme'))

    body = post(client(Reader(Structured('Company website', None, page)), model), {'url': A_PAGE.url}).json()

    assert body['suggestion']['sources'] == {'role': 'ai', 'company': 'ai'}
    assert body['paste'] is False
    llm = log_line(capsys)['llm']
    assert llm == {'result': 'job', 'model': 'openai/gpt-oss-120b', 'in': 900, 'out': 120, 'ms': llm['ms']}


def test_a_page_without_a_role_asks_for_the_text(capsys: pytest.CaptureFixture[str]) -> None:
    model = FakeModel(answer(is_job_posting=False))
    url = 'https://www.linkedin.com/jobs/view/4485092208/?trk=public_jobs#apply'
    read = Reader(Structured(found_at='LinkedIn', details=None, page=A_PAGE))

    body = post(client(read, model), {'url': url}).json()

    assert body['message'] == UNREADABLE
    assert body['paste'] is True
    assert body['suggestion']['url'] == url
    log = log_line(capsys)
    assert log['llm']['result'] == 'not_a_job'
    # The link as read: LinkedIn's card, without the tracking query.
    assert log['link'] == 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/4485092208'


def test_a_link_that_cant_be_read_is_answered_not_raised(capsys: pytest.CaptureFixture[str]) -> None:
    url = 'https://acme.example/jobs/1?ref=board#top'

    response = post(client(Reader(error=FetchError('refused', 403)), FakeModel()), {'url': url})

    assert response.status_code == 200
    assert response.json() == {
        'suggestion': {
            'url': url,
            'role': None,
            'company': None,
            'salary': None,
            'salaryMax': None,
            'foundAt': None,
            'notes': None,
            'sources': {},
        },
        'message': FetchError('refused').message,
        'paste': True,
        'busy': False,
    }
    log = log_line(capsys)
    assert (log['fetch_error'], log['status'], log['found']) == ('refused', 403, [])
    assert log['link'] == 'https://acme.example/jobs/1?ref=board'


def test_a_busy_llm_says_so() -> None:
    busy = openai.RateLimitError('slow down', response=httpx.Response(429, request=REQUEST), body=None)
    read = Reader(Structured(found_at='Company website', details=None, page=A_PAGE))

    body = post(client(read, FakeModel(error=busy)), {'url': A_PAGE.url}).json()

    assert (body['message'], body['paste'], body['busy']) == (BUSY, True, True)


def test_a_busy_llm_isnt_busy_when_the_page_gave_the_role() -> None:
    # The LLM was only asked for the pay; the row can be reviewed as it is.
    busy = openai.RateLimitError('slow down', response=httpx.Response(429, request=REQUEST), body=None)
    page = Page(url=A_PAGE.url, html='<p>Backend Engineer at Acme, €50,000 a year</p>')
    read = Reader(
        Structured(found_at='Company website', details=JobDetails(title='Backend Engineer', company='Acme'), page=page)
    )

    body = post(client(read, FakeModel(error=busy)), {'url': A_PAGE.url}).json()

    assert (body['suggestion']['role'], body['message'], body['paste'], body['busy']) == (
        'Backend Engineer',
        None,
        False,
        False,
    )


# From pasted text


def test_pasted_text_is_read_without_fetching_the_link(capsys: pytest.CaptureFixture[str]) -> None:
    read = Reader()
    model = FakeModel(answer(title='Backend Engineer', company='Acme'))
    text = 'Backend Engineer at Acme. We are hiring.'
    url = 'https://www.indeed.com/viewjob?jk=4059757ccf5934cd'

    body = post(client(read, model), {'url': url, 'text': text}).json()

    assert read.asked == []
    assert body['suggestion']['role'] == 'Backend Engineer'
    assert body['suggestion']['foundAt'] == 'Indeed'
    assert body['suggestion']['url'] == url
    assert body['message'] is None
    log = log_line(capsys)
    assert (log['input'], log['text_length'], log['site']) == ('text', len(text), 'Indeed')
    assert 'link' not in log
    assert 'Backend Engineer' not in json.dumps(log)  # never the text


def test_pasted_text_without_a_link() -> None:
    model = FakeModel(answer(title='Backend Engineer', company='Acme'))

    body = post(client(Reader(), model), {'text': 'Backend Engineer at Acme'}).json()

    assert (body['suggestion']['role'], body['suggestion']['url'], body['suggestion']['foundAt']) == (
        'Backend Engineer',
        None,
        None,
    )


def test_pasted_text_that_isnt_a_job() -> None:
    body = post(client(Reader(), FakeModel(answer(is_job_posting=False))), {'text': 'Lunch menu'}).json()

    assert (body['message'], body['paste'], body['busy']) == (NO_JOB_IN_TEXT, True, False)


# The request


@pytest.mark.parametrize(
    'body',
    [
        {},
        {'url': '  ', 'text': ''},
        {'url': 'https://acme.example/' + 'a' * MAX_URL},
        {'text': 'a' * (MAX_TEXT + 1)},
    ],
)
def test_a_request_needs_a_link_or_text_within_limits(body: dict[str, Any]) -> None:
    response = post(client(Reader(), FakeModel()), body)

    assert response.status_code == 400
    assert response.json()['error'] == 'Invalid request.'


def test_autofill_needs_sign_in() -> None:
    response = post(client(Reader(), FakeModel()), {'url': A_PAGE.url}, headers={})

    assert response.status_code == 401
