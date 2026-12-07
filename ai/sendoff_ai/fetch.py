"""Fetches a job posting's page from a link the user gave, without letting that link reach anything private.

Anyone signed in can send any URL, so the fetch is the dangerous part of autofill (SSRF). Inside the Lambda,
127.0.0.1 is the Lambda runtime API, and other private addresses could be anyone's network. So:
- only http(s), on the standard ports;
- every address the host resolves to must be public, checked again on every redirect;
- the connection goes to the address that was checked, so DNS can't answer differently the second time;
- a deadline and a size cap, so a slow or huge page can't hold the request;
- a site that's too busy (429) is asked again, twice at most and within the deadline, then left alone.
"""

import codecs
import ipaddress
import json
import socket
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urljoin, urlsplit

import httpx

MAX_BYTES = 2 * 1024 * 1024
TIMEOUT_SECONDS = 10.0  # for one attempt
# Every attempt and wait together. The Lambda has 29 s, and the LLM step may still need some after the fetch.
TOTAL_SECONDS = 18.0
# LinkedIn answers 429 ("too many requests") to some requests; in our tests, asking again 3 s later always worked.
RETRIES = 2
RETRY_WAIT_SECONDS = 3.0
MAX_REDIRECTS = 5
PORTS = {'http': 80, 'https': 443}
HTML_TYPES = ('text/html', 'application/xhtml+xml')
JSON_TYPES = ('application/json',)
# Some job boards refuse requests that don't look like a browser. This says what it is, and nothing about the user.
USER_AGENT = 'Mozilla/5.0 (compatible; SendoffBot/0.1; job-link autofill)'
# Loading the certificate bundle takes ~13 ms, so it's done once; each fetch still gets its own client below.
_SSL_CONTEXT = httpx.create_ssl_context()

FetchErrorReason = Literal[
    'invalid_url', 'blocked', 'no_such_site',
    'refused', 'not_found',
    'busy', 'server_error', 'too_slow', 'unreachable',
    'not_html', 'too_large', 'bad_redirect', 'bad_data', 'http_error',
]  # fmt: skip

# What the user is told, by what they can do about it. The reason (and status) stays in the logs.
_BAD_LINK = 'That link can’t be read. Check that it’s the job’s web address.'
_NOT_ANSWERING = 'The site isn’t answering right now.'
_UNREADABLE = 'We couldn’t read the job details from that page.'
MESSAGES: dict[FetchErrorReason, str] = {
    'invalid_url': _BAD_LINK,
    'blocked': _BAD_LINK,  # a private address or an odd port; no need to say which
    'no_such_site': _BAD_LINK,
    'refused': 'This site doesn’t let other apps read its job pages.',
    'not_found': 'That page wasn’t found. The job may have been taken down.',
    'busy': _NOT_ANSWERING,
    'server_error': _NOT_ANSWERING,
    'too_slow': _NOT_ANSWERING,
    'unreachable': _NOT_ANSWERING,
    'not_html': _UNREADABLE,
    'too_large': _UNREADABLE,
    'bad_redirect': _UNREADABLE,
    'bad_data': _UNREADABLE,
    'http_error': _UNREADABLE,
}
# The site's answers that have a reason of their own; other 5xx are server_error, other 4xx http_error.
_STATUS_REASONS: dict[int, FetchErrorReason] = {
    401: 'refused',
    403: 'refused',
    405: 'refused',  # xe.gr's answer to AWS addresses
    404: 'not_found',
    410: 'not_found',
    429: 'busy',
}


class FetchError(Exception):
    """Why a page couldn't be fetched. `reason` and `status` are for code and logs, `message` is for the user."""

    def __init__(self, reason: FetchErrorReason, status: int | None = None) -> None:
        self.reason = reason
        self.status = status
        self.message = MESSAGES[reason]
        super().__init__(self.message)


@dataclass(frozen=True)
class Page:
    url: str  # after redirects
    html: str


Resolver = Callable[[str, int], Iterable[str]]


def resolve(host: str, port: int) -> list[str]:
    """Every address the host resolves to, IPv4 and IPv6."""
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(info[4][0]) for info in infos))


def is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    # ::ffff:127.0.0.1 is 127.0.0.1; judge the IPv4 address inside.
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    # is_global is False for private, loopback, link-local (incl. 169.254.169.254), shared and reserved ranges.
    return ip.is_global and not ip.is_multicast


def fetch_page(url: str, *, resolver: Resolver = resolve, transport: httpx.BaseTransport | None = None) -> Page:
    """A web page: HTML only."""
    final_url, text = _fetch_with_retries(url, HTML_TYPES, resolver, transport)
    return Page(url=final_url, html=text)


def fetch_json(url: str, *, resolver: Resolver = resolve, transport: httpx.BaseTransport | None = None) -> object:
    """A job site's public API answer, with the same protections as a page."""
    _, text = _fetch_with_retries(url, JSON_TYPES, resolver, transport)
    try:
        return json.loads(text)
    except ValueError as error:
        raise FetchError('bad_data') from error


def _fetch_with_retries(
    url: str, types: tuple[str, ...], resolver: Resolver, transport: httpx.BaseTransport | None
) -> tuple[str, str]:
    give_up_at = time.monotonic() + TOTAL_SECONDS
    retries = 0
    while True:
        try:
            return _fetch(url, types, resolver, transport, min(time.monotonic() + TIMEOUT_SECONDS, give_up_at))
        except FetchError as error:
            # Only "too busy" is worth asking again, and only if another attempt still fits in the time left.
            no_time_left = time.monotonic() + RETRY_WAIT_SECONDS >= give_up_at
            if error.reason != 'busy' or retries == RETRIES or no_time_left:
                raise
        retries += 1
        time.sleep(RETRY_WAIT_SECONDS)


def _fetch(
    url: str, types: tuple[str, ...], resolver: Resolver, transport: httpx.BaseTransport | None, deadline: float
) -> tuple[str, str]:
    # httpx's timeout is per connect or read; it may not run past the deadline either.
    timeout = max(min(TIMEOUT_SECONDS, deadline - time.monotonic()), 0.001)
    # A new client per fetch: connections are made to checked addresses, and must not be reused for another host.
    with httpx.Client(transport=transport, verify=_SSL_CONTEXT, timeout=timeout, follow_redirects=False) as client:
        for _ in range(MAX_REDIRECTS + 1):
            request = _pinned_request(client, url, resolver, types)
            try:
                response = client.send(request, stream=True)
            except httpx.TimeoutException as error:
                raise FetchError('too_slow') from error
            except httpx.HTTPError as error:
                raise FetchError('unreachable') from error

            try:
                if response.is_redirect:
                    location = response.headers.get('location')
                    if not location:
                        raise FetchError('bad_redirect')
                    url = urljoin(url, location)
                    continue
                return url, _read_text(response, deadline, types)
            finally:
                response.close()

    raise FetchError('bad_redirect')


def _pinned_request(client: httpx.Client, url: str, resolver: Resolver, types: tuple[str, ...]) -> httpx.Request:
    """A request for `url` that connects to a checked public address, while still presenting the real host name."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError as error:
        raise FetchError('invalid_url') from error

    scheme, host = parts.scheme.lower(), parts.hostname
    if scheme not in PORTS or not host:
        raise FetchError('invalid_url')
    if parts.username or parts.password:
        raise FetchError('invalid_url')
    if port is not None and port != PORTS[scheme]:
        raise FetchError('blocked')

    try:
        addresses = list(resolver(host, PORTS[scheme]))
    except (OSError, UnicodeError) as error:
        raise FetchError('no_such_site') from error
    if not addresses:
        raise FetchError('no_such_site')
    # All of them, not just the first: otherwise a host could list one public and one private address.
    if not all(is_public(address) for address in addresses):
        raise FetchError('blocked')

    pinned = httpx.URL(url).copy_with(host=addresses[0])
    headers = {
        'Host': host if port is None else f'{host}:{port}',
        'User-Agent': USER_AGENT,
        'Accept': ','.join(types) + ',*/*;q=0.1',
        'Accept-Language': 'en;q=0.9,*;q=0.5',
    }
    # sni_hostname makes TLS ask for, and verify the certificate of, the real host instead of the address.
    return client.build_request('GET', pinned, headers=headers, extensions={'sni_hostname': host})


def _read_text(response: httpx.Response, deadline: float, types: tuple[str, ...]) -> str:
    status = response.status_code
    if status >= 400:
        reason = _STATUS_REASONS.get(status) or ('server_error' if status >= 500 else 'http_error')
        raise FetchError(reason, status)

    content_type = response.headers.get('content-type', '').split(';')[0].strip().lower()
    if content_type and content_type not in types:
        raise FetchError('not_html')

    declared = response.headers.get('content-length')
    if declared and declared.isdigit() and int(declared) > MAX_BYTES:
        raise FetchError('too_large')

    body = bytearray()
    try:
        for chunk in response.iter_bytes():
            body += chunk
            if len(body) > MAX_BYTES:
                raise FetchError('too_large')
            # httpx's timeout is per read, so a page trickling in slowly needs an overall deadline too.
            if time.monotonic() > deadline:
                raise FetchError('too_slow')
    except httpx.TimeoutException as error:
        raise FetchError('too_slow') from error
    except httpx.HTTPError as error:
        raise FetchError('unreachable') from error

    return bytes(body).decode(_codec(response.charset_encoding), errors='replace')


def _codec(charset: str | None) -> str:
    """The page's declared charset if Python knows it, else UTF-8."""
    if charset:
        try:
            return codecs.lookup(charset).name
        except LookupError:
            pass
    return 'utf-8'
