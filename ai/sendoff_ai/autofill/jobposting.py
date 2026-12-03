"""Reads a job's details from the schema.org `JobPosting` data that job sites embed in their pages for search engines.

Lever, Ashby, LinkedIn, Workday, SmartRecruiters and many career sites put a `<script type="application/ld+json">`
block in each posting. Reading it needs no LLM, so it's free, instant and exact. The data is written by many
different sites, so every field is optional and comes in several shapes; anything unexpected is skipped, not fatal.
"""

import html
import json
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Literal, get_args

Period = Literal['year', 'month', 'week', 'day', 'hour']

PERIODS: dict[str, Period] = {period.upper(): period for period in get_args(Period)}  # unit codes, e.g. YEAR
# Above any real salary, even yearly ones in currencies like IDR or KRW; anything larger is junk.
MAX_AMOUNT = 1e12

# strict=False allows raw line breaks inside strings, which many sites leave in descriptions.
_JSON = json.JSONDecoder(strict=False)


@dataclass(frozen=True)
class Salary:
    min: float  # both are set; a single amount is min == max
    max: float
    currency: str | None = None
    period: Period | None = None
    label: str | None = None  # e.g. "United States Salary Range", when a site lists several


@dataclass(frozen=True)
class JobDetails:
    title: str | None = None
    company: str | None = None
    locations: tuple[str, ...] = ()
    remote: bool = False
    remote_regions: tuple[str, ...] = ()  # where a remote employee may live
    employment_types: tuple[str, ...] = ()  # schema.org codes, e.g. FULL_TIME
    salaries: tuple[Salary, ...] = ()
    date_posted: str | None = None  # YYYY-MM-DD


@dataclass(frozen=True)
class ParsedPage:
    posting: JobDetails | None
    site_name: str | None  # from <meta property="og:site_name">


def read_html(markup: str) -> ParsedPage:
    """The first job posting on the page that has a title, and the site's own name."""
    parser = _Parser()
    parser.feed(markup)
    parser.close()
    posting = next(
        (details for data in _postings(parser.blocks) if (details := job_details(data)).title),
        None,
    )
    return ParsedPage(posting=posting, site_name=clean(parser.site_name))


def job_details(data: dict) -> JobDetails:
    remote = 'TELECOMMUTE' in str(data.get('jobLocationType', '')).upper()
    return JobDetails(
        title=clean(data.get('title')),
        company=_name(data.get('hiringOrganization')),
        locations=tuple(_unique(_place(place) for place in _as_list(data.get('jobLocation')))),
        remote=remote,
        remote_regions=tuple(_unique(_name(region) for region in _as_list(data.get('applicantLocationRequirements')))),
        employment_types=employment_types(data.get('employmentType')),
        salaries=tuple(salary for amount in _as_list(data.get('baseSalary')) if (salary := _salary(amount))),
        date_posted=date_only(data.get('datePosted')),
    )


def employment_types(value: object) -> tuple[str, ...]:
    """schema.org-style codes from a list or "Full-time, Part time": FULL_TIME, PART_TIME."""
    return tuple(
        _unique(
            part.strip().upper().replace('-', '_').replace(' ', '_')
            for kind in _as_list(value)
            if isinstance(kind, str)
            for part in kind.split(',')
        )
    )


def clean(value: object) -> str | None:
    """Plain text: entities decoded (`&amp;` → `&`), tags dropped, whitespace collapsed. None when empty."""
    if not isinstance(value, str):
        return None
    text = html.unescape(re.sub(r'<[^>]+>', ' ', html.unescape(value)))
    text = ' '.join(text.split())
    return text or None


def currency_code(value: object) -> str | None:
    """An ISO currency code, e.g. EUR, however the site cased it."""
    code = clean(value)
    return code.upper() if code else None


def date_only(value: object) -> str | None:
    match = re.match(r'\d{4}-\d{2}-\d{2}', value) if isinstance(value, str) else None
    return match.group(0) if match else None


def amount(value: object) -> float | None:
    """A number from 120000, "120000.00", "$120,000", "1.500€", "17.850,00" or "85k". None when there isn't one."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        number = float(value)
    elif isinstance(value, str):
        match = re.search(r'\d[\d,.\s]*', value)
        if not match:
            return None
        number = _number(match.group(0))
        # "85k" is thousands; "45 000 kr" is kronor.
        if re.match(r'\s*[kK](?![^\W\d_])', value[match.end() :]):
            number *= 1000
    else:
        return None
    # Infinity, or a number too large to be any salary, would break rounding and saving.
    return number if 0 <= number <= MAX_AMOUNT else None


def _number(text: str) -> float:
    """Reads both 1,500.50 and 1.500,50: a last separator followed by exactly three digits is a thousands one,
    any other last separator is the decimal point, and all the others are thousands separators."""
    digits = re.sub(r'\s', '', text).rstrip('.,')
    last = max(digits.rfind('.'), digits.rfind(','))
    if last == -1 or len(digits) - last - 1 == 3:
        return float(re.sub(r'[.,]', '', digits))
    return float(re.sub(r'[.,]', '', digits[:last]) + '.' + digits[last + 1 :])


def period_from_text(text: str | None) -> Period | None:
    """A pay period from a unit code (YEAR) or words (Annual Salary, per hour)."""
    if not text:
        return None
    if code := PERIODS.get(text.strip().upper()):
        return code
    words = text.lower()
    for key, period in (('annual', 'year'), ('year', 'year'), ('month', 'month'), ('week', 'week'), ('hour', 'hour')):
        if key in words:
            return period
    if 'daily' in words or 'per day' in words:
        return 'day'
    return None


# Finding the data blocks


class _Parser(HTMLParser):
    """Collects the JSON-LD blocks and og:site_name. The built-in parser copes with the broken HTML real pages have."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[str] = []
        self.site_name: str | None = None
        self._in_json_ld = False
        self._buffer: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag not in ('script', 'meta'):
            return  # the only tags read; skipping the rest early matters on large pages
        attributes = {name.lower(): value or '' for name, value in attrs}
        if tag == 'script' and attributes.get('type', '').split(';')[0].strip().lower() == 'application/ld+json':
            self._in_json_ld = True
            self._buffer = []
        elif tag == 'meta' and attributes.get('property', '').lower() == 'og:site_name' and not self.site_name:
            self.site_name = attributes.get('content')

    def handle_data(self, data: str) -> None:
        if self._in_json_ld:
            self._buffer.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == 'script' and self._in_json_ld:
            self.blocks.append(''.join(self._buffer))
            self._in_json_ld = False


def _postings(blocks: list[str]) -> Iterator[dict]:
    for block in blocks:
        data = _json_in(block)
        if data is not None:  # one broken block shouldn't hide a good one
            yield from _find_postings(data)


def _json_in(block: str) -> object:
    """The JSON in a block, ignoring whatever wraps it: some sites still put it inside `//<![CDATA[ … //]]>` (xe.gr)
    or `<!-- … -->`. Decoding starts at the first `{` or `[` and stops where the JSON ends. None when there's none."""
    for start in sorted(i for i in (block.find('{'), block.find('[')) if i >= 0):
        try:
            return _JSON.raw_decode(block, start)[0]
        except ValueError:
            continue  # e.g. the `[` of `<![CDATA[`
    return None


def _find_postings(data: object) -> Iterator[dict]:
    if isinstance(data, list):
        for item in data:
            yield from _find_postings(item)
    elif isinstance(data, dict):
        types = _as_list(data.get('@type'))
        if any(isinstance(kind, str) and kind.rsplit('/', 1)[-1] == 'JobPosting' for kind in types):
            yield data
        elif '@graph' in data:
            yield from _find_postings(data['@graph'])


# Field shapes


def _as_list(value: object) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def _unique(values: Iterable[str | None]) -> list[str]:
    return list(dict.fromkeys(value for value in values if value))


def _name(value: object) -> str | None:
    """An organization or country: either a plain string or an object with a name."""
    if isinstance(value, list):
        value = value[0] if value else None
    if isinstance(value, dict):
        value = value.get('name')
    return clean(value)


def _place(place: object) -> str | None:
    """ "Athens, Attica, GR" from a Place, its PostalAddress, or a plain string."""
    if isinstance(place, str):
        return clean(place)
    if not isinstance(place, dict):
        return None
    address = place.get('address', place)
    if isinstance(address, str):
        return clean(address)
    if not isinstance(address, dict):
        return _name(place)
    parts = [
        clean(address.get('addressLocality')),
        clean(address.get('addressRegion')),
        _name(address.get('addressCountry')),
    ]
    # Some sites repeat the city as the region.
    return ', '.join(_unique(parts)) or _name(place)


def _salary(value: object) -> Salary | None:
    """A MonetaryAmount: its value may be a number, a string, or a QuantitativeValue with a range and a unit."""
    if not isinstance(value, dict):
        number = amount(value)
        return Salary(min=number, max=number) if number else None

    inner = value.get('value')
    unit = value.get('unitText')
    if isinstance(inner, dict):
        unit = inner.get('unitText') or unit
        low = amount(inner.get('minValue'))
        high = amount(inner.get('maxValue'))
        single = amount(inner.get('value'))
    else:
        low, high, single = amount(value.get('minValue')), amount(value.get('maxValue')), amount(inner)

    # One side or a single value fills in for what's missing.
    low = _first(low, single, high)
    high = _first(high, single, low)
    if low is None or high is None or not (low or high):
        return None
    return Salary(min=low, max=high, currency=currency_code(value.get('currency')), period=period_from_text(unit))


def _first(*values: float | None) -> float | None:
    return next((value for value in values if value is not None), None)
