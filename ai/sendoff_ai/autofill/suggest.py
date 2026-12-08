"""Reads a job link or pasted text and turns what it found into the form's values.

A link is read without the LLM first (the site's API, else its page); the LLM only fills what that left empty.
"""

import math
import time
from collections.abc import Callable, Collection
from dataclasses import dataclass, field, fields, replace
from typing import Literal

from sendoff_ai.autofill.ai import Extraction, ModelFor, cut_text, extract, mentions_money, page_text
from sendoff_ai.autofill.jobposting import JobDetails, Salary, read_html
from sendoff_ai.autofill.sites import link_to_read, site_for
from sendoff_ai.fetch import FetchError, Page, fetch_json, fetch_page

Source = Literal['page', 'ai']
# Which reader found the job without the LLM: the site's API, the page's JobPosting data, or the site's own markup.
Via = Literal['api', 'page_data', 'site_markup']

# The application's limits (backend/src/schemas.ts), so a suggestion always saves.
MAX_ROLE = MAX_COMPANY = 200
MAX_FOUND_AT = 500
MAX_NOTES = 10_000
# A salary without a stated period is taken as yearly only from this amount up; below it, it's likely hourly or monthly.
LIKELY_YEARLY = 10_000
# Only pay in these currencies fills the salary fields (None: not stated); other pay is left to the notes.
FORM_CURRENCIES = frozenset({'EUR', None})
# How many times a year pay is made, for the periods the salary fields take. Hourly, daily, weekly: notes only.
TIMES_A_YEAR = {'year': 1, 'month': 12}
# Time for a whole link autofill: the Lambda has 29 s, and needs a moment to answer.
AUTOFILL_SECONDS = 26.0
# The LLM gets at most this long, and isn't asked at all with less than AI_MIN_SECONDS left.
AI_MAX_SECONDS = 8.0
AI_MIN_SECONDS = 4.0

EMPLOYMENT_TYPES = {
    'FULL_TIME': 'Full-time',
    'PART_TIME': 'Part-time',
    'CONTRACTOR': 'Contract',
    'TEMPORARY': 'Temporary',
    'INTERN': 'Internship',
    'VOLUNTEER': 'Volunteer',
    'PER_DIEM': 'Per diem',
}


@dataclass(frozen=True)
class Suggestion:
    """Values for the application form, for the user to review. `sources` says where each filled field came from."""

    url: str | None
    role: str | None = None
    company: str | None = None
    salary: int | None = None  # yearly; the low end of a range
    salary_max: int | None = None  # the high end, only when it's above `salary`
    found_at: str | None = None
    notes: str | None = None
    sources: dict[str, Source] = field(default_factory=dict)


@dataclass(frozen=True)
class Structured:
    """What the site's API or the page's own data said, and the page itself for the LLM step when one was read."""

    found_at: str
    details: JobDetails | None
    page: Page | None
    via: Via | None = None


def read_structured(
    url: str,
    *,
    fetch_page: Callable[[str], Page] = fetch_page,
    fetch_json: Callable[[str], object] = fetch_json,
) -> Structured:
    """Raises FetchError when the page can't be read; its message is safe to show."""
    site = site_for(url)
    link = link_to_read(url)

    if site and site.read_api:
        try:
            details = site.read_api(link, fetch_json)
        except FetchError:
            details = None  # the page may still work
        if details and details.title:
            return Structured(found_at=site.name, details=details, page=None, via='api')

    page = fetch_page(link)
    parsed = read_html(page.html)
    site = site or site_for(page.url)  # a short link may land on a known site
    details = parsed.posting
    via: Via = 'page_data'
    if not details and site and site.read_page:
        details, via = site.read_page(page.html), 'site_markup'
    found_at = site.name if site else (parsed.site_name or 'Company website')
    return Structured(found_at=found_at, details=details, page=page, via=via if details else None)


@dataclass(frozen=True)
class Autofill:
    """The suggestion, and for the logs which reader found the job and how the LLM went (None when not needed)."""

    suggestion: Suggestion
    ai: Extraction | None = None
    via: Via | None = None


def autofill_link(
    url: str,
    *,
    model_for: ModelFor,
    read: Callable[[str], Structured] = read_structured,
    clock: Callable[[], float] = time.monotonic,
) -> Autofill:
    """Raises FetchError when the link can't be read; its message is safe to show."""
    started = clock()
    found = read(url)
    details = found.details or JobDetails()
    ai = None
    # The LLM reads the page when the role or company is missing, or the pay is missing but the text has some.
    if found.page and not (details.title and details.company and details.salaries):
        text = page_text(found.page.html)
        if text and (not (details.title and details.company) or mentions_money(text)):
            left = AUTOFILL_SECONDS - (clock() - started)
            if left < AI_MIN_SECONDS:
                ai = Extraction(None, error='no_time')
            else:
                # Whole seconds: LangChain keeps an HTTP client per timeout, so a few values keep reusing them.
                ai = extract(text, model_for(min(AI_MAX_SECONDS, math.floor(left))))
    merged, from_ai = merge(details, ai.details if ai else None)
    return Autofill(suggest(merged, url=url, found_at=found.found_at, from_ai=from_ai), ai, found.via)


def autofill_text(text: str, *, url: str | None, model_for: ModelFor) -> Autofill:
    """The job in text the user pasted, read by the LLM. `url` is the link they gave, if any."""
    ai = extract(cut_text(text), model_for(AI_MAX_SECONDS))
    site = site_for(url) if url else None
    found_at = site.name if site else None
    details = ai.details or JobDetails()
    return Autofill(suggest(details, url=url, found_at=found_at, from_ai=_ALL_FIELDS if ai.details else ()), ai)


def merge(found: JobDetails, ai: JobDetails | None) -> tuple[JobDetails, frozenset[str]]:
    """`found` with its empty fields filled from the LLM's answer, and the names of the fields that were."""
    if not ai:
        return found, frozenset()
    filled = {name for name in _ALL_FIELDS if not getattr(found, name) and getattr(ai, name)}
    return replace(found, **{name: getattr(ai, name) for name in filled}), frozenset(filled)


_ALL_FIELDS = frozenset(field.name for field in fields(JobDetails))
# The JobDetails fields each form field is made from, to say whether it came from the LLM.
_MADE_FROM = {
    'role': {'title'},
    'company': {'company'},
    'salary': {'salaries'},
    'notes': {'locations', 'remote', 'remote_regions', 'employment_types', 'salaries', 'date_posted'},
}


def suggest(
    details: JobDetails | None, *, url: str | None, found_at: str | None, from_ai: Collection[str] = ()
) -> Suggestion:
    """The form's values from a job's details. Nothing is guessed: what the posting doesn't say stays empty.

    `from_ai` names the JobDetails fields the LLM filled; a form field made from any of them is marked 'ai'.
    `sources['salary']` covers both salary fields.
    """
    details = details or JobDetails()
    salary, salary_max = yearly_salary(details.salaries)
    values = {
        'role': _cut(details.title, MAX_ROLE),
        'company': _cut(details.company, MAX_COMPANY),
        'salary': salary,
        'notes': _cut(notes_for(details), MAX_NOTES),
    }
    sources: dict[str, Source] = {
        name: 'ai' if _MADE_FROM[name] & set(from_ai) else 'page' for name, value in values.items() if value is not None
    }
    return Suggestion(url=url, found_at=_cut(found_at, MAX_FOUND_AT), salary_max=salary_max, sources=sources, **values)


def yearly_salary(salaries: tuple[Salary, ...]) -> tuple[int | None, int | None]:
    """The first salary the fields can take, as yearly (low, high); high is None unless above low.

    Only yearly or monthly pay (monthly times 12) in euros or no stated currency. Pay per hour, day or week, or in
    another currency, stays in the notes only. Without a period, an amount is yearly only from LIKELY_YEARLY up.
    """
    for salary in salaries:
        if salary.currency not in FORM_CURRENCIES:
            continue
        period = salary.period or ('year' if salary.min >= LIKELY_YEARLY else None)
        times = TIMES_A_YEAR.get(period) if period else None
        if times:
            low, high = round(salary.min * times), round(salary.max * times)
            return low, (high if high > low else None)
    return None, None


def notes_for(details: JobDetails) -> str | None:
    """What the posting says that has no field of its own, one fact per line."""
    lines = []
    if details.locations or details.remote:
        place = '; '.join(details.locations)
        # "Remote, Canada" already says it; only add Remote when no location does.
        if details.remote and not any('remote' in location.lower() for location in details.locations):
            regions = ', '.join(details.remote_regions)
            remote = f'Remote ({regions})' if regions else 'Remote'
            place = f'{remote}; {place}' if place else remote
        lines.append(f'Location: {place}')
    if details.employment_types:
        kinds = (EMPLOYMENT_TYPES.get(kind, kind.replace('_', ' ').capitalize()) for kind in details.employment_types)
        lines.append(f'Type: {", ".join(kinds)}')
    lines.extend(f'Salary: {_salary_text(salary)}' for salary in details.salaries)
    if details.date_posted:
        lines.append(f'Posted: {details.date_posted}')
    return '\n'.join(lines) or None


def _salary_text(salary: Salary) -> str:
    amounts = _money(salary.min) if salary.min == salary.max else f'{_money(salary.min)}–{_money(salary.max)}'
    text = f'{salary.currency} {amounts}' if salary.currency else amounts
    if salary.period:
        text += f' per {salary.period}'
    return f'{text} ({salary.label})' if salary.label else text


def _money(value: float) -> str:
    return f'{value:,.0f}' if value == int(value) else f'{value:,.2f}'


def _cut(text: str | None, limit: int) -> str | None:
    if not text:
        return None
    return text if len(text) <= limit else text[: limit - 1].rstrip() + '…'
