"""Errors in the same JSON shape as the Node API (`backend/src/errors.ts`), so the frontend reads both alike:
`{"error": "..."}`, plus `issues` for an invalid request body.
"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)


class HttpError(Exception):
    """An error with an HTTP status and a message the client is allowed to see."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


def add_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(HttpError)
    async def http_error(_request: Request, error: HttpError) -> JSONResponse:
        return JSONResponse({'error': error.message}, status_code=error.status)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, error: RequestValidationError) -> JSONResponse:
        issues = [
            # `loc` starts with where the value was ('body', 'query', …); the frontend wants the field path.
            {'path': '.'.join(str(part) for part in issue['loc'][1:]), 'message': issue['msg']}
            for issue in error.errors()
        ]
        return JSONResponse({'error': 'Invalid request.', 'issues': issues}, status_code=400)

    # Starlette's own errors: an unknown path (404) or method (405).
    @app.exception_handler(StarletteHTTPException)
    async def routing_error(_request: Request, error: StarletteHTTPException) -> JSONResponse:
        message = 'Not found.' if error.status_code == 404 else 'Invalid request.'
        return JSONResponse({'error': message}, status_code=error.status_code, headers=error.headers)

    @app.exception_handler(Exception)
    async def unhandled(request: Request, error: Exception) -> JSONResponse:
        # The stack goes to the logs only. The client just gets a generic message.
        logger.exception('unhandled error on %s %s', request.method, request.url.path, exc_info=error)
        return JSONResponse({'error': 'Something went wrong.'}, status_code=500)
