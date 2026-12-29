"""The Gmail routes: connect, Google's callback, status and disconnect.

Every route but the callback needs sign-in. The callback is where Google sends the browser back, so it can't
carry our token; `Gmail.finish` finds the user from the single-use `state` instead. It always redirects to the
site, never to an address from the request, and never shows Google's error text.
"""

import json
import time
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from sendoff_ai.auth import CurrentUser, SignedInUser
from sendoff_ai.errors import HttpError
from sendoff_ai.gmail import Gmail, GoogleError, Outcome

router = APIRouter(prefix='/ai/gmail')

NOT_SET_UP = 'Gmail isn’t set up on this server.'


class ConnectAnswer(BaseModel):
    url: str


class GmailStatus(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, serialize_by_alias=True)

    connected: bool
    email: str | None = None
    # Google no longer accepts the token (access removed, password changed …): the user has to connect again.
    needs_reconnect: bool = False


@router.post('/connect', response_model=ConnectAnswer)
def connect(request: Request, user: SignedInUser) -> ConnectAnswer:
    """Google's consent page, for the frontend to send the browser to."""
    url = _gmail(request).start(user)
    log_gmail('connect', 'started')
    return ConnectAnswer(url=url)


@router.get('/callback')
def callback(
    request: Request, state: str | None = None, code: str | None = None, error: str | None = None
) -> RedirectResponse:
    started = time.monotonic()
    gmail: Gmail | None = request.app.state.gmail
    reason = None
    if gmail is None:
        outcome: Outcome = 'error'
    else:
        try:
            outcome = gmail.finish(state, code, error)
        except GoogleError as google_error:
            outcome, reason = 'error', str(google_error)
    log_gmail('callback', outcome, google_error=error, reason=reason, ms=round((time.monotonic() - started) * 1000))
    app_url: str = request.app.state.app_url
    # 303: the browser follows with a GET to the site.
    return RedirectResponse(f'{app_url}/?gmail={outcome}', status_code=303)


@router.get('', response_model=GmailStatus)
def status(request: Request, user_id: CurrentUser) -> GmailStatus:
    gmail: Gmail | None = request.app.state.gmail
    connection = gmail.status(user_id) if gmail else None
    if not connection:
        return GmailStatus(connected=False)
    return GmailStatus(connected=True, email=connection.email, needs_reconnect=connection.needs_reconnect)


@router.delete('', status_code=204)
def disconnect(request: Request, user_id: CurrentUser) -> Response:
    """Revokes the token at Google and deletes it. Also 204 when it wasn't connected."""
    was_connected = _gmail(request).disconnect(user_id)
    log_gmail('disconnect', 'disconnected' if was_connected else 'not_connected')
    return Response(status_code=204)


def _gmail(request: Request) -> Gmail:
    gmail: Gmail | None = request.app.state.gmail
    if gmail is None:
        raise HttpError(503, NOT_SET_UP)
    return gmail


def log_gmail(action: str, result: str, **details: Any) -> None:
    """One JSON line per Gmail action. Never a token, code, state, email address or user id."""
    line = {'event': 'gmail', 'action': action, 'result': result}
    line.update({name: value for name, value in details.items() if value is not None})
    print(json.dumps(line), flush=True)  # noqa: T201 - Lambda sends stdout to CloudWatch
