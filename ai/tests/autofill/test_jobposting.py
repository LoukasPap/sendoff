import json
import time

import pytest

from sendoff_ai.autofill.jobposting import JobDetails, Salary, amount, clean, job_details, period_from_text, read_html


def page(*blocks: object, head: str = '') -> str:
    scripts = ''.join(
        f'<script type="application/ld+json">{b if isinstance(b, str) else json.dumps(b)}</script>' for b in blocks
    )
    return f'<html><head>{head}{scripts}</head><body><h1>Job</h1></body></html>'


# Shaped like Ashby's posting data.
ASHBY = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    'title': 'Technical Program Manager, Compute Infrastructure',
    'description': '<h3>About the Team</h3><p>…</p>',
    'datePosted': '2026-11-05',
    'hiringOrganization': {'@type': 'Organization', 'name': 'OpenAI', 'sameAs': 'https://openai.com/'},
    'jobLocation': {
        '@type': 'Place',
        'address': {
            '@type': 'PostalAddress',
            'addressLocality': 'San Francisco',
            'addressRegion': 'California',
            'addressCountry': 'United States',
        },
    },
    'employmentType': 'FULL_TIME',
    'baseSalary': {
        '@type': 'MonetaryAmount',
        'currency': 'USD',
        'value': {'@type': 'QuantitativeValue', 'minValue': 207000, 'maxValue': 285000, 'unitText': 'YEAR'},
    },
    'jobLocationType': 'TELECOMMUTE',
    'applicantLocationRequirements': {'@type': 'Country', 'name': 'United States'},
}

# Shaped like LinkedIn's: entities left in the title, a country code, a timestamp, no salary.
LINKEDIN = {
    '@context': 'http://schema.org',
    '@type': 'JobPosting',
    'title': 'Data &amp; AI Engineer for Industry X',
    'datePosted': '2026-10-12T09:14:03.000Z',
    'employmentType': 'FULL_TIME',
    'hiringOrganization': {'@type': 'Organization', 'name': 'Accenture Greece', 'sameAs': 'https://gr.linkedin.com/x'},
    'jobLocation': {
        '@type': 'Place',
        'address': {'@type': 'PostalAddress', 'addressLocality': 'Athens', 'addressCountry': 'GR'},
    },
}


def test_reads_a_full_posting() -> None:
    assert read_html(page(ASHBY)).posting == JobDetails(
        title='Technical Program Manager, Compute Infrastructure',
        company='OpenAI',
        locations=('San Francisco, California, United States',),
        remote=True,
        remote_regions=('United States',),
        employment_types=('FULL_TIME',),
        salaries=(Salary(min=207000, max=285000, currency='USD', period='year'),),
        date_posted='2026-11-05',
    )


def test_decodes_entities_and_keeps_only_the_date() -> None:
    posting = read_html(page(LINKEDIN)).posting
    assert posting is not None
    assert posting.title == 'Data & AI Engineer for Industry X'
    assert posting.company == 'Accenture Greece'
    assert posting.locations == ('Athens, GR',)
    assert posting.date_posted == '2026-10-12'
    assert posting.salaries == ()
    assert not posting.remote


def test_a_page_without_posting_data_has_none() -> None:
    assert read_html('<html><title>Careers</title></html>').posting is None
    # Other schema.org data isn't mistaken for a posting.
    assert read_html(page({'@type': 'Organization', 'name': 'Acme'})).posting is None


def test_reads_the_site_name() -> None:
    parsed = read_html(page(head='<meta property="og:site_name" content="Acme Careers">'))
    assert parsed.site_name == 'Acme Careers'


# Real-world mess


def test_finds_the_posting_among_other_blocks_and_in_a_graph() -> None:
    graph = {'@context': 'https://schema.org', '@graph': [{'@type': 'WebPage'}, {**LINKEDIN, '@type': ['JobPosting']}]}
    parsed = read_html(page({'@type': 'BreadcrumbList'}, graph))
    assert parsed.posting is not None
    assert parsed.posting.company == 'Accenture Greece'


def test_finds_a_posting_inside_a_list() -> None:
    assert read_html(page([{'@type': 'WebSite'}, ASHBY])).posting is not None


def test_a_broken_block_doesnt_hide_a_good_one() -> None:
    assert read_html(page('{"@type": "JobPosting", "title": ', ASHBY)).posting is not None


def test_raw_line_breaks_inside_strings_are_tolerated() -> None:
    block = '{"@type": "JobPosting", "title": "Backend\nEngineer", "hiringOrganization": "Acme"}'
    posting = read_html(page(block)).posting
    assert posting is not None
    assert posting.title == 'Backend Engineer'
    assert posting.company == 'Acme'


@pytest.mark.parametrize(
    ('start', 'end'),
    [
        ('\n//<![CDATA[\n', '\n//]]>\n'),  # Rails' javascript_tag, as on xe.gr
        ('<![CDATA[', ']]>'),
        ('/*<![CDATA[*/', '/*]]>*/'),
        ('<!--\n', '\n-->'),
        ('<!--//--><![CDATA[//><!--\n', '\n//--><!]]>'),  # Drupal's, not listed anywhere in the code
        ('', ';'),  # a trailing semicolon
    ],
)
def test_old_style_wrappers_around_the_data_are_ignored(start: str, end: str) -> None:
    posting = read_html(page(f'{start}{json.dumps(LINKEDIN)}{end}')).posting
    assert posting is not None
    assert posting.company == 'Accenture Greece'


def test_a_top_level_list_is_read() -> None:
    assert read_html(page([{'@type': 'BreadcrumbList'}, LINKEDIN])).posting is not None


def test_a_huge_run_of_whitespace_is_read_quickly() -> None:
    # A page can pad a block with up to 2 MB; reading it must stay linear.
    block = '{"@type": "JobPosting", "title": "X"' + ' ' * 1_000_000 + '}' + ' ' * 1_000_000 + '-->'
    started = time.monotonic()
    assert read_html(page(block)).posting is not None
    assert time.monotonic() - started < 1


def test_wrapper_like_text_inside_the_data_is_kept() -> None:
    # The title is the last field, so its wrapper-like ending sits right before the closing brace.
    data = {**{k: v for k, v in LINKEDIN.items() if k != 'title'}, 'title': 'Engineer //]]> -->'}
    posting = read_html(page(data)).posting
    assert posting is not None
    assert posting.title == 'Engineer //]]> -->'


def test_a_posting_without_a_title_is_skipped() -> None:
    untitled = {'@type': 'JobPosting', 'hiringOrganization': 'Nobody'}
    posting = read_html(page(untitled, LINKEDIN)).posting
    assert posting is not None
    assert posting.company == 'Accenture Greece'


def test_the_script_type_may_have_parameters_and_capitals() -> None:
    html = f'<script type="Application/LD+JSON; charset=utf-8">{json.dumps(LINKEDIN)}</script>'
    assert read_html(html).posting is not None


def test_a_full_schema_org_type_url_counts() -> None:
    assert read_html(page({**LINKEDIN, '@type': 'http://schema.org/JobPosting'})).posting is not None


# Field shapes


def test_several_locations_plain_strings_and_repeats() -> None:
    details = job_details(
        {
            'jobLocation': [
                {'address': {'addressLocality': 'Berlin', 'addressRegion': 'Berlin', 'addressCountry': {'name': 'DE'}}},
                'London, UK',
                {'address': 'Paris, France'},
                {'addressLocality': 'Madrid', 'addressCountry': 'ES'},
                'London, UK',
            ]
        }
    )
    assert details.locations == ('Berlin, DE', 'London, UK', 'Paris, France', 'Madrid, ES')


def test_employment_types_as_a_list_or_comma_separated() -> None:
    assert job_details({'employmentType': ['FULL_TIME', 'contractor']}).employment_types == ('FULL_TIME', 'CONTRACTOR')
    assert job_details({'employmentType': 'Full-time, Part time'}).employment_types == ('FULL_TIME', 'PART_TIME')


@pytest.mark.parametrize(
    ('base_salary', 'expected'),
    [
        # A single value, with the unit on the amount.
        (
            {'currency': 'eur', 'value': {'value': 55000, 'unitText': 'YEAR'}},
            Salary(min=55000, max=55000, currency='EUR', period='year'),
        ),
        # The range on the MonetaryAmount itself, as text.
        (
            {'currency': 'GBP', 'minValue': '£40,000', 'maxValue': '£50,000', 'unitText': 'YEAR'},
            Salary(min=40000, max=50000, currency='GBP', period='year'),
        ),
        # Hourly.
        (
            {'currency': 'USD', 'value': {'minValue': 30, 'maxValue': 45, 'unitText': 'HOUR'}},
            Salary(min=30, max=45, currency='USD', period='hour'),
        ),
        # Only a maximum.
        ({'value': {'maxValue': 90000}}, Salary(min=90000, max=90000)),
        # A bare number.
        (70000, Salary(min=70000, max=70000)),
    ],
)
def test_salary_shapes(base_salary: object, expected: Salary) -> None:
    assert job_details({'baseSalary': base_salary}).salaries == (expected,)


def test_salaries_without_an_amount_are_dropped() -> None:
    assert job_details({'baseSalary': {'currency': 'USD', 'value': {'unitText': 'YEAR'}}}).salaries == ()
    assert job_details({'baseSalary': 'Competitive'}).salaries == ()


@pytest.mark.parametrize(
    ('text', 'expected'),
    [
        (120000, 120000.0),
        ('120000.00', 120000.0),
        ('$120,000', 120000.0),
        ('€ 1.200.000', 1200000.0),
        ('85k', 85000.0),
        ('120 000 EUR', 120000.0),
        ('1500.0', 1500.0),  # xe.gr
        # Greek and European writing: dots for thousands, a comma for decimals.
        ('1.500€', 1500.0),
        ('17.850,00', 17850.0),
        ('120,50', 120.5),
        ('2,5k', 2500.0),
        ('1,234.56', 1234.56),
        # Kronor aren't thousands.
        ('45 000 kr', 45000.0),
        ('45000 SEK', 45000.0),
        ('Competitive', None),
        (-5, None),
        (True, None),
        (None, None),
        # Junk that would break rounding or saving.
        (float('inf'), None),
        (float('nan'), None),
        ('9' * 400, None),
        (1e13, None),
    ],
)
def test_amounts(text: object, expected: float | None) -> None:
    assert amount(text) == expected


def test_an_infinite_salary_in_the_page_is_dropped() -> None:
    # Python's JSON reader accepts Infinity, so a page can send it.
    block = '{"@type": "JobPosting", "title": "X", "baseSalary": {"value": Infinity}}'
    posting = read_html(page(block)).posting
    assert posting is not None
    assert posting.salaries == ()


@pytest.mark.parametrize(
    ('text', 'expected'),
    [
        ('YEAR', 'year'),
        ('hour', 'hour'),
        ('Annual Salary', 'year'),
        ('France Annual Pay Range', 'year'),
        ('Hourly rate', 'hour'),
        ('per month', 'month'),
        ('Daily rate', 'day'),
        ('United States Salary Range', None),
        (None, None),
    ],
)
def test_pay_periods(text: str | None, expected: str | None) -> None:
    assert period_from_text(text) == expected


def test_clean_text() -> None:
    assert clean('  Senior&nbsp;Engineer &amp; <b>Lead</b>\n ') == 'Senior Engineer & Lead'
    assert clean('&lt;b&gt;Bold&lt;/b&gt;') == 'Bold'
    assert clean('   ') is None
    assert clean(42) is None
