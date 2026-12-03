"""Reads a job link (the site's API, else its page) and turns what it found into the form's values."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Literal

from sendoff_ai.autofill.jobposting import JobDetails, Salary, read_html
from sendoff_ai.autofill.sites import site_for
from sendoff_ai.fetch import FetchError, Page, fetch_json, fetch_page

Source = Literal['page', 'ai']

# The application's limits (backend/src/schemas.ts), so a suggestion always saves.
MAX_ROLE = MAX_COMPANY = 200
MAX_FOUND_AT = 500
MAX_NOTES = 10_000
# A salary without a stated period is taken as yearly only from this amount up; below it, it's likely hourly or monthly.
LIKELY_YEARLY = 10_000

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

    url: str
    role: str | None = None
    company: str | None = None
    salary: int | None = None
    found_at: str | None = None
    notes: str | None = None
    sources: dict[str, Source] = field(default_factory=dict)


@dataclass(frozen=True)
class Structured:
    """What the site's API or the page's own data said, and the page itself for the LLM step when one was read."""

    found_at: str
    details: JobDetails | None
    page: Page | None


def read_structured(
    url: str,
    *,
    fetch_page: Callable[[str], Page] = fetch_page,
    fetch_json: Callable[[str], object] = fetch_json,
) -> Structured:
    """Raises FetchError when the page can't be read; its message is safe to show."""
    site = site_for(url)
    link = site.rewrite(url) if site and site.rewrite else url

    if site and site.read_api:
        try:
            details = site.read_api(link, fetch_json)
        except FetchError:
            details = None  # the page may still work
        if details and details.title:
            return Structured(found_at=site.name, details=details, page=None)

    page = fetch_page(link)
    parsed = read_html(page.html)
    site = site or site_for(page.url)  # a short link may land on a known site
    details = parsed.posting
    if not details and site and site.read_page:
        details = site.read_page(page.html)
    found_at = site.name if site else (parsed.site_name or 'Company website')
    return Structured(found_at=found_at, details=details, page=page)


def suggest(details: JobDetails | None, *, url: str, found_at: str | None, source: Source = 'page') -> Suggestion:
    """The form's values from a job's details. Nothing is guessed: what the posting doesn't say stays empty."""
    details = details or JobDetails()
    values = {
        'role': _cut(details.title, MAX_ROLE),
        'company': _cut(details.company, MAX_COMPANY),
        'salary': yearly_salary(details.salaries),
        'notes': _cut(notes_for(details), MAX_NOTES),
    }
    sources: dict[str, Source] = {name: source for name, value in values.items() if value is not None}
    return Suggestion(url=url, found_at=_cut(found_at, MAX_FOUND_AT), sources=sources, **values)


def yearly_salary(salaries: tuple[Salary, ...]) -> int | None:
    """The lower end of the first yearly salary. Pay per hour or month is left for the notes, not converted."""
    for salary in salaries:
        if salary.period == 'year' or (salary.period is None and salary.min >= LIKELY_YEARLY):
            return round(salary.min)
    return None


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
