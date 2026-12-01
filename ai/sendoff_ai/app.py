from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from sendoff_ai.config import Settings, get_settings

# Every route lives under /ai: API Gateway sends `/ai/{proxy+}` here and everything else to the Node API.
router = APIRouter(prefix='/ai')


@router.get('/health')
def health() -> dict[str, str]:
    return {'status': 'ok'}


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    # The interactive docs stay local; production doesn't advertise the API.
    docs = settings.ENV != 'production'
    app = FastAPI(
        title='sendoff-ai',
        docs_url='/ai/docs' if docs else None,
        redoc_url=None,
        openapi_url='/ai/openapi.json' if docs else None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_methods=['GET', 'POST', 'PATCH', 'DELETE'],
        allow_headers=['authorization', 'content-type', 'x-dev-user-id'],
    )
    app.include_router(router)
    return app


app = create_app()
