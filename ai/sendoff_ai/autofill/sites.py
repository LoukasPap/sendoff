"""What's different about particular job sites. Most need nothing: their pages carry JobPosting data.

Each site is one entry in `SITES`: the name shown as "Found at", its domains, and optionally
- `rewrite`: turns the link a user copied into one that can be read without signing in;
- `read_api`: reads the job from the site's public API instead of its page;
- `read_page`: reads the job from the page's own markup, for sites whose pages carry no JobPosting data.
Adding a site is adding an entry; `site_for` picks the entry for a link.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import parse_qs, urlsplit

from sendoff_ai.autofill.jobposting import (
    JobDetails,
    Period,
    Salary,
    amount,
    clean,
    currency_code,
    date_only,
    employment_types,
    period_from_text,
)

FetchJson = Callable[[str], object]


@dataclass(frozen=True)
class Site:
    name: str
    domains: tuple[str, ...]  # each also matches its subdomains
    rewrite: Callable[[str], str] | None = None
    read_api: Callable[[str, FetchJson], JobDetails | None] | None = None
    read_page: Callable[[str], JobDetails | None] | None = None

    def matches(self, host: str) -> bool:
        return any(host == domain or host.endswith('.' + domain) for domain in self.domains)


# LinkedIn


def linkedin_job_id(url: str) -> str | None:
    """The job a LinkedIn link is about.

    Links copied while signed in point at a search or a list with `?currentJobId=…`; others at the job's own page.
    """
    parts = urlsplit(url)
    job_id = parse_qs(parts.query).get('currentJobId', [None])[0]
    if not job_id:
        # /jobs/view/4477298304, /jobs/view/data-engineer-at-acme-4477298304, /comm/jobs/view/… (from emails)
        match = re.search(r'/jobs/view/(?:[^/?#]*-)?(\d+)', parts.path)
        job_id = match.group(1) if match else None
    return job_id if job_id and job_id.isdigit() else None


def linkedin_job_card_link(url: str) -> str:
    """LinkedIn's small public page for one job, readable without signing in.

    It has the job's card and description for every posting, while the full `/jobs/view/{id}` page only sometimes
    has JobPosting data, and lists other jobs' salaries that could be mistaken for this one's.
    """
    job_id = linkedin_job_id(url)
    return f'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{job_id}' if job_id else url


def read_linkedin_card(markup: str) -> JobDetails | None:
    """Role, company, location, job type and the employer's pay range from the job card. A salary written only
    in the description's text is left for the LLM step."""
    parser = _LinkedInCard()
    parser.feed(markup)
    parser.close()
    title = clean(parser.first('title'))
    if not title:
        return None
    location = clean(parser.first('location'))
    pay = _linkedin_pay(parser.first('pay'), parser.first('pay label'))
    return JobDetails(
        title=title,
        company=clean(parser.first('company')),
        locations=(location,) if location else (),
        remote=bool(location and 'remote' in location.lower()),
        employment_types=employment_types(parser.criteria.get('employment type')),
        salaries=(pay,) if pay else (),
    )


# How the card writes a range: "€2,300.00/mo - €3,300.00/mo", "$50.00/hr". An unknown symbol gets no currency.
_PAY_UNITS: dict[str, Period] = {'yr': 'year', 'mo': 'month', 'wk': 'week', 'day': 'day', 'hr': 'hour'}
_PAY_SYMBOLS = {'€': 'EUR', '£': 'GBP', '$': 'USD'}


def _linkedin_pay(text: str | None, label: str | None) -> Salary | None:
    if not text:
        return None
    sides = text.split(' - ')
    low, high = amount(sides[0]), amount(sides[-1])
    if not (low and high):
        return None
    unit = re.search(r'/\s*(\w+)', text)
    return Salary(
        min=low,
        max=high,
        currency=_PAY_SYMBOLS.get(text[0]),
        period=_PAY_UNITS.get(unit.group(1).lower()) if unit else None,
        label=clean(label),
    )


# The parts of LinkedIn's job card, by class name.
_CARD_CLASSES = {
    'top-card-layout__title': 'title',
    'topcard__org-name-link': 'company',
    'description__job-criteria-subheader': 'criterion',  # "Employment type"
    'description__job-criteria-text': 'value',  # "Full-time"
    'compensation__salary': 'pay',  # "€2,300.00/mo - €3,300.00/mo", set by the employer for this job
    'compensation__heading': 'pay label',  # "Base pay range"
}
# Elements that never have an end tag.
_VOID_TAGS = frozenset({'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr'})


class _LinkedInCard(HTMLParser):
    """Collects the text of the card's parts, found by their class names."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.found: list[tuple[str, str]] = []  # (part, text), in page order
        self.criteria: dict[str, str] = {}  # "employment type" → "Full-time"
        self._open: list[tuple[str, str | None, list[str]]] = []  # (tag, part, text) of the elements we're in

    def first(self, part: str) -> str | None:
        return next((text for name, text in self.found if name == part), None)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _VOID_TAGS:
            return
        classes = (dict(attrs).get('class') or '').split()
        part = next((_CARD_CLASSES[name] for name in classes if name in _CARD_CLASSES), None)
        # The location is the bulleted detail; the applicant count is bulleted too, but it's metadata.
        if not part and 'topcard__flavor--bullet' in classes and 'topcard__flavor--metadata' not in classes:
            part = 'location'
        self._open.append((tag, part, []))

    def handle_data(self, data: str) -> None:
        for _, part, text in self._open:
            if part:
                text.append(data)

    def handle_endtag(self, tag: str) -> None:
        # Close back to the matching start tag; real pages leave some tags unclosed.
        for index in range(len(self._open) - 1, -1, -1):
            if self._open[index][0] == tag:
                for _, part, text in reversed(self._open[index:]):
                    if part:
                        self._done(part, ' '.join(''.join(text).split()))
                del self._open[index:]
                return

    def _done(self, part: str, text: str) -> None:
        if part == 'value' and self.found and self.found[-1][0] == 'criterion':
            self.criteria[self.found[-1][1].lower()] = text
        self.found.append((part, text))


# Greenhouse


def greenhouse_api_link(url: str) -> str | None:
    """The public API address for a job on a Greenhouse board, when the link says which board and job."""
    parts = urlsplit(url)
    if parts.hostname not in ('boards.greenhouse.io', 'job-boards.greenhouse.io'):
        return None  # custom career domains (…?gh_jid=123) don't say which board; their page is read instead
    query = parse_qs(parts.query)
    match = re.fullmatch(r'/([\w-]+)/jobs/(\d+)/?', parts.path)
    if match:
        board, job_id = match.groups()
    elif parts.path.rstrip('/') == '/embed/job_app' and query.get('for') and query.get('token'):
        board, job_id = query['for'][0], query['token'][0]
    else:
        return None
    if not (re.fullmatch(r'[\w-]+', board) and job_id.isdigit()):
        return None
    return f'https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{job_id}?pay_transparency=true'


def read_greenhouse(url: str, fetch_json: FetchJson) -> JobDetails | None:
    """Greenhouse pages carry no JobPosting data, but its public jobs API has the same facts (no key needed)."""
    api_link = greenhouse_api_link(url)
    if not api_link:
        return None
    data = fetch_json(api_link)
    if not isinstance(data, dict):
        return None
    location = data.get('location')
    location_name = clean(location.get('name')) if isinstance(location, dict) else None
    locations = tuple(part.strip() for part in re.split(r'[|;]', location_name or '') if part.strip())
    return JobDetails(
        title=clean(data.get('title')),
        company=clean(data.get('company_name')),
        locations=locations,
        remote=bool(location_name and 'remote' in location_name.lower()),
        salaries=tuple(salary for pay in data.get('pay_input_ranges') or [] if (salary := _greenhouse_pay(pay))),
        date_posted=date_only(data.get('first_published')),
    )


def _greenhouse_pay(pay: object) -> Salary | None:
    if not isinstance(pay, dict):
        return None
    low, high = (number / 100 if (number := amount(pay.get(key))) else None for key in ('min_cents', 'max_cents'))
    low, high = low or high, high or low
    if not (low and high):
        return None
    label = (clean(pay.get('title')) or '').rstrip(' :') or None  # "Annual Salary:" reads as a label
    return Salary(
        min=low,
        max=high,
        currency=currency_code(pay.get('currency_type')),
        period=period_from_text(label),
        label=label,
    )


SITES: tuple[Site, ...] = (
    Site('LinkedIn', ('linkedin.com',), rewrite=linkedin_job_card_link, read_page=read_linkedin_card),
    Site('Greenhouse', ('greenhouse.io',), read_api=read_greenhouse),
    Site('Lever', ('lever.co',)),
    Site('Ashby', ('ashbyhq.com',)),
    Site('Indeed', ('indeed.com',)),
    Site('Glassdoor', ('glassdoor.com', 'glassdoor.co.uk', 'glassdoor.de', 'glassdoor.fr')),
    Site('Workday', ('myworkdayjobs.com', 'myworkdaysite.com')),
    Site('SmartRecruiters', ('smartrecruiters.com',)),
    Site('Workable', ('workable.com',)),
    Site('Teamtailor', ('teamtailor.com',)),
    Site('Recruitee', ('recruitee.com',)),
    Site('Personio', ('jobs.personio.de', 'jobs.personio.com')),
    Site('BambooHR', ('bamboohr.com',)),
    Site('JazzHR', ('applytojob.com',)),
    Site('Wellfound', ('wellfound.com',)),
    Site('Welcome to the Jungle', ('welcometothejungle.com',)),
    Site('Remote OK', ('remoteok.com',)),
    Site('We Work Remotely', ('weworkremotely.com',)),
    Site('XING', ('xing.com',)),
    Site('StepStone', ('stepstone.de', 'stepstone.com')),
    Site('Monster', ('monster.com',)),
    Site('Kariera.gr', ('kariera.gr',)),
    Site('xe.gr', ('xe.gr',)),
)


def link_to_read(url: str) -> str:
    """The link autofill reads for `url`: the one its site's `rewrite` gives, if it has one."""
    site = site_for(url)
    return site.rewrite(url) if site and site.rewrite else url


def site_for(url: str) -> Site | None:
    try:
        host = (urlsplit(url).hostname or '').lower()
    except ValueError:
        return None
    return next((site for site in SITES if site.matches(host)), None)
