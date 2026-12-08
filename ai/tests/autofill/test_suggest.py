import json

import pytest

from sendoff_ai.autofill.jobposting import JobDetails, Salary
from sendoff_ai.autofill.suggest import Suggestion, notes_for, read_structured, suggest, yearly_salary
from sendoff_ai.fetch import FetchError, Page


def posting_page(url: str, posting: dict, head: str = '') -> Page:
    block = f'<script type="application/ld+json">{json.dumps(posting)}</script>'
    return Page(url=url, html=f'<html><head>{head}{block}</head></html>')


class Pages:
    """A fake fetch_page that serves these pages and records what was asked for."""

    def __init__(self, *known: Page) -> None:
        self.known = {page.url: page for page in known}
        self.asked: list[str] = []

    def __call__(self, url: str) -> Page:
        self.asked.append(url)
        if url in self.known:
            return self.known[url]
        raise FetchError('not_found', 404)


def no_api(url: str) -> object:
    raise AssertionError('no API should be called')


JOB = {'@type': 'JobPosting', 'title': 'Backend Engineer', 'hiringOrganization': {'name': 'Acme'}}


# Reading


def test_reads_the_page_data_of_a_known_site() -> None:
    url = 'https://jobs.lever.co/acme/123'
    result = read_structured(url, fetch_page=Pages(posting_page(url, JOB)), fetch_json=no_api)

    assert result.found_at == 'Lever'
    assert result.details is not None
    assert result.details.title == 'Backend Engineer'
    assert result.via == 'page_data'
    assert result.page is not None  # kept for the LLM step


def test_linkedin_links_are_read_from_the_job_card() -> None:
    card = 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/4477298304'
    fetch = Pages(
        Page(
            url=card,
            html='<h2 class="top-card-layout__title">Backend Engineer</h2><a class="topcard__org-name-link">Acme</a>',
        )
    )
    result = read_structured(
        'https://www.linkedin.com/jobs/search-results/?currentJobId=4477298304&trackingId=x',
        fetch_page=fetch,
        fetch_json=no_api,
    )
    assert fetch.asked == [card]
    assert result.found_at == 'LinkedIn'
    assert result.details is not None
    assert (result.details.title, result.details.company) == ('Backend Engineer', 'Acme')
    assert result.via == 'site_markup'
    assert result.page is not None  # its description is there for the LLM step


def test_page_data_wins_over_the_sites_own_reader() -> None:
    card = 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/1'
    html = posting_page(card, JOB).html + '<h2 class="top-card-layout__title">From the card</h2>'
    result = read_structured(
        'https://www.linkedin.com/jobs/view/1', fetch_page=Pages(Page(url=card, html=html)), fetch_json=no_api
    )
    assert result.details is not None
    assert result.details.title == 'Backend Engineer'


def test_greenhouse_is_read_from_its_api_without_fetching_the_page() -> None:
    def fetch_json(url: str) -> object:
        return {'title': 'Data Engineer', 'company_name': 'Acme'}

    fetch = Pages()
    result = read_structured('https://job-boards.greenhouse.io/acme/jobs/1', fetch_page=fetch, fetch_json=fetch_json)

    assert fetch.asked == []
    assert result.found_at == 'Greenhouse'
    assert result.details is not None
    assert result.details.company == 'Acme'
    assert result.via == 'api'
    assert result.page is None


def test_when_the_api_fails_the_page_is_read_instead() -> None:
    url = 'https://job-boards.greenhouse.io/acme/jobs/1'

    def failing_api(link: str) -> object:
        raise FetchError('not_found', 404)

    result = read_structured(url, fetch_page=Pages(Page(url=url, html='<html>Apply</html>')), fetch_json=failing_api)
    assert result.found_at == 'Greenhouse'
    assert result.details is None
    assert result.via is None  # nothing found
    assert result.page is not None


def test_unknown_sites_use_their_own_name_or_company_website() -> None:
    named = 'https://careers.acme.com/jobs/1'
    unnamed = 'https://acme.example/jobs/2'
    fetch = Pages(
        posting_page(named, JOB, head='<meta property="og:site_name" content="Acme Careers">'),
        posting_page(unnamed, JOB),
    )
    assert read_structured(named, fetch_page=fetch, fetch_json=no_api).found_at == 'Acme Careers'
    assert read_structured(unnamed, fetch_page=fetch, fetch_json=no_api).found_at == 'Company website'


def test_a_link_that_redirects_to_a_known_site_is_named_after_it() -> None:
    final = Page(url='https://jobs.lever.co/acme/1', html='<html></html>')

    def fetch(url: str) -> Page:
        return final

    assert read_structured('https://short.link/x', fetch_page=fetch, fetch_json=no_api).found_at == 'Lever'


def test_pages_that_cant_be_read_raise_a_fetch_error() -> None:
    with pytest.raises(FetchError):
        read_structured('https://careers.acme.com/missing', fetch_page=Pages(), fetch_json=no_api)


# Suggesting


def test_suggests_every_field_the_posting_has() -> None:
    details = JobDetails(
        title='Technical Program Manager',
        company='OpenAI',
        locations=('San Francisco, California, United States',),
        remote=True,
        remote_regions=('United States',),
        employment_types=('FULL_TIME',),
        salaries=(Salary(min=207000, max=285000, currency='EUR', period='year'),),
        date_posted='2026-11-05',
    )
    assert suggest(details, url='https://jobs.ashbyhq.com/openai/1', found_at='Ashby') == Suggestion(
        url='https://jobs.ashbyhq.com/openai/1',
        role='Technical Program Manager',
        company='OpenAI',
        salary=207000,
        salary_max=285000,
        found_at='Ashby',
        notes=(
            'Location: Remote (United States); San Francisco, California, United States\n'
            'Type: Full-time\n'
            'Salary: EUR 207,000–285,000 per year\n'
            'Posted: 2026-11-05'
        ),
        sources={'role': 'page', 'company': 'page', 'salary': 'page', 'notes': 'page'},
    )


def test_missing_details_stay_empty() -> None:
    suggestion = suggest(JobDetails(title='Engineer'), url='https://x.example/1', found_at='Company website')
    assert suggestion.company is None
    assert suggestion.salary is None
    assert suggestion.salary_max is None
    assert suggestion.notes is None
    assert suggestion.sources == {'role': 'page'}
    assert suggest(None, url='https://x.example/1', found_at=None).sources == {}


def test_long_values_are_cut_to_what_the_app_accepts() -> None:
    suggestion = suggest(JobDetails(title='x' * 300, company='y' * 300), url='u', found_at='z' * 600)
    assert len(suggestion.role or '') == 200
    assert (suggestion.role or '').endswith('…')
    assert len(suggestion.company or '') == 200
    assert len(suggestion.found_at or '') == 500


@pytest.mark.parametrize(
    ('salaries', 'expected'),
    [
        ((Salary(min=50000.4, max=60000, period='year'),), (50000, 60000)),
        ((Salary(min=50000, max=60000, currency='EUR', period='year'),), (50000, 60000)),
        # A single amount has no maximum.
        ((Salary(min=50000, max=50000, period='year'),), (50000, None)),
        # Monthly pay is made yearly.
        ((Salary(min=2300, max=3300, currency='EUR', period='month'),), (27600, 39600)),
        # Hourly, daily and weekly pay isn't converted: the fields stay empty and the notes say it.
        ((Salary(min=30, max=45, period='hour'),), (None, None)),
        ((Salary(min=900, max=1100, period='week'),), (None, None)),
        # Pay in another currency stays in the notes, even yearly.
        ((Salary(min=207000, max=285000, currency='USD', period='year'),), (None, None)),
        ((Salary(min=4000, max=5000, currency='GBP', period='month'),), (None, None)),
        # Without a period, a large amount is yearly and a small one is left alone.
        ((Salary(min=70000, max=70000),), (70000, None)),
        ((Salary(min=35, max=35),), (None, None)),
        # The first one the fields can take wins, after hourly or foreign pay.
        ((Salary(min=30, max=45, period='hour'), Salary(min=80000, max=90000, period='year')), (80000, 90000)),
        (
            (Salary(min=100000, max=120000, currency='USD', period='year'), Salary(85000, 95000, 'EUR', 'year')),
            (85000, 95000),
        ),
        ((), (None, None)),
    ],
)
def test_yearly_salary(salaries: tuple[Salary, ...], expected: tuple[int | None, int | None]) -> None:
    assert yearly_salary(salaries) == expected


def test_foreign_pay_stays_in_the_notes_only() -> None:
    details = JobDetails(title='Engineer', salaries=(Salary(min=207000, max=285000, currency='USD', period='year'),))
    suggestion = suggest(details, url='u', found_at=None)
    assert (suggestion.salary, suggestion.salary_max) == (None, None)
    assert suggestion.notes == 'Salary: USD 207,000–285,000 per year'
    assert suggestion.sources == {'role': 'page', 'notes': 'page'}


def test_monthly_pay_fills_the_fields_and_the_notes_keep_it_as_stated() -> None:
    details = JobDetails(title='Engineer', salaries=(Salary(min=2300, max=3300, currency='EUR', period='month'),))
    suggestion = suggest(details, url='u', found_at=None)
    assert (suggestion.salary, suggestion.salary_max) == (27600, 39600)
    assert suggestion.notes == 'Salary: EUR 2,300–3,300 per month'
    assert suggestion.sources == {'role': 'page', 'salary': 'page', 'notes': 'page'}


def test_notes_list_every_salary_with_its_label() -> None:
    notes = notes_for(
        JobDetails(
            salaries=(
                Salary(min=115200, max=162000, currency='USD', period='year', label='United States Salary Range'),
                Salary(min=25000, max=25000, currency='EUR', period='year', label='France Annual Pay Range'),
                Salary(min=30.5, max=45, currency='USD', period='hour'),
            ),
        )
    )
    assert notes == (
        'Salary: USD 115,200–162,000 per year (United States Salary Range)\n'
        'Salary: EUR 25,000 per year (France Annual Pay Range)\n'
        'Salary: USD 30.50–45 per hour'
    )


def test_remote_isnt_repeated_when_the_locations_say_it() -> None:
    details = JobDetails(remote=True, locations=('Remote, Canada', 'Remote, United States'))
    assert notes_for(details) == 'Location: Remote, Canada; Remote, United States'


def test_notes_for_remote_only_and_unknown_employment_types() -> None:
    assert notes_for(JobDetails(remote=True, employment_types=('OTHER', 'PART_TIME'))) == (
        'Location: Remote\nType: Other, Part-time'
    )
