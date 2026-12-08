"""`POST /ai/autofill`: suggested values for a new application, from a job link or text the user pasted.

A link that can't be read is an expected answer, not an error: the route answers 200 with whatever was found, a
message saying why the role is missing, and `paste` to ask the user for the job's text instead.
"""

import json
import time
from typing import Literal, Self
from urllib.parse import urlsplit, urlunsplit

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

from sendoff_ai.auth import CurrentUser
from sendoff_ai.autofill import Autofill, Suggestion, autofill_link, autofill_text
from sendoff_ai.autofill.ai import Extraction
from sendoff_ai.autofill.sites import link_to_read, site_for
from sendoff_ai.fetch import UNREADABLE, FetchError

router = APIRouter(prefix='/ai')

MAX_URL = 2000  # as the Node API's form
MAX_TEXT = 50_000  # the LLM reads only the first 20k; more than this isn't a job description

BUSY = 'Autofill is busy right now. Try again in a minute.'
NO_JOB_IN_TEXT = 'We couldn’t find a job posting in that text.'


class AutofillRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    url: str | None = Field(default=None, max_length=MAX_URL)
    text: str | None = Field(default=None, max_length=MAX_TEXT)

    @model_validator(mode='after')
    def _link_or_text(self) -> Self:
        self.url, self.text = self.url or None, self.text or None
        if not (self.url or self.text):
            raise ValueError('Give a link or the job’s text.')
        return self


class SuggestionOut(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    url: str | None
    role: str | None
    company: str | None
    salary: int | None  # yearly, in euros; the low end of a range
    salary_max: int | None  # the high end, only when above `salary`; `sources['salary']` covers both
    found_at: str | None
    notes: str | None
    # Where each filled field came from; the form marks 'ai' ones for the user to check.
    sources: dict[str, Literal['page', 'ai']]


class AutofillAnswer(BaseModel):
    suggestion: SuggestionOut
    message: str | None  # why the role is missing; None when it was found
    paste: bool  # no role: ask the user to paste the job's text
    # No role because our LLM provider was at its limit: the same request will likely work in a minute.
    busy: bool


@router.post('/autofill', response_model=AutofillAnswer)
def autofill(body: AutofillRequest, request: Request, _user: CurrentUser) -> AutofillAnswer:
    """Reads the link (the site's API or page, then the LLM for what's missing), or the pasted text with the LLM."""
    state = request.app.state
    started = time.monotonic()
    result: Autofill | None = None
    error: FetchError | None = None
    try:
        if body.text:
            result = autofill_text(body.text, url=body.url, model_for=state.model_for)
        else:
            assert body.url  # the request has one or the other
            result = autofill_link(body.url, model_for=state.model_for, read=state.read_job)
    except FetchError as failure:
        error = failure

    suggestion = result.suggestion if result else Suggestion(url=body.url)
    no_role = suggestion.role is None
    busy = no_role and bool(result and result.ai and result.ai.error == 'busy')
    log_autofill(body, result, error, ms=round((time.monotonic() - started) * 1000))
    return AutofillAnswer(
        suggestion=SuggestionOut(**vars(suggestion)),
        message=_why_no_role(body, error, busy) if no_role else None,
        paste=no_role,
        busy=busy,
    )


def _why_no_role(body: AutofillRequest, error: FetchError | None, busy: bool) -> str:
    if error:
        return error.message
    if busy:
        return BUSY
    return NO_JOB_IN_TEXT if body.text else UNREADABLE


# The log line

_FORM_FIELDS = ('role', 'company', 'salary', 'notes')


def log_autofill(body: AutofillRequest, result: Autofill | None, error: FetchError | None, *, ms: int) -> None:
    """One JSON line per autofill, to stdout and so CloudWatch, to see what works and re-check what failed.

    Never the page, the pasted text or anything about the user. The link only when a link failed, as read.
    """
    suggestion = result.suggestion if result else None
    site = site_for(body.url) if body.url else None
    line: dict[str, object] = {
        'event': 'autofill',
        'input': 'text' if body.text else 'link',
        'site': site.name if site else None,
        'host': _host(body.url),
        'via': result.via if result else None,
        'found': [name for name in _FORM_FIELDS if suggestion and getattr(suggestion, name) is not None],
        'fetch_error': error.reason if error else None,
        'status': error.status if error else None,
        'llm': _llm(result.ai) if result else None,
        'ms': ms,
    }
    if body.text:
        line['text_length'] = len(body.text)
    elif body.url and not (suggestion and suggestion.role):
        line['link'] = _logged_link(body.url)
    print(json.dumps(line, ensure_ascii=False), flush=True)  # noqa: T201 - Lambda sends stdout to CloudWatch


def _llm(ai: Extraction | None) -> dict[str, object] | None:
    if ai is None:
        return None  # not needed
    result = ai.error or ('job' if ai.details else 'not_a_job')
    usage = ai.usage
    if not usage:
        return {'result': result}
    return {
        'result': result,
        'model': usage.model,
        'in': usage.input_tokens,
        'out': usage.output_tokens,
        'ms': usage.ms,
    }


def _host(url: str | None) -> str | None:
    try:
        return urlsplit(url).hostname if url else None
    except ValueError:
        return None


def _logged_link(url: str) -> str:
    """The link as read (LinkedIn's card link carries no tracking tokens), without its #fragment."""
    link = link_to_read(url)
    try:
        return urlunsplit(urlsplit(link)._replace(fragment=''))
    except ValueError:
        return link[:MAX_URL]
