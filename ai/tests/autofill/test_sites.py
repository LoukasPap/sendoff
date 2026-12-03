import pytest

from sendoff_ai.autofill.jobposting import JobDetails, Salary
from sendoff_ai.autofill.sites import (
    greenhouse_api_link,
    linkedin_job_card_link,
    read_greenhouse,
    read_linkedin_card,
    site_for,
)

# LinkedIn


@pytest.mark.parametrize(
    'url',
    [
        # Copied while signed in, from search results (with tracking parameters).
        (
            'https://www.linkedin.com/jobs/search-results/?currentJobId=4477298304&eBP=NOT_ELIGIBLE_FOR_CHARGING'
            '&refId=BkSp&trackingId=gaCW&keywords=Junior%20Software%20Engineer&geoId=104677530'
        ),
        'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4477298304',
        'https://www.linkedin.com/jobs/view/4477298304/?refId=abc&trackingId=def',
        'https://gr.linkedin.com/jobs/view/data-ai-engineer-for-industry-x-at-accenture-greece-4477298304',
        'https://www.linkedin.com/comm/jobs/view/4477298304?trackingId=x',  # from LinkedIn's emails
    ],
)
def test_linkedin_links_become_the_job_card(url: str) -> None:
    assert linkedin_job_card_link(url) == 'https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/4477298304'


def test_linkedin_links_without_a_job_are_left_alone() -> None:
    url = 'https://www.linkedin.com/company/acme/jobs/'
    assert linkedin_job_card_link(url) == url
    assert linkedin_job_card_link('https://www.linkedin.com/jobs/?currentJobId=abc') == (
        'https://www.linkedin.com/jobs/?currentJobId=abc'
    )


# Trimmed from LinkedIn's job card for a real posting (Bending Spoons, 2026-12).
LINKEDIN_CARD = """
<section class="top-card-layout container-lined overflow-hidden babybear:rounded-[0px]">
  <div class="top-card-layout__card relative p-2 papabear:p-details-container-padding">
    <div class="top-card-layout__entity-info-container flex flex-wrap papabear:flex-nowrap">
      <div class="top-card-layout__entity-info flex-grow flex-shrink-0 basis-0 babybear:flex-none">
        <a href="https://gr.linkedin.com/jobs/view/graduate-software-engineer-at-bending-spoons-4496950660">
          <h2 class="top-card-layout__title font-sans text-lg font-bold topcard__title">Graduate software engineer</h2>
        </a>
        <h4 class="top-card-layout__second-subline font-sans text-sm mt-0.5">
          <div class="topcard__flavor-row">
            <span class="topcard__flavor">
              <a class="topcard__org-name-link topcard__flavor--black-link" href="https://it.linkedin.com/company/x">
                Bending Spoons
              </a>
            </span>
            <span class="topcard__flavor topcard__flavor--bullet">
              Greece
            </span>
          </div>
          <div class="topcard__flavor-row">
            <span class="posted-time-ago__text posted-time-ago__text--new topcard__flavor--metadata">19 hours ago</span>
            <span class="num-applicants__caption topcard__flavor--metadata topcard__flavor--bullet">49 applicants</span>
          </div>
          <img class="face-pile__image" alt>
          <br>
        </h4>
      </div>
    </div>
  </div>
</section>
<div class="show-more-less-html__markup">
  <p>Typical annual salary offers range from &pound;85,797 to &pound;151,436 in London.</p>
</div>
<ul class="description__job-criteria-list">
  <li class="description__job-criteria-item">
    <h3 class="description__job-criteria-subheader">Seniority level</h3>
    <span class="description__job-criteria-text description__job-criteria-text--criteria">Entry level</span>
  </li>
  <li class="description__job-criteria-item">
    <h3 class="description__job-criteria-subheader">
      Employment type
    </h3>
    <span class="description__job-criteria-text description__job-criteria-text--criteria">
        Full-time
    </span>
  </li>
</ul>
"""


def test_reads_the_linkedin_job_card() -> None:
    assert read_linkedin_card(LINKEDIN_CARD) == JobDetails(
        title='Graduate software engineer',
        company='Bending Spoons',
        locations=('Greece',),  # not "49 applicants", which is bulleted too
        employment_types=('FULL_TIME',),
        # The salary in the description's text is left for the LLM step.
    )


def test_a_remote_linkedin_job() -> None:
    card = LINKEDIN_CARD.replace('Greece', 'European Union (Remote)')
    details = read_linkedin_card(card)
    assert details is not None
    assert details.remote


def test_a_linkedin_card_with_missing_parts() -> None:
    assert read_linkedin_card('<h2 class="top-card-layout__title">Engineer &amp; Lead</h2>') == JobDetails(
        title='Engineer & Lead'
    )
    # Unclosed tags inside a part don't swallow the rest of the page.
    unclosed = '<h2 class="top-card-layout__title"><span>Engineer</h2><a class="topcard__org-name-link">Acme</a>'
    details = read_linkedin_card(unclosed)
    assert details is not None
    assert (details.title, details.company) == ('Engineer', 'Acme')


# Trimmed from the pay section of a real card (Bally's Intralot, 2026-12).
LINKEDIN_PAY = """
<section class="core-section-container my-3 compensation compensation--above-description compensation--jserp">
  <h2 class="core-section-container__title section-title">Bally&#39;s Intralot provided pay range</h2>
  <div class="core-section-container__content break-words">
    <p class="compensation__description">This range is provided by Bally&#39;s Intralot.</p>
    <div class="compensation__salary-range">
      <h3 class="compensation__heading">Base pay range</h3>
      <div class="salary compensation__salary">
        {pay}
      </div>
    </div>
  </div>
</section>
"""


def _pay(text: str) -> tuple[Salary, ...]:
    details = read_linkedin_card(LINKEDIN_CARD + LINKEDIN_PAY.format(pay=text))
    assert details is not None
    return details.salaries


def test_reads_the_pay_range_on_a_linkedin_card() -> None:
    assert _pay('€2,300.00/mo - €3,300.00/mo') == (
        Salary(min=2300, max=3300, currency='EUR', period='month', label='Base pay range'),
    )


@pytest.mark.parametrize(
    ('text', 'salary'),
    [
        ('$120,000.00/yr - $150,000.00/yr', Salary(120000, 150000, 'USD', 'year', 'Base pay range')),
        ('£25.00/hr', Salary(25, 25, 'GBP', 'hour', 'Base pay range')),
        ('CA$90,000.00/yr - CA$110,000.00/yr', Salary(90000, 110000, None, 'year', 'Base pay range')),
    ],
)
def test_linkedin_pay_formats(text: str, salary: Salary) -> None:
    assert _pay(text) == (salary,)


@pytest.mark.parametrize('text', ['', 'Competitive', '€0.00/mo'])
def test_linkedin_pay_that_cant_be_read(text: str) -> None:
    assert _pay(text) == ()


def test_a_page_that_isnt_a_linkedin_card() -> None:
    assert read_linkedin_card('<html><h1>Sign in</h1></html>') is None


# Greenhouse


@pytest.mark.parametrize(
    'url',
    [
        'https://job-boards.greenhouse.io/anthropic/jobs/5456619008',
        'https://boards.greenhouse.io/anthropic/jobs/5456619008?gh_src=abc',
        'https://boards.greenhouse.io/embed/job_app?for=anthropic&token=5456619008',
    ],
)
def test_greenhouse_links_map_to_the_api(url: str) -> None:
    assert greenhouse_api_link(url) == (
        'https://boards-api.greenhouse.io/v1/boards/anthropic/jobs/5456619008?pay_transparency=true'
    )


@pytest.mark.parametrize(
    'url',
    [
        'https://stripe.com/jobs/search?gh_jid=8172510',  # custom domain: the board isn't in the link
        'https://job-boards.greenhouse.io/anthropic',  # the board, not a job
        'https://boards.greenhouse.io/embed/job_app?for=../x&token=1',
    ],
)
def test_other_greenhouse_links_have_no_api_link(url: str) -> None:
    assert greenhouse_api_link(url) is None


# Shaped like Greenhouse's API answer.
GREENHOUSE = {
    'absolute_url': 'https://job-boards.greenhouse.io/anthropic/jobs/5456619008',
    'id': 5456619008,
    'title': '3P Revenue Accounting &amp; Reporting',
    'company_name': 'Anthropic',
    'location': {'name': 'San Francisco, CA | Seattle, WA'},
    'first_published': '2026-10-19T11:17:24-04:00',
    'pay_input_ranges': [
        {'min_cents': 19000000, 'max_cents': 23000000, 'currency_type': 'USD', 'title': 'Annual Salary:'},
        {'min_cents': 0, 'max_cents': 0, 'currency_type': 'USD', 'title': 'Empty'},
    ],
    'content': '&lt;p&gt;About Anthropic&lt;/p&gt;',
}


def test_reads_a_greenhouse_job_from_its_api() -> None:
    asked: list[str] = []

    def fetch_json(url: str) -> object:
        asked.append(url)
        return GREENHOUSE

    details = read_greenhouse('https://job-boards.greenhouse.io/anthropic/jobs/5456619008', fetch_json)

    assert asked == ['https://boards-api.greenhouse.io/v1/boards/anthropic/jobs/5456619008?pay_transparency=true']
    assert details is not None
    assert details.title == '3P Revenue Accounting & Reporting'
    assert details.company == 'Anthropic'
    assert details.locations == ('San Francisco, CA', 'Seattle, WA')
    assert details.date_posted == '2026-10-19'
    assert details.salaries == (Salary(min=190000, max=230000, currency='USD', period='year', label='Annual Salary'),)


def test_greenhouse_pay_that_isnt_a_real_amount_is_skipped() -> None:
    pay = [
        {'min_cents': True, 'max_cents': None, 'currency_type': 'USD'},
        {'min_cents': -100, 'max_cents': 'n/a', 'currency_type': 'USD'},
        {'min_cents': 5000000, 'currency_type': 'eur', 'title': 'Monthly'},
    ]
    details = read_greenhouse('https://job-boards.greenhouse.io/acme/jobs/1', lambda url: {'pay_input_ranges': pay})
    assert details is not None
    assert details.salaries == (Salary(min=50000, max=50000, currency='EUR', period='month', label='Monthly'),)


def test_greenhouse_remote_jobs() -> None:
    details = read_greenhouse(
        'https://job-boards.greenhouse.io/acme/jobs/1', lambda url: {'title': 'X', 'location': {'name': 'Remote, EU'}}
    )
    assert details is not None
    assert details.remote


def test_greenhouse_links_without_an_api_link_arent_fetched() -> None:
    def fetch_json(url: str) -> object:
        raise AssertionError('should not be called')

    assert read_greenhouse('https://stripe.com/jobs/search?gh_jid=1', fetch_json) is None


# Finding the site


@pytest.mark.parametrize(
    ('url', 'name'),
    [
        ('https://www.linkedin.com/jobs/view/1', 'LinkedIn'),
        ('https://gr.linkedin.com/jobs/view/1', 'LinkedIn'),
        ('https://job-boards.greenhouse.io/a/jobs/1', 'Greenhouse'),
        ('https://jobs.lever.co/palantir/abc', 'Lever'),
        ('https://jobs.ashbyhq.com/openai/abc', 'Ashby'),
        ('https://uk.indeed.com/viewjob?jk=1', 'Indeed'),
        ('https://acme.wd3.myworkdayjobs.com/en-US/careers/job/1', 'Workday'),
        ('https://www.xe.gr/%CE%B5%CF%81%CE%B3%CE%B1%CF%83%CE%AF%CE%B1/x-17e8e175', 'xe.gr'),
        ('https://JOBS.LEVER.CO/x', 'Lever'),
    ],
)
def test_known_sites(url: str, name: str) -> None:
    site = site_for(url)
    assert site is not None
    assert site.name == name


@pytest.mark.parametrize(
    'url',
    [
        'https://careers.acme.com/jobs/1',
        'https://notlinkedin.com/jobs/view/1',
        'https://linkedin.com.evil.io/x',
        'nope',
    ],
)
def test_unknown_sites(url: str) -> None:
    assert site_for(url) is None
