import logging

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from sendoff_ai import autofill_api, gmail_api
from sendoff_ai.auth import Authenticator, create_authenticator
from sendoff_ai.autofill import extraction_model, read_structured
from sendoff_ai.config import Settings, get_settings
from sendoff_ai.errors import add_error_handlers
from sendoff_ai.gmail import create_gmail


def _without_query(record: logging.LogRecord) -> bool:
    """Uvicorn's request log, used locally, leaves out query strings: Google's callback has a code and a `state` there."""
    args = record.args
    if isinstance(args, tuple) and len(args) > 2 and isinstance(args[2], str):
        record.args = (*args[:2], args[2].split('?', 1)[0], *args[3:])
    return True


logging.getLogger('uvicorn.access').addFilter(_without_query)

# Every route lives under /ai: API Gateway sends `/ai/{proxy+}` here and everything else to the Node API.
router = APIRouter(prefix='/ai')


@router.get('/health')
def health() -> dict[str, str]:
    """No sign-in needed, like the Gmail callback."""
    return {'status': 'ok'}


def create_app(settings: Settings | None = None, authenticate: Authenticator | None = None) -> FastAPI:
    settings = settings or get_settings()
    # The interactive docs stay local; production doesn't advertise the API.
    docs = settings.ENV != 'production'
    app = FastAPI(
        title='sendoff-ai',
        docs_url='/ai/docs' if docs else None,
        redoc_url=None,
        openapi_url='/ai/openapi.json' if docs else None,
    )
    # Read by `CurrentUser` on every signed-in route.
    app.state.authenticate = authenticate or create_authenticator(settings)
    # Used by /ai/autofill; the tests swap in fakes.
    app.state.model_for = extraction_model(settings)
    app.state.read_job = read_structured
    # Used by /ai/gmail; None when no Google client is set.
    app.state.gmail = create_gmail(settings)
    app.state.app_url = settings.APP_URL.rstrip('/')
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_methods=['GET', 'POST', 'PATCH', 'DELETE'],
        allow_headers=['authorization', 'content-type', 'x-dev-user-id'],
    )
    add_error_handlers(app)
    app.include_router(router)
    app.include_router(autofill_api.router)
    app.include_router(gmail_api.router)
    return app


app = create_app()
