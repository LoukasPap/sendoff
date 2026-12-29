"""Fakes shared by the tests: an LLM that answers without calling a provider, and the log line a route writes."""

import json
from typing import Any

import httpx
import pytest
from langchain_core.messages import AIMessage

from sendoff_ai.autofill.ai import Extracted


def answer(**fields: Any) -> Extracted:
    """An LLM answer: a job posting with nothing filled, plus `fields`."""
    empty = {
        'is_job_posting': True,
        'title': None,
        'company': None,
        'locations': [],
        'remote': False,
        'employment_types': [],
        'salaries': [],
    }
    return Extracted.model_validate(empty | fields)


def pay(low: float, high: float, **fields: Any) -> dict[str, Any]:
    return {'min': low, 'max': high, 'currency': None, 'period': None, 'label': None} | fields


class FakeModel:
    """Stands in for the chat model: answers with `parsed`, or raises `error`, and records what it was asked."""

    def __init__(self, parsed: Extracted | None = None, *, error: Exception | None = None) -> None:
        self.parsed = parsed
        self.error = error
        self.calls: list[list[tuple[str, str]]] = []
        self.timeouts: list[float] = []

    def __call__(self, seconds: float) -> 'FakeModel':  # as a ModelFor
        self.timeouts.append(seconds)
        return self

    def with_structured_output(self, schema: type, **options: Any) -> 'FakeModel':
        assert schema is Extracted
        assert options == {'method': 'json_schema', 'strict': True, 'include_raw': True}
        return self

    def invoke(self, messages: list[tuple[str, str]]) -> dict[str, Any]:
        self.calls.append(messages)
        if self.error:
            raise self.error
        raw = AIMessage(
            content='',
            usage_metadata={'input_tokens': 900, 'output_tokens': 120, 'total_tokens': 1020},
            response_metadata={'model_name': 'openai/gpt-oss-120b'},
        )
        return {'raw': raw, 'parsed': self.parsed, 'parsing_error': None}


REQUEST = httpx.Request('POST', 'https://api.groq.com/openai/v1/chat/completions')


def log_line(capsys: pytest.CaptureFixture[str]) -> dict[str, Any]:
    """The one JSON line a request wrote to stdout."""
    lines = capsys.readouterr().out.strip().splitlines()
    assert len(lines) == 1
    return json.loads(lines[0])
