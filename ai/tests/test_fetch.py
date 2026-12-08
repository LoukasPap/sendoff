from collections.abc import Callable, Iterator
from typing import get_args

import httpx
import pytest

from sendoff_ai import fetch
from sendoff_ai.fetch import FetchError, fetch_json, fetch_page, is_public

PUBLIC = '93.184.216.34'
HTML = {'content-type': 'text/html; charset=utf-8'}


def resolver(table: dict[str, list[str]]) -> Callable[[str, int], list[str]]:
    """A fake DNS: host → addresses. Unknown hosts fail like a real lookup would."""

    def resolve(host: str, port: int) -> list[str]:
        if host not in table:
            raise OSError(f'no such host: {host}')
        return table[host]

    return resolve


def serve(handler: Callable[[httpx.Request], httpx.Response]) -> httpx.MockTransport:
    return httpx.MockTransport(handler)


def page(body: str = '<html>job</html>', headers: dict[str, str] | None = None) -> httpx.MockTransport:
    return serve(lambda request: httpx.Response(200, headers=headers or HTML, text=body))


def fails(url: str, reason: str, *, dns: dict[str, list[str]] | None = None, transport=None) -> FetchError:
    with pytest.raises(FetchError) as caught:
        fetch_page(url, resolver=resolver(dns or {'jobs.example.com': [PUBLIC]}), transport=transport or page())
    assert caught.value.reason == reason
    return caught.value


# Addresses


@pytest.mark.parametrize(
    'address',
    [
        '127.0.0.1',  # loopback, where the Lambda runtime API listens
        '10.1.2.3',
        '172.16.0.1',
        '192.168.1.1',  # private
        '169.254.169.254',  # link-local: cloud metadata
        '100.64.0.1',  # shared (carrier NAT)
        '0.0.0.0',
        '224.0.0.1',  # multicast
        '::1',
        'fe80::1',
        'fc00::1',
        '::ffff:127.0.0.1',  # 127.0.0.1 written as IPv6
        '::ffff:10.0.0.1',
    ],
)
def test_private_and_special_addresses_are_not_public(address: str) -> None:
    assert not is_public(address)


@pytest.mark.parametrize('address', [PUBLIC, '8.8.8.8', '2606:4700:4700::1111'])
def test_ordinary_internet_addresses_are_public(address: str) -> None:
    assert is_public(address)


# The happy path


def test_fetches_the_page_from_the_checked_address_under_the_real_host_name() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, headers=HTML, text='<html>Backend engineer</html>')

    result = fetch_page(
        'https://jobs.example.com/postings/42?ref=x',
        resolver=resolver({'jobs.example.com': [PUBLIC]}),
        transport=serve(handler),
    )

    assert result.html == '<html>Backend engineer</html>'
    assert result.url == 'https://jobs.example.com/postings/42?ref=x'
    [request] = seen
    # Connects to the address that was checked, not whatever DNS says next time.
    assert request.url.host == PUBLIC
    assert request.url.raw_path == b'/postings/42?ref=x'
    # But presents the real host, for the server and for the TLS certificate check.
    assert request.headers['host'] == 'jobs.example.com'
    assert request.extensions['sni_hostname'] == 'jobs.example.com'
    assert 'SendoffBot' in request.headers['user-agent']


def test_ipv6_addresses_are_used_too() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, headers=HTML, text='ok')

    fetch_page(
        'https://jobs.example.com/', resolver=resolver({'jobs.example.com': ['2606:4700::1']}), transport=serve(handler)
    )
    assert seen[0].url.host == '2606:4700::1'


def test_a_page_without_a_content_type_is_read() -> None:
    assert (
        fetch_page(
            'https://jobs.example.com/', resolver=resolver({'jobs.example.com': [PUBLIC]}), transport=page('hi', {})
        ).html
        == 'hi'
    )


def test_the_declared_charset_is_used_and_an_unknown_one_falls_back_to_utf8() -> None:
    latin = serve(
        lambda r: httpx.Response(
            200, headers={'content-type': 'text/html; charset=iso-8859-1'}, content='café'.encode('latin-1')
        )
    )
    bogus = serve(
        lambda r: httpx.Response(200, headers={'content-type': 'text/html; charset=nope'}, content='café'.encode())
    )
    dns = resolver({'jobs.example.com': [PUBLIC]})

    assert fetch_page('https://jobs.example.com/', resolver=dns, transport=latin).html == 'café'
    assert fetch_page('https://jobs.example.com/', resolver=dns, transport=bogus).html == 'café'


# Links that are refused before any request


@pytest.mark.parametrize(
    'url',
    ['ftp://jobs.example.com/x', 'file:///etc/passwd', 'jobs.example.com/x', 'https://', 'not a link', 'http://[::1'],
)
def test_only_http_and_https_links_are_read(url: str) -> None:
    fails(url, 'invalid_url')


def test_links_with_credentials_are_refused() -> None:
    fails('https://user:secret@jobs.example.com/', 'invalid_url')


def test_non_standard_ports_are_refused() -> None:
    fails('http://jobs.example.com:9001/', 'blocked')
    # The standard port written out is fine.
    assert fetch_page(
        'https://jobs.example.com:443/', resolver=resolver({'jobs.example.com': [PUBLIC]}), transport=page()
    ).html


@pytest.mark.parametrize('address', ['127.0.0.1', '169.254.169.254', '10.0.0.5', '::ffff:127.0.0.1'])
def test_hosts_that_resolve_to_private_addresses_are_refused(address: str) -> None:
    error = fails('https://internal.example.com/', 'blocked', dns={'internal.example.com': [address]})
    assert 'private' not in error.message  # the user is only told the link can't be read


def test_a_host_with_any_private_address_is_refused() -> None:
    fails('https://mixed.example.com/', 'blocked', dns={'mixed.example.com': [PUBLIC, '127.0.0.1']})


def test_an_ip_address_link_is_checked_like_a_host_name() -> None:
    # A real resolver returns the address itself; our fake one needs to be told.
    fails('http://127.0.0.1/', 'blocked', dns={'127.0.0.1': ['127.0.0.1']})


def test_unknown_hosts_are_reported_as_no_such_site() -> None:
    fails('https://nowhere.example.com/', 'no_such_site', dns={})
    fails('https://empty.example.com/', 'no_such_site', dns={'empty.example.com': []})


# Redirects


def redirecting(location: str, status: int = 302) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.headers['host'] == 'jobs.example.com' and request.url.path == '/start':
            return httpx.Response(status, headers={'location': location})
        return httpx.Response(200, headers=HTML, text=f'landed on {request.headers["host"]}{request.url.path}')

    return serve(handler)


def test_redirects_are_followed_and_the_final_url_is_returned() -> None:
    result = fetch_page(
        'https://jobs.example.com/start',
        resolver=resolver({'jobs.example.com': [PUBLIC], 'careers.example.org': ['8.8.8.8']}),
        transport=redirecting('https://careers.example.org/job/7', 301),
    )
    assert result.html == 'landed on careers.example.org/job/7'
    assert result.url == 'https://careers.example.org/job/7'


def test_relative_redirects_resolve_against_the_current_page() -> None:
    result = fetch_page(
        'https://jobs.example.com/start',
        resolver=resolver({'jobs.example.com': [PUBLIC]}),
        transport=redirecting('/postings/9'),
    )
    assert result.url == 'https://jobs.example.com/postings/9'


def test_a_redirect_to_a_private_address_is_refused() -> None:
    fails(
        'https://jobs.example.com/start',
        'blocked',
        dns={'jobs.example.com': [PUBLIC], 'internal.example.com': ['10.0.0.1']},
        transport=redirecting('http://internal.example.com/admin'),
    )


def test_a_redirect_to_another_scheme_is_refused() -> None:
    fails('https://jobs.example.com/start', 'invalid_url', transport=redirecting('file:///etc/passwd'))


def test_redirects_are_capped() -> None:
    fails(
        'https://jobs.example.com/loop',
        'bad_redirect',
        transport=serve(lambda r: httpx.Response(302, headers={'location': '/loop'})),
    )


def test_a_redirect_without_a_location_is_an_error() -> None:
    fails('https://jobs.example.com/', 'bad_redirect', transport=serve(lambda r: httpx.Response(302)))


# Responses that aren't a readable page


@pytest.mark.parametrize(
    ('status', 'reason', 'message'),
    [
        (401, 'refused', 'This site doesn’t let other apps read its job pages.'),
        (403, 'refused', 'This site doesn’t let other apps read its job pages.'),
        (405, 'refused', 'This site doesn’t let other apps read its job pages.'),
        (404, 'not_found', 'That page wasn’t found. The job may have been taken down.'),
        (410, 'not_found', 'That page wasn’t found. The job may have been taken down.'),
        (503, 'server_error', 'The site isn’t answering right now.'),
        (400, 'http_error', 'We couldn’t read the job details from that page.'),
    ],
)
def test_error_statuses(status: int, reason: str, message: str) -> None:
    error = fails('https://jobs.example.com/', reason, transport=serve(lambda r: httpx.Response(status)))
    assert error.status == status  # for the logs, not the user
    assert error.message == message


def test_every_reason_has_a_message() -> None:
    assert set(fetch.MESSAGES) == set(get_args(fetch.FetchErrorReason))


def test_only_web_pages_are_read() -> None:
    pdf = serve(lambda r: httpx.Response(200, headers={'content-type': 'application/pdf'}, content=b'%PDF'))
    fails('https://jobs.example.com/job.pdf', 'not_html', transport=pdf)


def test_a_page_declared_too_large_is_refused_before_reading() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, headers={**HTML, 'content-length': str(fetch.MAX_BYTES + 1)}, content=b'x')

    fails('https://jobs.example.com/', 'too_large', transport=serve(handler))


def test_a_page_that_grows_too_large_while_reading_is_cut_off() -> None:
    sent: list[int] = []

    def chunks() -> Iterator[bytes]:
        # No content-length: the size is only known by reading.
        for _ in range(10):
            sent.append(1)
            yield b'x' * (fetch.MAX_BYTES // 4)

    fails(
        'https://jobs.example.com/',
        'too_large',
        transport=serve(lambda r: httpx.Response(200, headers=HTML, content=chunks())),
    )
    assert len(sent) < 10  # it stopped reading


def test_a_page_trickling_in_past_the_deadline_is_cut_off(monkeypatch: pytest.MonkeyPatch) -> None:
    # The per-read timeout never fires on a slow trickle; the overall deadline does.
    monkeypatch.setattr(fetch, 'TIMEOUT_SECONDS', -1)
    fails('https://jobs.example.com/', 'too_slow')


@pytest.mark.parametrize(
    ('error', 'reason'),
    [
        (httpx.ConnectTimeout('slow'), 'too_slow'),
        (httpx.ReadTimeout('slow'), 'too_slow'),
        (httpx.ConnectError('down'), 'unreachable'),
    ],
)
def test_network_failures_are_reported(error: httpx.HTTPError, reason: str) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise error

    fails('https://jobs.example.com/', reason, transport=serve(handler))


# Site APIs (JSON)


def test_fetch_json_reads_an_api_answer_with_the_same_protections() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={'title': 'Engineer'})

    data = fetch_json(
        'https://api.example.com/jobs/1', resolver=resolver({'api.example.com': [PUBLIC]}), transport=serve(handler)
    )
    assert data == {'title': 'Engineer'}
    assert seen[0].url.host == PUBLIC
    assert seen[0].headers['accept'].startswith('application/json')


def test_fetch_json_refuses_private_addresses_and_pages() -> None:
    with pytest.raises(FetchError) as caught:
        fetch_json('https://api.example.com/', resolver=resolver({'api.example.com': ['10.0.0.1']}), transport=page())
    assert caught.value.reason == 'blocked'

    with pytest.raises(FetchError) as caught:
        fetch_json('https://api.example.com/', resolver=resolver({'api.example.com': [PUBLIC]}), transport=page())
    assert caught.value.reason == 'not_html'  # the wrong kind of content, here a page instead of JSON


def test_fetch_json_reports_broken_json() -> None:
    broken = serve(lambda r: httpx.Response(200, headers={'content-type': 'application/json'}, text='{"title": '))
    with pytest.raises(FetchError) as caught:
        fetch_json('https://api.example.com/', resolver=resolver({'api.example.com': [PUBLIC]}), transport=broken)
    assert caught.value.reason == 'bad_data'


# Busy sites (429)


def answers(*statuses: int) -> tuple[httpx.MockTransport, list[int]]:
    """A site that answers with these statuses in turn (200 is a page), and the list of what it answered."""
    sent: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        status = statuses[min(len(sent), len(statuses) - 1)]
        sent.append(status)
        return httpx.Response(status, headers=HTML, text='<html>job</html>')

    return serve(handler), sent


@pytest.fixture
def no_waiting(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Records the waits between retries instead of sleeping."""
    waits: list[float] = []
    monkeypatch.setattr(fetch.time, 'sleep', waits.append)
    return waits


def test_a_busy_site_is_asked_again_after_a_wait(no_waiting: list[float]) -> None:
    transport, sent = answers(429, 429, 200)
    found = fetch_page(
        'https://jobs.example.com/', resolver=resolver({'jobs.example.com': [PUBLIC]}), transport=transport
    )
    assert found.html == '<html>job</html>'
    assert sent == [429, 429, 200]
    assert no_waiting == [fetch.RETRY_WAIT_SECONDS, fetch.RETRY_WAIT_SECONDS]


def test_a_site_still_busy_after_two_retries_is_left_alone(no_waiting: list[float]) -> None:
    transport, sent = answers(429)
    error = fails('https://jobs.example.com/', 'busy', transport=transport)
    assert sent == [429, 429, 429]
    assert error.message == 'The site isn’t answering right now.'


def test_other_errors_arent_retried(no_waiting: list[float]) -> None:
    transport, sent = answers(503)
    fails('https://jobs.example.com/', 'server_error', transport=transport)
    assert sent == [503]
    assert no_waiting == []


def test_no_retry_when_it_wouldnt_fit_in_the_time_left(
    monkeypatch: pytest.MonkeyPatch, no_waiting: list[float]
) -> None:
    monkeypatch.setattr(fetch, 'TOTAL_SECONDS', fetch.RETRY_WAIT_SECONDS)
    transport, sent = answers(429, 200)
    fails('https://jobs.example.com/', 'busy', transport=transport)
    assert sent == [429]


def test_api_answers_are_retried_too(no_waiting: list[float]) -> None:
    sent: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(429 if not sent else 200)
        return httpx.Response(sent[-1], json={'title': 'Engineer'})

    data = fetch_json(
        'https://api.example.com/jobs/1', resolver=resolver({'api.example.com': [PUBLIC]}), transport=serve(handler)
    )
    assert data == {'title': 'Engineer'}
    assert sent == [429, 200]
